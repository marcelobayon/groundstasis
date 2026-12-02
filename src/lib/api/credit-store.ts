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
