import { ApiError } from "./handler";
import { getSiteRepository } from "@/lib/db/repository";
import { getCreditBalance, consumeOneCredit, hasPurchasedCredits } from "./credit-store";
import {
  recordProcessingCost,
  getLastProcessingAt,
  countNewChecksSince,
  countDataGapsSince,
  sumFreeProcessingUnitsSince,
  type FundingType,
  type ProcessingOutcome,
} from "./cost-store";
import { canSubmitCheck } from "./entitlement";
import { getCheckConfig } from "./check-config";
import {
  decideCheckAction,
  isBillableOutcome,
  classifyNonDecisive,
  estimateProcessingUnits,
} from "./check-policy";
import { type CheckResultSnapshot } from "./check-types";
import { analyzeSite } from "@/lib/jobs/analyze-site";
import { getSatelliteProvider } from "@/lib/satellite";
import type { SatelliteProvider } from "@/lib/satellite/provider";
import type { GeoJSONPolygon } from "@/lib/geo/types";
import type { DateRange } from "@/lib/satellite/types";

export interface SubmitCheckInput {
  siteId: string;
  /** Force a fresh satellite read even if a recent decisive result exists.
   * Still subject to credits, the per-site cooldown, and abuse limits. */
  fresh: boolean;
  /** Optional analysis window; defaults to the engine's standard range. */
  range?: DateRange;
  /** Optional client Idempotency-Key (from the request header). */
  idempotencyKey?: string | null;
}

export interface CheckResponse {
  check_id: string;
  site_id: string;
  status: CheckResultSnapshot["status"];
  stasis_score: number;
  confidence: CheckResultSnapshot["confidence"];
  observation_count: number;
  explanation: string;
  as_of: string | null;
  analysis_version: string;
  thresholds_version: string;
  /** How this response was served (see check-policy.CheckAction). */
  reused: boolean;
  reuse_reason: "fresh_result" | "cooldown" | "idempotent_replay" | null;
  credit_consumed: boolean;
  credits_remaining: number;
  data_gap: { is_gap: boolean; cause: string | null };
}

function startOfUtcDayOffset(now: Date, hoursBack: number): Date {
  return new Date(now.getTime() - hoursBack * 60 * 60 * 1000);
}
function startOfUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function responseFromSnapshot(args: {
  checkId: string;
  siteId: string;
  snapshot: CheckResultSnapshot;
  asOf: Date | null;
  reused: boolean;
  reuseReason: CheckResponse["reuse_reason"];
  creditConsumed: boolean;
  creditsRemaining: number;
}): CheckResponse {
  const isGap = args.snapshot.status === "DATA_GAP";
  return {
    check_id: args.checkId,
    site_id: args.siteId,
    status: args.snapshot.status,
    stasis_score: args.snapshot.stasisScore,
    confidence: args.snapshot.confidence,
    observation_count: args.snapshot.observationCount,
    explanation: args.snapshot.explanation,
    as_of: args.asOf ? args.asOf.toISOString() : null,
    analysis_version: args.snapshot.analysisVersion,
    thresholds_version: args.snapshot.thresholdsVersion,
    reused: args.reused,
    reuse_reason: args.reuseReason,
    credit_consumed: args.creditConsumed,
    credits_remaining: args.creditsRemaining,
    data_gap: { is_gap: isGap, cause: null },
  };
}

/**
 * Submit an on-demand activity check for a registered site. Orchestrates the
 * three separate concerns — authorization is the route's `checks:write` scope;
 * this handles ENTITLEMENT (credits) and EXECUTION — and the result-reuse
 * economics: one satellite read serves many subsequent requests, so a decisive
 * result within the freshness window is returned WITHOUT new processing and
 * WITHOUT consuming a credit.
 */
