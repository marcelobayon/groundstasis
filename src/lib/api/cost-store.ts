import { getPrisma } from "@/lib/db/client";
import { budgetedPu } from "./check-policy";

// B2 — the INTERNAL processing-cost ledger (ProcessingCostRecord).
//
// This is NOT the customer credit ledger. It records what producing a piece of
// intelligence actually cost us (provider Processing Units + outcome), so unit
// economics can be measured from real data. It is append-only and never shown
// to customers. Reads here back the reuse/abuse safeguards (cooldown, per-
// account limits, free-tier PU budget) with real cost history.

export type ProcessingOutcome = "COMPLETE" | "DATA_GAP" | "FAILED";
export type FundingType = "free" | "paid";

export interface RecordProcessingCostInput {
  userId: string;
  siteId: string;
  checkId: string;
  provider: string;
  outcome: ProcessingOutcome;
  errorClass?: string | null;
  estimatedPU: number;
  actualPU: number | null;
  puSource: "provider_header" | "unavailable";
  creditConsumed: boolean;
  fundingType: FundingType;
  requestCount?: number;
  retryCount?: number;
}

export async function recordProcessingCost(input: RecordProcessingCostInput): Promise<void> {
  const db = getPrisma();
  if (!db) return;
  await db.processingCostRecord.create({
    data: {
      userId: input.userId,
      siteId: input.siteId,
      checkId: input.checkId,
      provider: input.provider,
      outcome: input.outcome,
      errorClass: input.errorClass ?? null,
      estimatedPU: input.estimatedPU,
      actualPU: input.actualPU,
      puSource: input.puSource,
      creditConsumed: input.creditConsumed,
      fundingType: input.fundingType,
      requestCount: input.requestCount ?? 1,
      retryCount: input.retryCount ?? 0,
    },
  });
}

/** When was this account's site last processed (any outcome)? Drives the
 * per-site cooldown. Null = never. */
export async function getLastProcessingAt(userId: string, siteId: string): Promise<Date | null> {
  const db = getPrisma();
  if (!db) return null;
  const row = await db.processingCostRecord.findFirst({
    where: { userId, siteId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}

/** New processings (any outcome) for an account since `since`. Per-account rate
 * safeguard, independent of credits. */
export async function countNewChecksSince(userId: string, since: Date): Promise<number> {
  const db = getPrisma();
  if (!db) return 0;
  return db.processingCostRecord.count({ where: { userId, createdAt: { gte: since } } });
}

/** No-charge DATA_GAP outcomes for an account since `since`. Caps the "hammer a
 * gappy site to burn free PU without paying" vector. */
export async function countDataGapsSince(userId: string, since: Date): Promise<number> {
  const db = getPrisma();
  if (!db) return 0;
  return db.processingCostRecord.count({
    where: { userId, outcome: "DATA_GAP", createdAt: { gte: since } },
  });
}

/** Processing Units spent on FREE-funded checks since `since`, counting the
 * measured figure where present and the estimate otherwise (so we never
 * undercount). Drives the shared free-tier budget. */
export async function sumFreeProcessingUnitsSince(since: Date): Promise<number> {
  const db = getPrisma();
  if (!db) return 0;
  const rows = await db.processingCostRecord.findMany({
    where: { fundingType: "free", createdAt: { gte: since } },
    select: { estimatedPU: true, actualPU: true },
  });
  return rows.reduce((sum, r) => sum + budgetedPu(r.estimatedPU, r.actualPU), 0);
}
