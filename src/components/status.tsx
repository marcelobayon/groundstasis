import * as React from "react";
import type { SiteStatus, ConfidenceLevel } from "@/lib/analysis/types";
import { STATUS_LABEL, STATUS_COLOR, inkOn } from "@/lib/format";

export function StatusBadge({ status, size = "md" }: { status: SiteStatus; size?: "md" | "lg" }) {
  const color = STATUS_COLOR[status];
  const ink = inkOn(color);
  const style: React.CSSProperties =
    size === "lg" ? { fontSize: 14, padding: "9px 16px" } : {};
  return (
    <span className="badge" style={{ background: color, color: ink, ...style }}>
      <span className="dot" style={{ background: ink }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ConfidenceBadge({ level }: { level: ConfidenceLevel }) {
  const color: Record<ConfidenceLevel, string> = {
    HIGH: "#00bfa5",
    MEDIUM: "#f59e0b",
    LOW: "#64748b",
  };
  const label: Record<ConfidenceLevel, string> = { HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
  return (
    <span className="badge badge-outline" style={{ color: "var(--text)" }}>
      <span className="dot" style={{ background: color[level] }} />
      Confidence: {label[level]}
    </span>
  );
}

/** Circular 0–100 stasis score dial. */
export function StasisScoreDial({
  score,
  color,
  size = 132,
}: {
  score: number;
  color: string;
  size?: number;
}) {
  const stroke = 12;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, score)) / 100;
  const offset = c * (1 - p);
  const cx = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Stasis score ${score} of 100`}>
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
      <circle
        cx={cx}
        cy={cx}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${cx} ${cx})`}
      />
      <text x="50%" y="47%" textAnchor="middle" dominantBaseline="middle" fontSize={size * 0.26} fontWeight="800" fill="var(--text)">
        {score}
      </text>
      <text x="50%" y="64%" textAnchor="middle" fontSize={size * 0.085} fill="var(--muted)">
        / 100
      </text>
    </svg>
  );
}
