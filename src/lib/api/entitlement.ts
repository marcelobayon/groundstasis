import type { Entitlement } from "@/lib/db/repository";
import type { ApiErrorCode } from "./errors";

// The ENTITLEMENT check — "has this customer purchased the right to do X?" —
// kept deliberately separate from authorization (API scope) and execution
// (actually doing the work). A key may hold `sites:write` yet have no seat left;
// these functions answer only the commercial question. Pure and testable: they
// take a resolved Entitlement and return a decision, with a machine-readable
// code the route turns into an ApiError.

export type EntitlementDecision = { ok: true } | { ok: false; code: ApiErrorCode; message: string };

/** May this account register another monitored site? Seats are the entitlement;
 * the site COUNT limit lives here, not in the key's scopes. */
export function canCreateSite(ent: Entitlement): EntitlementDecision {
  if (!ent.active) {
    return {
      ok: false,
      code: "quota_exceeded",
      message: "No active monitoring subscription. Purchase a plan to register sites.",
    };
  }
  if (ent.usedSites >= ent.seats) {
    return {
      ok: false,
      code: "quota_exceeded",
      message: `Site limit reached (${ent.usedSites}/${ent.seats}). Upgrade your plan to add more sites.`,
    };
  }
  return { ok: true };
}

/** May this account submit an on-demand check? Requires at least one credit
 * (free or purchased). A credit is only consumed on a successful result — this
 * is the pre-flight entitlement gate, separate from the `checks:write` scope. */
export function canSubmitCheck(creditBalance: number): EntitlementDecision {
  if (creditBalance >= 1) return { ok: true };
  return {
    ok: false,
    code: "quota_exceeded",
    message: "No check credits remaining. Buy a credit pack, or an unused free trial credit if you have one.",
  };
}
