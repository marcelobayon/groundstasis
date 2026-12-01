import { handleRead, handleWrite, ApiError } from "@/lib/api/handler";
import { getSiteRepository } from "@/lib/db/repository";
import { serializeSiteSummary, serializeSiteDetail } from "@/lib/api/serialize";
import { hasScope } from "@/lib/api/keys";
import { canCreateSite } from "@/lib/api/entitlement";
import { parseCreateSiteBody } from "@/lib/api/site-input";
import { geocodeAddress } from "@/lib/geo/geocode";
import { squarePolygonAroundPoint, clampAcres } from "@/lib/geo/box";
import { validatePolygon } from "@/lib/geo/validate";
import { polygonAreaAcres } from "@/lib/geo/area";
import type { GeoJSONPolygon } from "@/lib/geo/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /api/v1/sites — every site owned by the authenticated key's user.
export async function GET(request: Request) {
  return handleRead(request, { scope: "sites:read", operation: "sites.list", route: "/api/v1/sites" }, async (ctx, req) => {
    const repo = getSiteRepository();
    if (!repo) throw new ApiError("server_error", "Database not configured.");
    const loanNumber = new URL(req.url).searchParams.get("loan_number");
    if (loanNumber && !hasScope(ctx.scopes, "financials:read")) {
      // loan_number is private financial metadata — filtering by it (and echoing
      // it through request logs) requires the financials:read scope.
      throw new ApiError("forbidden", "Filtering by loan_number requires the financials:read scope.");
    }
    const sites = loanNumber
      ? await repo.findSitesByLoanNumber(ctx.userId, loanNumber)
      : await repo.getSitesForUser(ctx.userId);
    return { data: sites.map(serializeSiteSummary) };
  });
}

// POST /api/v1/sites — register a site for monitoring. Enforces the three checks
// separately: authorization (sites:write scope, in handleWrite), entitlement
// (a free seat), and execution (build + persist the AOI). Idempotent via the
// optional Idempotency-Key header.
export async function POST(request: Request) {
  return handleWrite(
    request,
    { scope: "sites:write", operation: "sites.create", route: "/api/v1/sites" },
    async (ctx, req) => {
      const repo = getSiteRepository();
      if (!repo) throw new ApiError("server_error", "Database not configured.");

      let raw: unknown;
      try {
        raw = await req.json();
      } catch {
        throw new ApiError("invalid_request", "Request body must be valid JSON.");
      }
      const parsed = parseCreateSiteBody(raw);
      if (!parsed.ok) throw new ApiError("invalid_request", parsed.message);
      const input = parsed.value;

      // Entitlement check — separate from the key's scope.
      const decision = canCreateSite(await repo.getEntitlement(ctx.userId));
      if (!decision.ok) throw new ApiError(decision.code, decision.message);

      const includeFinancials = hasScope(ctx.scopes, "financials:read");
      const idemKey = req.headers.get("Idempotency-Key") ?? undefined;

      if (idemKey) {
        const existingId = await repo.findSiteIdByIdempotencyKey(ctx.userId, idemKey);
        if (existingId) {
          const existing = await repo.getSiteForUser(ctx.userId, existingId);
          if (existing) return { data: serializeSiteDetail(existing, includeFinancials) };
        }
      }

      // Build the area of interest. Accept a GeoJSON polygon directly, else a
      // point (lat/lng or a geocoded address) + acres — same primitives the $9
      // check uses.
      let geometry: GeoJSONPolygon;
      if (input.geometry !== undefined) {
        const v = validatePolygon(input.geometry);
        if (!v.valid) throw new ApiError("invalid_request", `Invalid geometry: ${v.errors.join(" ")}`);
        geometry = input.geometry as GeoJSONPolygon;
      } else {
        let lat = input.lat;
        let lng = input.lng;
        if (lat === undefined || lng === undefined) {
          const geo = input.address ? await geocodeAddress(input.address) : null;
          if (!geo) {
            throw new ApiError("invalid_request", "Couldn't locate that address. Provide lat+lng or a GeoJSON polygon.");
          }
          lat = geo.lat;
          lng = geo.lng;
        }
        geometry = squarePolygonAroundPoint(lat, lng, clampAcres(input.acres ?? 5));
      }
      const areaAcres = polygonAreaAcres(geometry);

      let created: { id: string };
      try {
        created = await repo.createSite({
          userId: ctx.userId,
          name: input.name,
          address: input.address,
          geometryGeojson: geometry,
          areaAcres,
          enableDrawIntelligence: input.enableDrawIntelligence,
          idempotencyKey: idemKey,
        });
      } catch (err) {
        // Concurrent create with the same idempotency key lost the unique race —
        // return the winner instead of erroring.
        if ((err as { code?: string } | null)?.code === "P2002" && idemKey) {
          const existingId = await repo.findSiteIdByIdempotencyKey(ctx.userId, idemKey);
          if (existingId) {
            const existing = await repo.getSiteForUser(ctx.userId, existingId);
            if (existing) return { data: serializeSiteDetail(existing, includeFinancials) };
          }
        }
        throw err;
      }

      const site = await repo.getSiteForUser(ctx.userId, created.id);
      if (!site) throw new ApiError("server_error", "Site created but could not be read back.");
      return { data: serializeSiteDetail(site, includeFinancials) };
    },
  );
}
