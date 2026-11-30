import type { PrismaClient } from "@prisma/client";
import { getPrisma } from "@/lib/db/client";
import { generateClaimToken, claimExpiry } from "./claim-token";

// Storage for pending credential issuances. No raw API key is ever written here;
// only the claim-token hash. Single-use and idempotency are enforced at the DB
// layer (unique constraints + conditional updates), never in memory.

export interface IssuanceRow {
  id: string;
  userId: string;
  grantedScopes: string[];
  keyName: string;
  entitlementRef: string;
  claimTokenHash: string;
  expiresAt: Date;
  claimedAt: Date | null;
  apiKeyId: string | null;
  supersededById: string | null;
}

interface IssuanceDelegate {
  create(args: { data: Record<string, unknown> }): Promise<IssuanceRow>;
  findUnique(args: {
    where: { claimTokenHash?: string; stripeSessionId?: string; id?: string };
  }): Promise<IssuanceRow | null>;
  findFirst(args: {
    where: Record<string, unknown>;
    orderBy?: Record<string, unknown>;
  }): Promise<IssuanceRow | null>;
  updateMany(args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }): Promise<{ count: number }>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<IssuanceRow>;
}

function issuances(db: PrismaClient): IssuanceDelegate {
  return (db as unknown as { credentialIssuance: IssuanceDelegate }).credentialIssuance;
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "P2002";
}

export interface CreateIssuanceInput {
  userId: string;
  stripeSessionId: string;
  grantedScopes: string[];
  entitlementRef: string;
  keyName: string;
}

/**
 * Idempotent: at most one issuance per Stripe session. Generates the claim token,
 * persists ONLY its hash, and returns the raw token EXACTLY on first creation so
 * the caller can deliver the claim URL once. On a webhook retry (session already
 * issued) returns { created:false } with no token — nothing is re-delivered.
 */
export async function createIssuance(
  input: CreateIssuanceInput,
): Promise<{ created: boolean; token?: string }> {
  const { token, tokenHash } = generateClaimToken();
  try {
    await issuances(getPrisma()).create({
      data: {
        userId: input.userId,
        stripeSessionId: input.stripeSessionId,
        grantedScopes: input.grantedScopes,
        entitlementRef: input.entitlementRef,
        keyName: input.keyName,
        claimTokenHash: tokenHash,
        expiresAt: claimExpiry(),
      },
    });
    return { created: true, token };
  } catch (err) {
    if (isUniqueViolation(err)) return { created: false };
    throw err;
  }
}

export async function findIssuanceByClaimHash(hash: string): Promise<IssuanceRow | null> {
  return issuances(getPrisma()).findUnique({ where: { claimTokenHash: hash } });
}

/**
 * Atomically consume an unclaimed, unsuperseded, unexpired issuance. Returns true
 * for the single caller that wins the race; false if it was already claimed,
 * superseded, or expired. The key is minted only after this returns true.
 */
export async function consumeIssuance(id: string, now: Date = new Date()): Promise<boolean> {
  const res = await issuances(getPrisma()).updateMany({
    where: { id, claimedAt: null, supersededById: null, expiresAt: { gt: now } },
    data: { claimedAt: now },
  });
  return res.count === 1;
}

export async function attachApiKeyToIssuance(id: string, apiKeyId: string): Promise<void> {
  await issuances(getPrisma()).update({ where: { id }, data: { apiKeyId } });
}
