import type { SiteStatus } from "./analysis/types";

export function formatDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatPercent(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

export function formatCurrency(v?: number | null): string {
  if (v == null) return "—";
  return v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

export const STATUS_LABEL: Record<SiteStatus, string> = {
  ACTIVE: "Active",
  WATCH: "Watch",
  REVIEW: "Review",
  STASIS: "Stasis",
  DATA_GAP: "Data gap",
};

// Single source of truth for status color, aligned to the brand guide's status
// system. STASIS is red (#EF4444) per the brand guide — previously #FF6B00, which
// collided with the orange action color. These hex values mirror the --status-*
// CSS tokens in globals.css; keep the two in sync.
export const STATUS_COLOR: Record<SiteStatus, string> = {
  ACTIVE: "#00BFA5",
  WATCH: "#F59E0B",
  REVIEW: "#FB8C00",
  STASIS: "#EF4444",
  DATA_GAP: "#64748B",
};

export const CONFIDENCE_LABEL: Record<string, string> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

// Readable text/icon ink for a solid-color chip (status badge). Picks navy or
// white — whichever has higher WCAG contrast on the given background — so
// badges stay legible on light status hues (teal/amber/orange) where white
// text failed AA. Hue-agnostic: works whatever the status colors are set to.
function relLuminance(hex: string): number {
  const n = hex.replace("#", "");
  const ch = [0, 2, 4].map((i) => {
    const v = parseInt(n.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
export function inkOn(backgroundHex: string): string {
  return contrast("#0a192f", backgroundHex) >= contrast("#ffffff", backgroundHex)
    ? "#0a192f"
    : "#ffffff";
}
