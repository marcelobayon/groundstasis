import { describe, it, expect } from "vitest";
import { parseCreateCheckBody } from "./check-input";

describe("parseCreateCheckBody", () => {
  it("accepts a minimal valid body", () => {
    const r = parseCreateCheckBody({ site_id: "site_123" });
    expect(r).toEqual({ ok: true, value: { siteId: "site_123", fresh: false, range: undefined } });
  });

  it("requires site_id", () => {
    expect(parseCreateCheckBody({}).ok).toBe(false);
    expect(parseCreateCheckBody({ site_id: "   " }).ok).toBe(false);
  });

  it("rejects a non-object body", () => {
    expect(parseCreateCheckBody(null).ok).toBe(false);
    expect(parseCreateCheckBody("site_123").ok).toBe(false);
  });

  it("reads the fresh flag only when strictly true", () => {
    expect((parseCreateCheckBody({ site_id: "s", fresh: true }) as { value: { fresh: boolean } }).value.fresh).toBe(true);
    expect((parseCreateCheckBody({ site_id: "s", fresh: "yes" }) as { value: { fresh: boolean } }).value.fresh).toBe(false);
  });

  it("accepts a valid date range", () => {
    const r = parseCreateCheckBody({ site_id: "s", from: "2026-01-01", to: "2026-06-01" });
    expect(r.ok).toBe(true);
    expect((r as { value: { range: unknown } }).value.range).toEqual({ from: "2026-01-01", to: "2026-06-01" });
  });

  it("rejects a half-specified range", () => {
    expect(parseCreateCheckBody({ site_id: "s", from: "2026-01-01" }).ok).toBe(false);
  });

  it("rejects an inverted range", () => {
    expect(parseCreateCheckBody({ site_id: "s", from: "2026-06-01", to: "2026-01-01" }).ok).toBe(false);
  });

  it("rejects non-date range values", () => {
    expect(parseCreateCheckBody({ site_id: "s", from: "nope", to: "also-nope" }).ok).toBe(false);
  });
});
