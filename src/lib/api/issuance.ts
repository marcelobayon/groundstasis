import { createIssuance } from "./credential-issuance-store";
import { scopesForPurchase, type PurchaseKind } from "./issuance-scopes";

// Orchestrates credential issuance for a completed purchase. This is what the
// Stripe webhook (PR C-3) calls after recording the entitlement. It never emails
// or returns a raw API key — only a one-time claim URL, delivered once.

export function buildClaimUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/claim?t=${encodeURIComponent(token)}`;
}

export interface IssueForPurchaseInput {
  userId: string;
  stripeSessionId: string;
  kind: PurchaseKind;
  /** e.g. "check:<token>" or "subscription:<id>" — audit context only. */
  entitlementRef: string;
  keyName: string;
  appUrl: string;
}

/**
 * Create a pending issuance and return its one-time claim URL, or null when this
 * Stripe session was already issued (idempotent — safe to call on webhook retry).
 */
export async function issueCredentialForPurchase(
  input: IssueForPurchaseInput,
): Promise<{ claimUrl: string | null }> {
  const { created, token } = await createIssuance({
    userId: input.userId,
    stripeSessionId: input.stripeSessionId,
    grantedScopes: scopesForPurchase(input.kind),
    entitlementRef: input.entitlementRef,
    keyName: input.keyName,
  });
  if (!created || !token) return { claimUrl: null };
  return { claimUrl: buildClaimUrl(input.appUrl, token) };
}
