export const dynamic = "force-dynamic";

// GET /claim?t=<token> — confirmation page. Rendering this consumes NOTHING, so
// an email client or preview bot that pre-fetches the link cannot burn the claim.
// The button POSTs the token to /api/v1/claim, which mints and shows the key once.

export default function ClaimPage({ searchParams }: { searchParams: { t?: string } }) {
  const token = typeof searchParams?.t === "string" ? searchParams.t : "";

  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9", fontFamily: "-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif", color: "#0A192F" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: 24 }}>
        <div style={{ fontWeight: 700, letterSpacing: ".14em", fontSize: 13, color: "#64748B", textTransform: "uppercase", marginTop: 24 }}>
          Ground Stasis
        </div>
        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, marginTop: 12, overflow: "hidden" }}>
          <div style={{ height: 4, background: "#FF6B00" }} />
          <div style={{ padding: 28 }}>
            {token ? (
              <>
                <h1 style={{ margin: "0 0 8px", fontSize: 20 }}>Claim your API key</h1>
                <p style={{ margin: "0 0 18px", fontSize: 14, color: "#64748B", lineHeight: 1.6 }}>
                  Your key is generated when you claim it and shown only once. This link works until it expires or is replaced.
                </p>
                <form method="post" action="/api/v1/claim">
                  <input type="hidden" name="token" value={token} />
                  <button
                    type="submit"
                    style={{ background: "#FF6B00", color: "#fff", border: 0, fontWeight: 600, fontSize: 15, padding: "12px 20px", borderRadius: 8, cursor: "pointer" }}
                  >
                    Reveal my API key
                  </button>
                </form>
              </>
            ) : (
              <>
                <h1 style={{ margin: "0 0 8px", fontSize: 20 }}>This claim link is incomplete</h1>
                <p style={{ margin: 0, fontSize: 14, color: "#64748B", lineHeight: 1.6 }}>
                  Open the full link from your confirmation email or checkout success page.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