export async function submitCheck(
  userId: string,
  input: SubmitCheckInput,
  deps: { now?: Date; provider?: SatelliteProvider } = {},
): Promise<CheckResponse> {
  const repo = getSiteRepository();
  if (!repo) throw new ApiError("server_error", "Database not configured.");
  const now = deps.now ?? new Date();
  const cfg = getCheckConfig();

  const site = await repo.getSiteForCheck(userId, input.siteId);
  if (!site) throw new ApiError("not_found", "Site not found.");

  // 1) Idempotent replay — same key already ran for this site.
  if (input.idempotencyKey) {
    const prior = await repo.findApiRunByIdempotencyKey(site.id, input.idempotencyKey);
    if (prior && prior.snapshot) {
      return responseFromSnapshot({
        checkId: prior.id,
        siteId: site.id,
        snapshot: prior.snapshot,
        asOf: prior.finishedAt,
        reused: true,
        reuseReason: "idempotent_replay",
        creditConsumed: false,
        creditsRemaining: await getCreditBalance(userId),
      });
    }
  }

  // 2) Reuse / cooldown decision — all facts resolved up front, before spending.
  const decisive = await repo.getLatestDecisiveRun(site.id);
  const lastProcessedAt = await getLastProcessingAt(userId, site.id);
  const action = decideCheckAction({
    fresh: input.fresh,
    idempotentReplay: false,
    hasDecisiveResult: Boolean(decisive),
    decisiveAgeMs: decisive?.finishedAt ? now.getTime() - decisive.finishedAt.getTime() : null,
    lastProcessedAgeMs: lastProcessedAt ? now.getTime() - lastProcessedAt.getTime() : null,
    freshnessMs: cfg.freshnessMs,
    cooldownMs: cfg.cooldownMs,
  });

  if (action.kind === "reuse" && decisive) {
    return responseFromSnapshot({
      checkId: decisive.id,
      siteId: site.id,
      snapshot: decisive.snapshot,
      asOf: decisive.finishedAt,
      reused: true,
      reuseReason: action.reason,
      creditConsumed: false,
      creditsRemaining: await getCreditBalance(userId),
    });
  }
  if (action.kind === "cooling_down") {
    throw new ApiError("rate_limited", "This site was just processed; a fresh result isn't available yet. Try again shortly.");
  }

  // 3) ENTITLEMENT pre-flight — a credit must be available (authoritative,
  //    no-negative consume happens after a decisive result).
  const balance = await getCreditBalance(userId);
  const ent = canSubmitCheck(balance);
  if (!ent.ok) throw new ApiError(ent.code, ent.message);

  // 4) Abuse safeguards (analyze path only).
  const since24h = startOfUtcDayOffset(now, 24);
  if ((await countNewChecksSince(userId, since24h)) >= cfg.maxNewChecksPerDay) {
    throw new ApiError("rate_limited", "Daily processing limit reached for this account. Try again tomorrow or contact support.");
  }
  if ((await countDataGapsSince(userId, since24h)) >= cfg.maxDataGapsPerDay) {
    throw new ApiError("rate_limited", "Too many inconclusive (data-gap) checks today. Try again later; data-gap checks are never charged.");
  }

  const fundingType: FundingType = (await hasPurchasedCredits(userId)) ? "paid" : "free";
  if (fundingType === "free") {
    const monthPu = await sumFreeProcessingUnitsSince(startOfUtcMonth(now));
    if (monthPu >= cfg.freeMonthlyPuBudget) {
      throw new ApiError("quota_exceeded", "The shared free-processing budget for this month is exhausted. Purchased credits are unaffected.");
    }
  }

  // 5) EXECUTION — run the real analysis (no email; API checks are pull).
  const provider = deps.provider ?? getSatelliteProvider();
  const range: DateRange = input.range ?? { from: "2026-01-01", to: now.toISOString().slice(0, 10) };
  const estimatedPU = estimateProcessingUnits({
    range,
    puPerInterval: cfg.puPerIntervalEstimate,
    aggregationDays: cfg.aggregationDays,
  });

  const result = await analyzeSite({
    site: { id: site.id, name: site.name, geometry: site.geometry as GeoJSONPolygon, areaAcres: site.areaAcres ?? undefined },
    siteName: site.name,
    previousStatus: site.status,
    range,
    now,
    provider,
  });

  const runStatus = result.run.status as ProcessingOutcome;
  const actualPu = provider.lastRequestMeta?.actualPu ?? null;
  const puSource: "provider_header" | "unavailable" = actualPu != null ? "provider_header" : "unavailable";
  const errorClass = classifyNonDecisive(runStatus, {
    usableObservationCount: result.evaluation.usableObservationCount,
    hadProviderError: runStatus === "FAILED",
  });

  // 6) Persist the run FIRST so the check id exists to key consumption + cost.
  const { runId, finishedAt } = await repo.persistApiCheck(site.id, {
    observations: result.observations,
    evaluation: result.evaluation,
    run: result.run,
    idempotencyKey: input.idempotencyKey ?? null,
  });

  // 7) Consume exactly one credit ONLY on a decisive result (atomic/idempotent/
  //    no-negative). DATA_GAP and FAILED never charge.
  let creditConsumed = false;
  if (isBillableOutcome(runStatus)) {
    const consume = await consumeOneCredit(userId, runId);
    creditConsumed = consume.consumed || consume.alreadyConsumed;
  }

  // 8) Record the INTERNAL processing cost (separate from the credit ledger).
  await recordProcessingCost({
    userId,
    siteId: site.id,
    checkId: runId,
    provider: provider.name,
    outcome: runStatus,
    errorClass,
    estimatedPU,
    actualPU: actualPu,
    puSource,
    creditConsumed,
    fundingType,
    requestCount: provider.lastRequestMeta?.requestCount ?? 1,
  });

  // 9) Consistent response.
  const isGap = result.evaluation.status === "DATA_GAP" || runStatus !== "COMPLETE";
  return {
    check_id: runId,
    site_id: site.id,
    status: result.evaluation.status,
    stasis_score: result.evaluation.stasis.score,
    confidence: result.evaluation.confidence.level,
    observation_count: result.evaluation.usableObservationCount,
    explanation: result.evaluation.explanation,
    as_of: finishedAt.toISOString(),
    analysis_version: result.evaluation.analysisVersion,
    thresholds_version: result.evaluation.thresholdsVersion,
    reused: false,
    reuse_reason: null,
    credit_consumed: creditConsumed,
    credits_remaining: await getCreditBalance(userId),
    data_gap: { is_gap: isGap, cause: errorClass },
  };
}
