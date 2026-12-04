import type { SiteEvaluation, SiteStatus } from "@/lib/analysis/types";

// The compact result snapshot persisted on an API check (AnalysisRun.resultJson)
// and returned to the caller. Storing it lets a reused or retrieved check return
// the IDENTICAL shape as a freshly computed one, without re-running analysis.

export interface CheckResultSnapshot {
  status: SiteStatus;
  stasisScore: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  explanation: string;
  observationCount: number;
  analysisVersion: string;
  thresholdsVersion: string;
}

export function snapshotFromEvaluation(ev: SiteEvaluation): CheckResultSnapshot {
  return {
    status: ev.status,
    stasisScore: ev.stasis.score,
    confidence: ev.confidence.level,
    explanation: ev.explanation,
    observationCount: ev.usableObservationCount,
    analysisVersion: ev.analysisVersion,
    thresholdsVersion: ev.thresholdsVersion,
  };
}
