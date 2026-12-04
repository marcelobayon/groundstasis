import { describe, it, expect } from "vitest";
import {
  isBillableOutcome,
  classifyNonDecisive,
  decideCheckAction,
  estimateProcessingUnits,
  parseProcessingUnitsHeader,
  budgetedPu,
  rangeDays,
} from "./check-policy";

const HOUR = 60 * 60 * 1000;

describe("isBillableOutcome", () => {
  it("charges only for a decisive COMPLETE result", () => {
    expect(isBillableOutcome("COMPLETE")).toBe(true);
    expect(isBillableOutcome("DATA_GAP")).toBe(false);
    expect(isBillableOutcome("FAILED")).toBe(false);
  });
});

describe("classifyNonDecisive", () => {
  it("returns null for a decisive result", () => {
    expect(classifyNonDecisive("COMPLETE", { usableObservationCount: 5, hadProviderError: false })).toBeNull();
  });
  it("flags provider failures", () => {
    expect(classifyNonDecisive("FAILED", { usableObservationCount: 0, hadProviderError: true })).toBe("provider_error");
  });
  it("distinguishes no-imagery from insufficient-history data gaps", () => {
    expect(classifyNonDecisive("DATA_GAP", { usableObservationCount: 0, hadProviderError: false })).toBe("no_usable_imagery");
    expect(classifyNonDecisive("DATA_GAP", { usableObservationCount: 2, hadProviderError: false })).toBe("insufficient_history");
  });
});

describe("decideCheckAction", () => {
  const base = {
    fresh: false,
    idempotentReplay: false,
    hasDecisiveResult: true,
    decisiveAgeMs: 2 * HOUR,
    lastProcessedAgeMs: 2 * HOUR,
    freshnessMs: 72 * HOUR,
    cooldownMs: 1 * HOUR,
  };

  it("reuses a fresh decisive result without processing", () => {
    expect(decideCheckAction(base)).toEqual({ kind: "reuse", reason: "fresh_result" });
  });

  it("idempotent replay always reuses", () => {
    expect(decideCheckAction({ ...base, idempotentReplay: true, fresh: true })).toEqual({
      kind: "reuse",
      reason: "idempotent_replay",
    });
  });

  it("analyzes when the decisive result is stale", () => {
    expect(decideCheckAction({ ...base, decisiveAgeMs: 100 * HOUR, lastProcessedAgeMs: 100 * HOUR })).toEqual({
      kind: "analyze",
    });
  });

  it("fresh=true overrides freshness reuse once cooldown has passed", () => {
    expect(
      decideCheckAction({ ...base, fresh: true, decisiveAgeMs: 2 * HOUR, lastProcessedAgeMs: 2 * HOUR }),
    ).toEqual({ kind: "analyze" });
  });

  it("cooldown blocks re-processing but still serves a decisive result", () => {
    // fresh request, but processed 10 min ago (< 1h cooldown) -> serve cached.
    expect(
      decideCheckAction({ ...base, fresh: true, decisiveAgeMs: 10 * 60 * 1000, lastProcessedAgeMs: 10 * 60 * 1000 }),
    ).toEqual({ kind: "reuse", reason: "cooldown" });
  });

  it("cooling_down when within cooldown and only gaps exist (nothing to serve)", () => {
    expect(
      decideCheckAction({
        ...base,
        fresh: true,
        hasDecisiveResult: false,
        decisiveAgeMs: null,
        lastProcessedAgeMs: 10 * 60 * 1000,
      }),
    ).toEqual({ kind: "cooling_down" });
  });

  it("analyzes a never-evaluated site", () => {
    expect(
      decideCheckAction({ ...base, hasDecisiveResult: false, decisiveAgeMs: null, lastProcessedAgeMs: null }),
    ).toEqual({ kind: "analyze" });
  });
});

describe("estimateProcessingUnits", () => {
  it("scales with the number of aggregation intervals and is at least 1", () => {
    const oneMonth = estimateProcessingUnits({
      range: { from: "2026-01-01", to: "2026-01-31" },
      puPerInterval: 1,
      aggregationDays: 12,
    });
    expect(oneMonth).toBeGreaterThanOrEqual(1);
    const oneYear = estimateProcessingUnits({
      range: { from: "2026-01-01", to: "2026-12-31" },
      puPerInterval: 1,
      aggregationDays: 12,
    });
    expect(oneYear).toBeGreaterThan(oneMonth);
  });
  it("never returns less than 1 for a degenerate range", () => {
    expect(estimateProcessingUnits({ range: { from: "x", to: "y" }, puPerInterval: 1, aggregationDays: 12 })).toBe(1);
  });
});

describe("rangeDays", () => {
  it("floors at 1 for bad or inverted ranges", () => {
    expect(rangeDays({ from: "2026-01-10", to: "2026-01-01" })).toBe(1);
    expect(rangeDays({ from: "2026-01-01", to: "2026-01-11" })).toBe(10);
  });
});

describe("parseProcessingUnitsHeader", () => {
  it("reads the first present numeric candidate header", () => {
    const headers = new Map<string, string>([["x-processingunits-spent", "4.5"]]);
    expect(parseProcessingUnitsHeader((n) => headers.get(n) ?? null)).toBe(4.5);
  });
  it("returns null when no candidate header is present (never fabricates)", () => {
    expect(parseProcessingUnitsHeader(() => null)).toBeNull();
  });
  it("ignores non-numeric header values", () => {
    const headers = new Map<string, string>([["x-processingunits-spent", "n/a"]]);
    expect(parseProcessingUnitsHeader((n) => headers.get(n) ?? null)).toBeNull();
  });
});

describe("budgetedPu", () => {
  it("prefers the measured value, falls back to the estimate", () => {
    expect(budgetedPu(3, 7)).toBe(7);
    expect(budgetedPu(3, null)).toBe(3);
  });
});
