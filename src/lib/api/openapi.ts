// OpenAPI 3.1 description of the Ground Stasis API v1. Served verbatim at
// /api/v1/openapi.json and used to drive the human docs page. Kept in sync by
// hand (small surface); openapi.test.ts guards that every live path is listed.

const ErrorResponse = {
  description: "Error",
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/Error" },
    },
  },
};

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "Ground Stasis API",
    version: "1.0.0",
    description: [
      "Read access to your Ground Stasis monitoring data: sites, their satellite observation history, and one-off activity-check results.",
      "",
      "## What this is",
      "Ground Stasis reports changes in *observable* construction activity from satellite imagery. It is a supplementary signal, not verification. It does NOT verify construction quality, draw eligibility, project completion, fraud, dollars spent, or loan performance, and it does not replace physical inspection. Interior work is not observable.",
      "",
      "## Classification meanings (`status`)",
      "- `ACTIVE` — observed change consistent with ongoing activity.",
      "- `WATCH` — activity present but slowing; worth monitoring.",
      "- `REVIEW` — signal is ambiguous; a human should look.",
      "- `STASIS` — little or no observable change over the baseline window. This may indicate a slowdown or simply a lack of observable change; it is NOT proof that construction has stopped, and is subject to imagery availability and site characteristics.",
      "- `DATA_GAP` — not enough usable imagery to decide. `DATA_GAP` is never reported as `STASIS`; treat it as 'insufficient evidence', not inactivity.",
      "- `PAUSED` — monitoring suspended (e.g. lapsed subscription).",
      "",
      "## Confidence (`confidence`)",
      "`HIGH` / `MEDIUM` / `LOW` reflect imagery quality, observation density, and baseline strength. Weigh results accordingly; `LOW` should not drive an irreversible decision alone.",
      "",
      "## Authentication",
      "Send your API key as `Authorization: Bearer gs_live_…` (or `X-API-Key`). Keys are currently created in your account dashboard. Each key carries scopes; `loan_amount`/`loan_number` are returned only to keys holding `financials:read`.",
      "",
      "## Errors",
      "All errors return `{ \"error\": { \"code\", \"message\" } }`. Codes: `unauthorized` (401), `forbidden` (403, missing scope), `not_found` (404), `validation` (400), `rate_limited` (429 — honor `Retry-After` / `X-RateLimit-*`). 429 and 5xx are safe to retry with backoff; 400/401/403/404 are not.",
      "",
      "## Scope of this version",
      "v1 lets you read sites, observations, and checks, and register a site for monitoring (POST /sites, requires `sites:write` + a plan seat). Self-service credentials are issued after purchase (see POST /claim). Programmatic check submission is on the roadmap.",
    ].join("\n"),
  },
  servers: [{ url: "https://groundstasis.com/api/v1" }],
  security: [{ bearerAuth: [] }],
  tags: [
    { name: "Sites", description: "Monitored construction sites and their observation history." },
    { name: "Checks", description: "One-off activity checks." },
    { name: "Usage", description: "Your API usage and rate-limit headroom." },
  ],
  paths: {
    "/sites": {
      get: {
        tags: ["Sites"],
        summary: "List sites",
        description: "Every site owned by the authenticated key's account. Requires the `sites:read` scope.",
        operationId: "listSites",
        parameters: [
          {
            name: "loan_number",
            in: "query",
            required: false,
            description: "Filter to sites with this loan number (CRM lookups, e.g. a Salesforce record).",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "A list of site summaries.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: { type: "array", items: { $ref: "#/components/schemas/SiteSummary" } },
                  },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "429": ErrorResponse,
        },
      },
      post: {
        tags: ["Sites"],
        summary: "Register a site",
        description:
          "Register a construction site for monitoring. Requires the `sites:write` scope AND an available plan seat (entitlement) — a key with the scope but no free seat gets 402. Provide a GeoJSON `geometry` Polygon, or `lat`+`lng`, or an `address` to geocode, plus optional `acres` (default 5). Pass an `Idempotency-Key` header to make retries safe.",
        operationId: "createSite",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            description: "A client-chosen key; a repeat with the same key returns the original site instead of creating a duplicate.",
            schema: { type: "string" },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name"],
                properties: {
                  name: { type: "string" },
                  address: { type: "string", description: "Street address; geocoded server-side if lat/lng omitted." },
                  lat: { type: "number" },
                  lng: { type: "number" },
                  acres: { type: "number", description: "Approximate site size; builds the area of interest (default 5)." },
                  geometry: { type: "object", description: "A GeoJSON Polygon, as an alternative to a point + acres." },
                  enable_draw_intelligence: { type: "boolean", description: "Opt into the Draw Intelligence add-on if a CDI seat is free." },
                },
              },
            },
          },
        },
        responses: {
          "201": {
            description: "The created site.",
            content: {
              "application/json": {
                schema: { type: "object", properties: { data: { $ref: "#/components/schemas/SiteDetail" } } },
              },
            },
          },
          "400": ErrorResponse,
          "401": ErrorResponse,
          "402": ErrorResponse,
          "403": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/sites/{id}": {
      get: {
        tags: ["Sites"],
        summary: "Get a site",
        description:
          "Full detail for one site you own. Requires the `sites:read` scope. Private loan metadata (`loan_amount`, `loan_number`) is omitted unless the key also holds the `financials:read` scope.",
        operationId: "getSite",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "The site.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { data: { $ref: "#/components/schemas/SiteDetail" } },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "404": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/sites/{id}/observations": {
      get: {
        tags: ["Sites"],
        summary: "List a site's observations",
        description:
          "Paginated satellite observation history for a site, newest first. Pass the returned `next_cursor` as `?cursor=` to page on. Requires the `sites:read` scope.",
        operationId: "listObservations",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          {
            name: "limit",
            in: "query",
            required: false,
            description: "Page size, 1–100 (default 50).",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 50 },
          },
          {
            name: "cursor",
            in: "query",
            required: false,
            description: "Opaque cursor from a previous response's `next_cursor`.",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "A page of observations.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: { type: "array", items: { $ref: "#/components/schemas/Observation" } },
                    next_cursor: { type: ["string", "null"] },
                  },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "404": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/checks": {
      post: {
        tags: ["Checks"],
        summary: "Submit an on-demand activity check",
        description:
          "Run an activity check against a registered site (register it first via POST /sites). Requires the `checks:write` scope AND an available credit (entitlement). " +
          "RESULT REUSE: a decisive result within the freshness window is returned WITHOUT a new satellite read and WITHOUT consuming a credit (`reused: true`). " +
          "A credit is consumed only on a fresh, decisive result — never on a data gap, a provider/processing failure, or a reused/retrieved result. " +
          "Pass `fresh: true` to force a new read (still subject to credits and the per-site cooldown). An `Idempotency-Key` header makes retries safe: the same key returns the same result with no re-processing and no double charge.",
        operationId: "createCheck",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            schema: { type: "string" },
            description: "Client-supplied key; a replay returns the original result without re-processing or re-charging.",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["site_id"],
                properties: {
                  site_id: { type: "string", description: "A site registered via POST /sites." },
                  fresh: {
                    type: "boolean",
                    default: false,
                    description: "Force a fresh satellite read even if a recent decisive result exists.",
                  },
                  from: { type: "string", format: "date", description: "Optional analysis window start (ISO). Provide with `to`." },
                  to: { type: "string", format: "date", description: "Optional analysis window end (ISO). Provide with `from`." },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description:
              "The check result. `reused` and `credit_consumed` report what actually happened; `credits_remaining` is the balance after the call.",
            content: {
              "application/json": {
                schema: { type: "object", properties: { data: { $ref: "#/components/schemas/CheckResult" } } },
              },
            },
          },
          "400": ErrorResponse,
          "401": ErrorResponse,
          "402": ErrorResponse,
          "403": ErrorResponse,
          "404": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/checks/{id}": {
      get: {
        tags: ["Checks"],
        summary: "Get an activity check",
        description:
          "Result of a one-off activity check. Ownership is matched on the check's email == your account email. Requires the `sites:read` scope.",
        operationId: "getCheck",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "The check.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { data: { $ref: "#/components/schemas/Check" } },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "404": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/me": {
      get: {
        tags: ["Account"],
        summary: "Identify the account behind a key",
        description: "Returns the account id and the key's scopes. Any valid key works (no scope required).",
        operationId: "getMe",
        responses: {
          "200": {
            description: "Account identity.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: {
                      type: "object",
                      properties: {
                        account_id: { type: "string" },
                        scopes: { type: "array", items: { type: "string" } },
                      },
                    },
                  },
                },
              },
            },
          },
          "401": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/webhooks": {
      get: {
        tags: ["Webhooks"],
        summary: "List webhook endpoints",
        description: "Active endpoints for the key's account. Requires `webhooks:manage`.",
        operationId: "listWebhooks",
        responses: {
          "200": {
            description: "Endpoints.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { data: { type: "array", items: { $ref: "#/components/schemas/WebhookEndpoint" } } },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "429": ErrorResponse,
        },
      },
      post: {
        tags: ["Webhooks"],
        summary: "Subscribe a webhook endpoint",
        description:
          "Register an https target URL for events (this is the Zapier REST Hook subscribe call). Requires `webhooks:manage`.",
        operationId: "subscribeWebhook",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["target_url", "events"],
                properties: {
                  target_url: { type: "string", format: "uri" },
                  events: { type: "array", items: { type: "string" } },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Created endpoint.",
            content: {
              "application/json": {
                schema: { type: "object", properties: { data: { $ref: "#/components/schemas/WebhookEndpoint" } } },
              },
            },
          },
          "400": ErrorResponse,
          "401": ErrorResponse,
          "403": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/webhooks/{id}": {
      delete: {
        tags: ["Webhooks"],
        summary: "Unsubscribe a webhook endpoint",
        description: "Disable an endpoint (the Zapier REST Hook unsubscribe call). Requires `webhooks:manage`.",
        operationId: "unsubscribeWebhook",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Deleted.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { data: { type: "object", properties: { deleted: { type: "boolean" } } } },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "404": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/usage": {
      get: {
        tags: ["Usage"],
        summary: "Get usage",
        description: "Month-to-date request total, rate-limit headroom, and credit balance + recent transactions. Requires the `usage:read` scope.",
        operationId: "getUsage",
        responses: {
          "200": {
            description: "Usage summary.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    period: { type: "object" },
                    usage: { type: "object" },
                    rate_limit: { type: "object" },
                    credits: {
                      type: "object",
                      description: "Intelligence-check credits. A credit is spent only on a successfully delivered check.",
                      properties: {
                        balance: { type: "integer" },
                        recent: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              delta: { type: "integer" },
                              reason: { type: "string" },
                              created_at: { type: "string", format: "date-time" },
                              expires_at: { type: ["string", "null"], format: "date-time" },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          "401": ErrorResponse,
          "403": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
    "/claim": {
      post: {
        tags: ["Account"],
        summary: "Claim an API key",
        description:
          "Redeem a one-time claim token (issued after a completed purchase) for an API key. No bearer auth — the claim token itself authorizes. The key is generated now and returned ONCE; it cannot be retrieved again. A second claim, a replaced link, or an expired link returns 410.",
        operationId: "claimApiKey",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token"],
                properties: { token: { type: "string", description: "The claim token from your claim URL." } },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "The API key, shown once.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    data: {
                      type: "object",
                      properties: {
                        api_key: { type: "string" },
                        scopes: { type: "array", items: { type: "string" } },
                        warning: { type: "string" },
                      },
                    },
                  },
                },
              },
            },
          },
          "404": ErrorResponse,
          "410": ErrorResponse,
          "429": ErrorResponse,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "Send your API key as `Authorization: Bearer gs_live_…` (or the `X-API-Key` header).",
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: { code: { type: "string" }, message: { type: "string" } },
            required: ["code", "message"],
          },
        },
      },
      SiteSummary: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          address: { type: ["string", "null"] },
          status: {
            type: "string",
            enum: ["ACTIVE", "WATCH", "REVIEW", "STASIS", "DATA_GAP", "PAUSED"],
            description:
              "Observed-activity classification. STASIS = little/no observable change (a possible slowdown, not proof work stopped). DATA_GAP = insufficient usable imagery; never equivalent to STASIS. See the API description for full definitions.",
          },
          stasis_score: {
            type: "integer",
            description: "0–100. Higher = less observable change relative to the site's baseline. Interpret alongside confidence, never alone.",
          },
          confidence: {
            type: "string",
            enum: ["HIGH", "MEDIUM", "LOW"],
            description: "Reliability of this classification given imagery quality and observation density. LOW should not drive an irreversible decision alone.",
          },
          last_evaluated_at: { type: ["string", "null"], format: "date-time" },
        },
      },
      SiteDetail: {
        allOf: [
          { $ref: "#/components/schemas/SiteSummary" },
          {
            type: "object",
            properties: {
              latitude: { type: ["number", "null"] },
              longitude: { type: ["number", "null"] },
              area_acres: { type: ["number", "null"] },
              loan_amount: { type: ["number", "null"] },
              loan_number: { type: ["string", "null"] },
              construction_start: { type: ["string", "null"], format: "date-time" },
              construction_end: { type: ["string", "null"], format: "date-time" },
              draw_intelligence: { type: "boolean" },
              created_at: { type: "string", format: "date-time" },
              updated_at: { type: "string", format: "date-time" },
            },
          },
        ],
      },
      Metrics: {
        type: "object",
        properties: {
          mean_ndvi: { type: ["number", "null"] },
          median_ndvi: { type: ["number", "null"] },
          mean_ndbi: { type: ["number", "null"] },
          median_ndbi: { type: ["number", "null"] },
          mean_bsi: { type: ["number", "null"] },
          median_bsi: { type: ["number", "null"] },
          site_change_percent: { type: ["number", "null"] },
          change_velocity: { type: ["number", "null"] },
          baseline_deviation: { type: ["number", "null"] },
          confidence: { type: "string", enum: ["HIGH", "MEDIUM", "LOW"] },
        },
      },
      Observation: {
        type: "object",
        properties: {
          id: { type: "string" },
          observation_date: { type: "string", format: "date-time" },
          provider: { type: "string" },
          provider_observation_id: { type: "string" },
          cloud_percent: { type: ["number", "null"] },
          usable_pixel_percent: { type: ["number", "null"] },
          quality_status: { type: "string", enum: ["OK", "LOW_QUALITY"] },
          imagery_url: { type: ["string", "null"] },
          created_at: { type: "string", format: "date-time" },
          metrics: { oneOf: [{ $ref: "#/components/schemas/Metrics" }, { type: "null" }] },
        },
      },
      WebhookEndpoint: {
        type: "object",
        properties: {
          id: { type: "string" },
          url: { type: "string", format: "uri" },
          events: { type: "array", items: { type: "string" } },
          active: { type: "boolean" },
        },
      },
      Check: {
        type: "object",
        properties: {
          id: { type: "string" },
          paid: { type: "boolean" },
          site_name: { type: ["string", "null"] },
          address: { type: ["string", "null"] },
          status: { type: ["string", "null"], enum: ["ACTIVE", "WATCH", "REVIEW", "STASIS", "DATA_GAP", "PAUSED", null] },
          stasis_score: { type: ["integer", "null"] },
          confidence: { type: ["string", "null"], enum: ["HIGH", "MEDIUM", "LOW", null] },
          provider: { type: ["string", "null"] },
          analyzed_at: { type: ["string", "null"], format: "date-time" },
          created_at: { type: "string", format: "date-time" },
        },
      },
      CheckResult: {
        type: "object",
        description: "The result of an on-demand check. Identical shape whether freshly computed, reused, or an idempotent replay.",
        properties: {
          check_id: { type: "string", description: "Traces to the analysis run and, if billable, the credit ledger entry." },
          site_id: { type: "string" },
          status: { type: "string", enum: ["ACTIVE", "WATCH", "REVIEW", "STASIS", "DATA_GAP"] },
          stasis_score: { type: "integer", description: "0–100 monitoring score — NOT a probability of abandonment." },
          confidence: { type: "string", enum: ["HIGH", "MEDIUM", "LOW"] },
          observation_count: { type: "integer", description: "Usable observations behind this result." },
          explanation: { type: "string" },
          as_of: { type: ["string", "null"], format: "date-time" },
          analysis_version: { type: "string" },
          thresholds_version: { type: "string" },
          reused: { type: "boolean", description: "True when served from an existing result with no new satellite read." },
          reuse_reason: {
            type: ["string", "null"],
            enum: ["fresh_result", "cooldown", "idempotent_replay", null],
          },
          credit_consumed: { type: "boolean", description: "True only on a fresh, decisive result that was charged." },
          credits_remaining: { type: "integer" },
          data_gap: {
            type: "object",
            properties: {
              is_gap: { type: "boolean" },
              cause: {
                type: ["string", "null"],
                enum: ["no_usable_imagery", "insufficient_history", "provider_error", "other", null],
              },
            },
          },
        },
      },
    },
  },
} satisfies Record<string, unknown>;
