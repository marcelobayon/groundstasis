// B2 — PURE decision logic for the API check path. No Prisma, no I/O, no env
// reads here (config is passed in), so every rule below is unit-testable in
// isolation. The service layer composes these with the stores and the provider.

import type { SiteStatus } from "@/lib/analysis/types";
import type { DateRange } from "@/lib/satellite/types";

/** The four ways a POST /checks request can be served (spec §"result reuse"). */
export type CheckAction =
  | { kind: "reuse"; reason: "fresh_result" | "cooldown" | "idempotent_replay" }
  | { kind: "analyze" }
  | { kind: "cooling_down" }; // too soon to re-process AND no decisive result to serve

/** A run outcome is BILLABLE only when it produced a decisive, valid result.
 * COMPLETE means the engine committed to ACTIVE/WATCH/REVIEW/STASIS. DATA_GAP
 * and FAILED are never billable — the customer asked a question we could not
 * answer, so no credit is consumed. */
export function isBillableOutcome(runStatus: string): boolean {
  return runStatus === "COMPLETE";
}

/** Best-effort, never-misleading classification of WHY a run was not decisive.
 * Returns null for a decisive (COMPLETE) run. */
export function classifyNonDecisive(
  runStatus: string,
  signals: { usableObservationCount: number; hadProviderError: boolean },
): string | null {
  if (runStatus === "COMPLETE") return null;
  if (runStatus === "FAILED" || signals.hadProviderError) return "provider_error";
  // DATA_GAP from here on.
  if (signals.usableObservationCount <= 0) return "no_usable_imagery";
  // Some usable imagery existed but not enough history to decide.
  return "insufficient_history";
}

/**
 * Decide how to serve a check, BEFORE any processing or spending.
 *
 * Inputs are already-resolved facts (ages in ms). The rules, in order:
 *  1. An idempotent replay (same key already ran) → reuse that result.
 *  2. A decisive result still within the freshness window, and the caller did
 *     not demand a fresh read → reuse it (zero processing, zero credit). This is
 *     the core "produce once, serve many" economics.
 *  3. The site was processed within the cooldown window → do not re-process yet.
 *     If we hold a decisive result, serve it (reuse/"cooldown"); otherwise the
 *     only recent outcomes were gaps, so tell the caller to retry shortly.
 *  4. Otherwise → analyze.
 *
 * `fresh` (explicit fresh-analysis request) overrides freshness reuse but NOT
 * the cooldown — the cooldown exists to protect the provider from hammering and
 * applies even to explicit fresh requests.
 */
export function decideCheckAction(args: {
  fresh: boolean;
  idempotentReplay: boolean;
  hasDecisiveResult: boolean;
  decisiveAgeMs: number | null;
  lastProcessedAgeMs: number | null;
  freshnessMs: number;
  cooldownMs: number;
}): CheckAction {
  if (args.idempotentReplay) return { kind: "reuse", reason: "idempotent_replay" };

  if (
    !args.fresh &&
    args.hasDecisiveResult &&
    args.decisiveAgeMs != null &&
    args.decisiveAgeMs < args.freshnessMs
  ) {
    return { kind: "reuse", reason: "fresh_result" };
  }

  if (args.lastProcessedAgeMs != null && args.lastProcessedAgeMs < args.cooldownMs) {
    if (args.hasDecisiveResult) return { kind: "reuse", reason: "cooldown" };
    return { kind: "cooling_down" };
  }

  return { kind: "analyze" };
}

/** Days spanned by a date range (inclusive-ish, floored at 1). */
export function rangeDays(range: DateRange): number {
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 1;
  return Math.max(1, Math.round((to - from) / (24 * 60 * 60 * 1000)));
}

/**
 * A DELIBERATELY ROUGH Processing-Unit estimate for one statistics request:
 * one aggregation interval ≈ `puPerInterval`. This is a LABELLED ESTIMATE used
 * for budgeting and is NEVER presented to anyone as a measured value. When the
 * provider reports the real figure we store that separately (actualPU).
 */
export function estimateProcessingUnits(args: {
  range: DateRange;
  puPerInterval: number;
  aggregationDays: number;
}): number {
  const intervals = Math.max(1, Math.ceil(rangeDays(args.range) / Math.max(1, args.aggregationDays)));
  return Math.max(1, Math.round(intervals * args.puPerInterval));
}

/** Candidate header names the provider might use to report PU spent. The exact
 * name is UNCONFIRMED, so we try several and take the first numeric one. Returns
 * null when none is present — we never fabricate a measured value. */
const PU_HEADER_CANDIDATES = [
  "x-processingunits-spent",
  "x-processing-units-spent",
  "x-processingunits",
  "processingunits-spent",
];

export function parseProcessingUnitsHeader(
  get: (name: string) => string | null | undefined,
): number | null {
  for (const name of PU_HEADER_CANDIDATES) {
    const raw = get(name);
    if (raw == null || raw === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

/** The PU value to charge against the free-tier budget: the measured figure
 * when we have it, otherwise the (conservative) estimate so we never undercount
 * free usage. */
export function budgetedPu(estimatedPU: number, actualPU: number | null): number {
  return actualPU != null ? actualPU : estimatedPU;
}

/** Map an engine SiteStatus to whether the check surfaced a data gap. */
export function isDataGapStatus(status: SiteStatus): boolean {
  return status === "DATA_GAP";
}
