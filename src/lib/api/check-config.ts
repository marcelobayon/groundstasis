// B2 — configuration for the API check path: result-reuse freshness, per-site
// cooldown, and the abuse / free-tier processing safeguards.
//
// EVERY value here is a CONFIGURABLE SAFETY KNOB read from the environment, with
// a conservative default. None of them is a claim about the satellite
// provider's real quota.
//
// IN PARTICULAR: FREE_MONTHLY_PU_BUDGET defaults to 1000 as a deliberately low
// internal cap so free traffic can never consume the whole shared allowance.
// It is set low on purpose: the budget currently accrues against ESTIMATED PU
// (actualPU isn't captured until a live provider response confirms the header),
// and the actual CDSE monthly Processing-Unit allowance is UNCONFIRMED (see the
// unit-economics doc). While we are metering on estimates, the guardrail stays
// conservative. If the real allowance is ever confirmed lower, LOWER the env var
// further — do not assume the default is safe. Nothing hardcodes a believed quota.

export interface CheckConfig {
  /** A decisive result newer than this is reused instead of re-processed. */
  freshnessMs: number;
  /** A site processed more recently than this will not be re-processed yet. */
  cooldownMs: number;
  /** Max new processings (any outcome) per account per rolling 24h. */
  maxNewChecksPerDay: number;
  /** Max no-charge DATA_GAP outcomes per account per rolling 24h. */
  maxDataGapsPerDay: number;
  /** Monthly cap on Processing Units spent on FREE-funded checks. */
  freeMonthlyPuBudget: number;
  /** Rough PU cost assigned per aggregation interval for the estimate. */
  puPerIntervalEstimate: number;
  /** Aggregation interval length in days (matches the provider's P12D). */
  aggregationDays: number;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Read the live config from the environment. Cheap; call per request so env
 * changes take effect without a rebuild and tests can override. */
export function getCheckConfig(): CheckConfig {
  return {
    freshnessMs: num("CHECK_FRESHNESS_HOURS", 72) * 60 * 60 * 1000,
    cooldownMs: num("CHECK_COOLDOWN_MINUTES", 60) * 60 * 1000,
    maxNewChecksPerDay: num("MAX_NEW_CHECKS_PER_ACCOUNT_PER_DAY", 200),
    maxDataGapsPerDay: num("MAX_DATAGAP_PER_ACCOUNT_PER_DAY", 25),
    freeMonthlyPuBudget: num("FREE_MONTHLY_PU_BUDGET", 1000),
    puPerIntervalEstimate: num("PU_PER_INTERVAL_ESTIMATE", 1),
    aggregationDays: num("CHECK_AGGREGATION_DAYS", 12),
  };
}
