import { describe, it, expect } from "vitest";
import { canCreateSite, canSubmitCheck } from "./entitlement";
import { parseCreateSiteBody } from "./site-input";

const ent = (over: Partial<ReturnType<typeof base>> = {}) => ({ ...base(), ...over });
function base() {
  return { active: true, seats: 3, usedSites: 1, cdiSeats: 0, cdiUsed: 0 };
}

describe("canCreateSite (entitlement, separate from scope)", () => {
  it("allows when active with a free seat", () => {
    expect(canCreateSite(ent())).toEqual({ ok: true });
  });

  it("denies with 402 quota_exceeded when no active subscription", () => {
    const d = canCreateSite(ent({ active: false }));
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.code).toBe("quota_exceeded");
  });

  it("denies with 402 when seats are full", () => {
    const d = canCreateSite(ent({ seats: 3, usedSites: 3 }));
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.code).toBe("quota_exceeded");
      expect(d.message).toContain("3/3");
    }
  });
});

describe("canSubmitCheck (credit entitlement)", () => {
  it("allows with at least one credit", () => {
    expect(canSubmitCheck(1)).toEqual({ ok: true });
    expect(canSubmitCheck(5)).toEqual({ ok: true });
  });
  it("denies with 402 at zero credits", () => {
    const d = canSubmitCheck(0);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.code).toBe("quota_exceeded");
  });
});

describe("parseCreateSiteBody (validation)", () => {
  it("requires a name", () => {
    const r = parseCreateSiteBody({ lat: 40, lng: -111 });
    expect(r.ok).toBe(false);
  });

  it("requires at least one location source", () => {
    const r = parseCreateSiteBody({ name: "Lot 7" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("geometry");
  });

  it("accepts name + address", () => {
    const r = parseCreateSiteBody({ name: "Lot 7", address: "100 Main St" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.address).toBe("100 Main St");
  });

  it("accepts name + lat/lng + acres", () => {
    const r = parseCreateSiteBody({ name: "Lot 7", lat: 40.7, lng: -111.9, acres: 2.5 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.acres).toBe(2.5);
  });

  it("rejects out-of-range coordinates and non-positive acres", () => {
    expect(parseCreateSiteBody({ name: "x", lat: 200, lng: 0 }).ok).toBe(false);
    expect(parseCreateSiteBody({ name: "x", lat: 40, lng: -111, acres: 0 }).ok).toBe(false);
  });

  it("maps enable_draw_intelligence", () => {
    const r = parseCreateSiteBody({ name: "x", address: "y", enable_draw_intelligence: false });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.enableDrawIntelligence).toBe(false);
  });
});
