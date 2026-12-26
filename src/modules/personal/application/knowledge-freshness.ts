import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import type { SyncRun } from "@/modules/sources/domain/sync-run";
import { isFolderSyncable } from "@/modules/knowledge/domain/source-policy";
import { DomainError } from "@/shared/domain/errors";

export const FRESHNESS_KEY = "prefs:freshness";
export const FRESHNESS_THRESHOLDS = [7, 14, 30] as const;
export type FreshnessThreshold = typeof FRESHNESS_THRESHOLDS[number];
export function validateFreshnessValue(value: unknown): { thresholdDays: FreshnessThreshold } {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1 ||
    !("thresholdDays" in value) || !FRESHNESS_THRESHOLDS.includes(value.thresholdDays as FreshnessThreshold))
    throw new DomainError("INVALID_REQUEST", "Choose a freshness threshold of 7, 14 or 30 days.");
  return { thresholdDays: value.thresholdDays as FreshnessThreshold };
}
export function freshnessThreshold(value: unknown): FreshnessThreshold {
  try { return validateFreshnessValue(value).thresholdDays; } catch { return 30; }
}
/** Why a Source needs attention, most pressing first: Home names the first, Sources lists in this order. */
export const ATTENTION_ORDER = ["failed", "pending", "never", "old"] as const;
export type AttentionStatus = typeof ATTENTION_ORDER[number];
export type FreshnessReminder = { sourceId: string; sourceName: string; status: AttentionStatus; previewId: string | null; lastImportedAt: string | null };
/** The slice of a source list item this computation reads; callers pass their own list models. */
export type FreshnessSourceItem = {
  source: SourceView;
  latestRun: SyncRun | null;
  pendingPreviewId?: string | null;
  latestSuccessfulRun?: SyncRun | null;
};
/** Pending preview takes priority, then failed attempt, then never imported, then age. */
export function knowledgeFreshness(items: FreshnessSourceItem[], thresholdDays: FreshnessThreshold, now: Date): FreshnessReminder[] {
  return items.flatMap(item => {
    if (!isFolderSyncable(item.source)) return [];
    const applied = item.latestSuccessfulRun?.status === "APPLIED" ? item.latestSuccessfulRun : item.latestRun?.status === "APPLIED" ? item.latestRun : null;
    const lastImportedAt = applied?.completedAt ?? null;
    const status = item.pendingPreviewId ? "pending" : item.latestRun?.status === "FAILED" ? "failed" : !lastImportedAt ? "never" :
      now.getTime() - lastImportedAt.getTime() > thresholdDays * 86400000 ? "old" : null;
    return status ? [{sourceId:item.source.id,sourceName:item.source.name,status,previewId:item.pendingPreviewId??null,lastImportedAt:lastImportedAt?.toISOString()??null}] : [];
  });
}
