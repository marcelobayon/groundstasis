import { getPrisma } from "@/lib/db/client";

// The credit ledger is the source of truth; User.creditBalance is a cached
// operational number kept in step atomically. A credit represents one
// successfully delivered, billable intelligence check.

export const FREE_TRIAL_CREDITS = 3;
export const FREE_TRIAL_TTL_DAYS = 30;

export type CreditReason =
  | "free_grant"
  | "pack_purchase"
  | "check_consumed"
  | "refund"
  | "adjustment"
  | "promo";

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "P2002";
}

export interface GrantCreditsInput {
  userId: string;
  delta: number;
  reason: CreditReason;
  /** Idempotency key, unique within (userId, reason). */
  refId: string;
  expiresAt?: Date | null;
}

/**
 * Append a ledger entry and move the cached balance by the same delta, atomically.
 * Idempotent on (userId, reason, refId): a duplicate is a no-op returning
 * { applied: false }. Use a positive delta to grant, a negative delta to consume.
 */
export async function recordCredits(input: GrantCreditsInput): Promise<{ applied: boolean }> {
  const db = getPrisma();
  if (!db) return { applied: false };
  try {
    await db.$transaction(async (tx) => {
      await tx.creditLedger.create({
        data: {
          userId: input.userId,
          delta: input.delta,
          reason: input.reason,
          refId: input.refId,
          expiresAt: input.expiresAt ?? null,
        },
      });
      await tx.user.update({
        where: { id: input.userId },
        data: { creditBalance: { increment: input.delta } },
      });
    });
    return { applied: true };
  } catch (err) {
    if (isUniqueViolation(err)) return { applied: false }; // already recorded
    throw err;
  }
}

/** Sentinel thrown inside the consume transaction to force a rollback when the
 * balance would go negative. Never escapes this module. */
class InsufficientCreditsError extends Error {}

export interface ConsumeResult {
  /** A credit was consumed on this call. */
  consumed: boolean;
  /** This check already consumed a credit (idempotent replay) — no double charge. */
  alreadyConsumed: boolean;
  /** The balance was zero (lost a race with a concurrent consume) — nothing charged. */
  insufficient: boolean;
}

/**
 * Consume exactly ONE credit for a delivered, billable check — atomically,
 * idempotently, and never below zero.
 *
 * The ledger entry (unique on userId+reason+refId) is written FIRST: a duplicate
 * checkId raises P2002 and we report `alreadyConsumed` (idempotent — a retried
 * or replayed request never double-charges). The cached balance is then
 * decremented with a CONDITIONAL update (`creditBalance >= 1`); if that matches
 * no row the balance was zero, so we throw to roll the whole transaction back —
 * the ledger entry is undone and we report `insufficient`. One decisive result
 * therefore charges exactly one credit, with no race able to drive the balance
 * negative or charge twice.
 *
 * refId is the check id (AnalysisRun.id), so consumption is fully traceable from
 * the ledger entry back to the exact check that earned it.
 */
export async function consumeOneCredit(userId: string, checkId: string): Promise<ConsumeResult> {
  const db = getPrisma();
  if (!db) return { consumed: false, alreadyConsumed: false, insufficient: true };
  try {
    await db.$transaction(async (tx) => {
      await tx.creditLedger.create({
        data: { userId, delta: -1, reason: "check_consumed", refId: checkId, expiresAt: null },
      });
      const upd = await tx.user.updateMany({
        where: { id: userId, creditBalance: { gte: 1 } },
        data: { creditBalance: { decrement: 1 } },
      });
      if (upd.count === 0) throw new InsufficientCreditsError();
    });
    return { consumed: true, alreadyConsumed: false, insufficient: false };
  } catch (err) {
    if (isUniqueViolation(err)) return { consumed: false, alreadyConsumed: true, insufficient: false };
    if (err instanceof InsufficientCreditsError) {
      return { consumed: false, alreadyConsumed: false, insufficient: true };
    }
    throw err;
  }
}

/** True when the account holds any PURCHASED (non-free) credits. Used to label a
 * check's funding as "free" vs "paid" for the free-tier processing budget. In
 * B2 (no checkout live) this is always false, so every check is free-funded. */
export async function hasPurchasedCredits(userId: string): Promise<boolean> {
  const db = getPrisma();
  if (!db) return false;
  const n = await db.creditLedger.count({
    where: { userId, reason: "pack_purchase", delta: { gt: 0 } },
  });
  return n > 0;
}

/** Grant the one-time free trial (idempotent per user — refId is constant). */
export async function grantFreeTrialCredits(userId: string): Promise<{ applied: boolean }> {
  const expiresAt = new Date(Date.now() + FREE_TRIAL_TTL_DAYS * 24 * 60 * 60 * 1000);
  return recordCredits({ userId, delta: FREE_TRIAL_CREDITS, reason: "free_grant", refId: "signup", expiresAt });
}

/** Fast read of the cached balance. */
export async function getCreditBalance(userId: string): Promise<number> {
  const db = getPrisma();
  if (!db) return 0;
  const u = await db.user.findUnique({ where: { id: userId }, select: { creditBalance: true } });
  return u?.creditBalance ?? 0;
}

export interface CreditTransaction {
  delta: number;
  reason: string;
  createdAt: Date;
  expiresAt: Date | null;
}

export async function listCreditTransactions(userId: string, limit = 10): Promise<CreditTransaction[]> {
  const db = getPrisma();
  if (!db) return [];
  return db.creditLedger.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { delta: true, reason: true, createdAt: true, expiresAt: true },
  });
}

/** Authoritative balance recomputed from the ledger (reconciliation / audit). */
export async function reconcileCreditBalance(userId: string): Promise<number> {
  const db = getPrisma();
  if (!db) return 0;
  const agg = await db.creditLedger.aggregate({ where: { userId }, _sum: { delta: true } });
  return agg._sum.delta ?? 0;
}
