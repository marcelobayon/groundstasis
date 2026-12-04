import { handleWrite, methodNotAllowed, ApiError } from "@/lib/api/handler";
import { parseCreateCheckBody } from "@/lib/api/check-input";
import { submitCheck } from "@/lib/api/check-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// POST /api/v1/checks — submit an on-demand activity check for a registered site.
//
// The three concerns stay separate: AUTHORIZATION is the `checks:write` scope
// (enforced in handleWrite); ENTITLEMENT is an available credit; EXECUTION is
// the (reuse-aware) satellite read. A credit is consumed ONLY on a decisive
// result — never on a data gap, a provider failure, or a reused/retrieved
// result. Optional `Idempotency-Key` header makes retries safe (no re-processing,
// no double charge). Returns 200 with a consistent result body in every case;
// `reused`/`credit_consumed` tell the caller what actually happened.
export async function POST(request: Request) {
  return handleWrite(
    request,
    { scope: "checks:write", operation: "checks.create", route: "/api/v1/checks", successStatus: 200 },
    async (ctx, req) => {
      let raw: unknown;
      try {
        raw = await req.json();
      } catch {
        throw new ApiError("invalid_request", "Request body must be valid JSON.");
      }
      const parsed = parseCreateCheckBody(raw);
      if (!parsed.ok) throw new ApiError("invalid_request", parsed.message);

      const idempotencyKey = req.headers.get("Idempotency-Key") ?? undefined;
      const data = await submitCheck(ctx.userId, {
        siteId: parsed.value.siteId,
        fresh: parsed.value.fresh,
        range: parsed.value.range,
        idempotencyKey,
      });
      return { data };
    },
  );
}

export async function GET() {
  return methodNotAllowed();
}
