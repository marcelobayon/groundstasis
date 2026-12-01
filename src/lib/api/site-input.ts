// Pure validation of a POST /sites body. Geometry RESOLUTION (geocoding, polygon
// building) is async and happens in the route using the shared geo primitives;
// this just validates the raw fields so the logic is unit-testable.

export interface ParsedCreateSite {
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  acres?: number;
  /** A client-supplied GeoJSON Polygon, if they'd rather pass geometry directly. */
  geometry?: unknown;
  enableDrawIntelligence?: boolean;
}

export type ParseResult = { ok: true; value: ParsedCreateSite } | { ok: false; message: string };

export function parseCreateSiteBody(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object") {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const b = raw as Record<string, unknown>;

  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) return { ok: false, message: "`name` is required." };
  if (name.length > 200) return { ok: false, message: "`name` must be 200 characters or fewer." };

  const geometry = "geometry" in b ? b.geometry : undefined;
  const address = typeof b.address === "string" ? b.address.trim() : undefined;
  const lat = typeof b.lat === "number" ? b.lat : undefined;
  const lng = typeof b.lng === "number" ? b.lng : undefined;
  const acres = typeof b.acres === "number" ? b.acres : undefined;

  const hasPoint = lat !== undefined && lng !== undefined;
  if (!geometry && !hasPoint && !address) {
    return { ok: false, message: "Provide `geometry` (GeoJSON Polygon), `lat`+`lng`, or an `address`." };
  }
  if (lat !== undefined && (lat < -90 || lat > 90)) return { ok: false, message: "`lat` must be between -90 and 90." };
  if (lng !== undefined && (lng < -180 || lng > 180)) return { ok: false, message: "`lng` must be between -180 and 180." };
  if (acres !== undefined && (!Number.isFinite(acres) || acres <= 0)) {
    return { ok: false, message: "`acres` must be a positive number." };
  }

  return {
    ok: true,
    value: {
      name,
      address: address || undefined,
      lat,
      lng,
      acres,
      geometry,
      enableDrawIntelligence:
        typeof b.enable_draw_intelligence === "boolean" ? b.enable_draw_intelligence : undefined,
    },
  };
}
