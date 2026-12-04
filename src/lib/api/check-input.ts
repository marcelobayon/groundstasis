// Pure validation of a POST /checks body, mirroring site-input.ts. Execution
// (reuse decision, satellite read, credit consumption) happens in the service;
// this just validates raw fields so the logic is unit-testable.

import type { DateRange } from "@/lib/satellite/types";

export interface ParsedCreateCheck {
  siteId: string;
  fresh: boolean;
  range?: DateRange;
}

export type ParseResult = { ok: true; value: ParsedCreateCheck } | { ok: false; message: string };

function isIsoDateish(s: string): boolean {
  return Number.isFinite(Date.parse(s));
}

export function parseCreateCheckBody(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object") {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const b = raw as Record<string, unknown>;

  const siteId = typeof b.site_id === "string" ? b.site_id.trim() : "";
  if (!siteId) return { ok: false, message: "`site_id` is required (register the site via POST /sites first)." };

  const fresh = b.fresh === true;

  let range: DateRange | undefined;
  const from = typeof b.from === "string" ? b.from.trim() : undefined;
  const to = typeof b.to === "string" ? b.to.trim() : undefined;
  if (from || to) {
    if (!from || !to) return { ok: false, message: "Provide both `from` and `to`, or neither." };
    if (!isIsoDateish(from) || !isIsoDateish(to)) {
      return { ok: false, message: "`from` and `to` must be ISO dates." };
    }
    if (Date.parse(to) <= Date.parse(from)) {
      return { ok: false, message: "`to` must be after `from`." };
    }
    range = { from, to };
  }

  return { ok: true, value: { siteId, fresh, range } };
}
