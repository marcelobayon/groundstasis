import * as React from "react";
import type { SiteStatus } from "@/lib/analysis/types";
import { StatusBadge, ConfidenceBadge, StasisScoreDial } from "@/components/status";
import { STATUS_COLOR } from "@/lib/format";
import { DemoBadge } from "@/components/brand";

// Static, illustrative portfolio snapshot for the homepage hero.
//
// Purely presentational: NO analysis engine runs here (unlike /demo, which calls
// evaluateSite server-side). That keeps the highest-traffic, SEO-critical page
// fast. Every value below is fictional and flagged "Illustrative" — it is never
// presented as real customer data or real satellite observation.

const STATS: { label: string; value: string }[] = [
  { label: "Sites", value: "24" },
  { label: "Active", value: "18" },
  { label: "Watch", value: "3" },
  { label: "Review", value: "3" },
];

const ROWS: { name: string; status: SiteStatus }[] = [
  { name: "Harbor 7 Mixed-Use", status: "ACTIVE" },
  { name: "Cedar Ridge Phase II", status: "WATCH" },
  { name: "Grove Street Flats", status: "ACTIVE" },
];

export function HeroPreview() {
  return (
    <div className="card hero-preview" aria-label="Illustrative portfolio preview">
      <div className="hero-preview-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 2 }}>
            Portfolio
          </div>
          <strong style={{ fontSize: 15 }}>Monitoring overview</strong>
        </div>
        <DemoBadge label="Illustrative" />
      </div>

      <div className="hero-preview-stats">
        {STATS.map((s) => (
          <div className="hpv-stat" key={s.label}>
            <div className="hpv-stat-n">{s.value}</div>
            <div className="hpv-stat-l">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="hero-preview-focus">
        <StasisScoreDial score={62} color={STATUS_COLOR.REVIEW} size={104} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
            <strong style={{ fontSize: 15 }}>Maplewood Townhomes</strong>
            <StatusBadge status="REVIEW" />
          </div>
          <p className="hpv-focus-note">
            Observed change has fallen below this site&rsquo;s baseline across recent clear passes &mdash; worth a
            closer look.
          </p>
          <ConfidenceBadge level="MEDIUM" />
        </div>
      </div>

      <div className="hero-preview-list">
        {ROWS.map((r) => (
          <div className="hpv-row" key={r.name}>
            <span className="hpv-dot" style={{ background: STATUS_COLOR[r.status] }} />
            <span className="hpv-row-name">{r.name}</span>
            <StatusBadge status={r.status} />
          </div>
        ))}
      </div>
    </div>
  );
}
