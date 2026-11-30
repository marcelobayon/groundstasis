import { NextResponse } from "next/server";
import { hashClaimToken, isClaimExpired, looksLikeClaimToken } from "@/lib/api/claim-token";
import {
  findIssuanceByClaimHash,
  consumeIssuance,
  attachApiKeyToIssuance,
} from "@/lib/api/credential-issuance-store";
import { createApiKey, apiStoreAvailable } from "@/lib/api/store";
import { generateApiKey } from "@/lib/api/keys";
import { errorBody, ERROR_STATUS, type ApiErrorCode } from "@/lib/api/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// POST /api/v1/claim — redeem a one-time claim token for an API key.
// - GET consumes nothing (that's the /claim confirm page); only POST redeems,
//   so email link-scanners and preview bots can't burn a claim.
// - The API key is generated HERE, at claim time; only its hash is stored.
// - The raw key is shown exactly once. A second claim returns 410 gone.
// Agents receive JSON; the browser confirm form receives a one-time HTML page.

function wantsHtml(req: Request, contentType: string): boolean {
  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
    return true;
  }
  return (req.headers.get("accept") ?? "").includes("text/html");
}

function htmlPage(title: string, inner: string): NextResponse {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Ground Stasis</title></head>
<body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0A192F;">
<div style="max-width:560px;margin:48px auto;padding:24px;">
  <div style="font-weight:700;letter-spacing:.14em;font-size:13px;color:#64748B;text-transform:uppercase;">Ground Stasis</div>
  <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;margin-top:12px;overflow:hidden;">
    <div style="height:4px;background:#FF6B00;"></div>
    <div style="padding:28px;">${inner}</div>
  </div>
</div></body></html>`;
  return new NextResponse(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

function fail(code: ApiErrorCode, message: string, html: boolean): NextResponse {
  if (html) {
    return htmlPage("Claim", `<h1 style="margin:0 0 8px;font-size:20px;">Couldn't issue your key</h1>
      <p style="margin:0;font-size:14px;color:#64748B;line-height:1.6;">${message}</p>`);
  }
  return NextResponse.json(errorBody(code, message), { status: ERROR_STATUS[code] });
}

async function readToken(req: Request, contentType: string): Promise<string> {
  try {
    if (contentType.includes("application/json")) {
      return String(((await req.json()) as { token?: string }).token ?? "").trim();
    }
    const form = await req.formData();
    return String(form.get("token") ?? form.get("t") ?? "").trim();
  } catch {
    return "";
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  const contentType = req.headers.get("content-type") ?? "";
  const html = wantsHtml(req, contentType);

  if (!apiStoreAvailable()) {
    return fail("server_error", "API is not configured.", html);
  }

  const token = await readToken(req, contentType);
  if (!looksLikeClaimToken(token)) {
    return fail("not_found", "This claim link isn't valid.", html);
  }

  const issuance = await findIssuanceByClaimHash(hashClaimToken(token));
  if (!issuance) return fail("not_found", "This claim link isn't valid.", html);
  if (issuance.claimedAt) return fail("gone", "This key was already issued. Request a replacement claim link.", html);
  if (issuance.supersededById) return fail("gone", "This claim link was replaced by a newer one.", html);
  if (isClaimExpired(issuance.expiresAt)) return fail("gone", "This claim link has expired. Request a replacement.", html);

  // Atomically consume (single-use, race-safe) BEFORE minting the key.
  const won = await consumeIssuance(issuance.id);
  if (!won) return fail("gone", "This claim link was just used. Request a replacement if needed.", html);

  const gen = generateApiKey();
  const key = await createApiKey({
    userId: issuance.userId,
    name: issuance.keyName,
    prefix: gen.prefix,
    hashedKey: gen.hashedKey,
    scopes: issuance.grantedScopes,
  });
  await attachApiKeyToIssuance(issuance.id, key.id);

  if (html) {
    return htmlPage(
      "Your API key",
      `<h1 style="margin:0 0 8px;font-size:20px;">Your API key</h1>
       <p style="margin:0 0 14px;font-size:14px;color:#64748B;line-height:1.6;">Copy it now — it is shown once and cannot be retrieved again.</p>
       <code style="display:block;word-break:break-all;background:#0A192F;color:#fff;padding:14px;border-radius:8px;font-size:14px;">${gen.plaintext}</code>
       <p style="margin:14px 0 0;font-size:12px;color:#94a3b8;">Scopes: ${issuance.grantedScopes.join(", ") || "none"}. Send it as <code>Authorization: Bearer …</code>.</p>`,
    );
  }
  return NextResponse.json({
    data: {
      api_key: gen.plaintext,
      scopes: issuance.grantedScopes,
      warning: "Store this now. It is shown once and cannot be retrieved again.",
    },
  });
}

export function GET(): NextResponse {
  // The confirm page lives at /claim and renders a POST button. A bare GET here
  // must never consume a claim.
  return NextResponse.json(errorBody("method_not_allowed", "Use POST to redeem a claim, or open /claim."), {
    status: ERROR_STATUS.method_not_allowed,
  });
}
