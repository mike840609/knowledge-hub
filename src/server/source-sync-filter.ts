import { PROFILE_SYNC_FILTERS, type ProfileSyncFilter } from "@/modules/personal/domain/personal-profile";
import { personalProfileRequest } from "./personal-profile";

export const SYNC_FILTER_LABELS: Record<ProfileSyncFilter, string> = {
  folders: "Synced folders",
  successful: "Last sync successful",
  failed: "Last sync failed",
  pending: "Awaiting Apply",
};

/** Previews for a folder that has no Source yet: Sources has no row for them, so they are listed apart. */
export type NewFolderPreview = { previewId: string; name: string };
export type SourceSyncFilterView = { filter: ProfileSyncFilter; label: string; sourceIds: string[]; newFolders: NewFolderPreview[]; pendingBySource?: Record<string, string>; truncated?: boolean };

export function isSyncFilter(value: unknown): value is ProfileSyncFilter {
  return typeof value === "string" && (PROFILE_SYNC_FILTERS as readonly string[]).includes(value);
}

/** 50 rows a page; a bound on pages so a cursor that never ends cannot hold the request. */
const MAX_PAGES = 200;

/**
 * The rows Insights counted for `filter`, read through the same service and repository predicate as its sync overview,
 * so the number a reader clicked and the rows Sources then shows agree (2026-12-24-page-merges-design.md §2). The
 * service authorizes the caller; `null` when it refuses (not My Space, no access) or the filter is unknown.
 */
export async function sourceSyncFilter(workspaceId: string, filter: unknown): Promise<SourceSyncFilterView | null> {
  if (!isSyncFilter(filter)) return null;
  return personalProfileRequest(async (services, caller) => {
    // A Source can have more than one preview awaiting Apply; it is one row in Sources, so it is counted once.
    const sourceIds = new Set<string>();
    const pendingBySource = new Map<string, string>();
    const newFolders: NewFolderPreview[] = [];
    let after: string | undefined;
    for (let pages = 0; pages < MAX_PAGES; pages++) {
      const page = await services.personalProfile.syncItems(caller, workspaceId, { filter, after });
      for (const item of page.items) {
        if (item.sourceId) {
          sourceIds.add(item.sourceId);
          // The unfiltered list can point to a newer preview with blockers.
          if (item.previewId) pendingBySource.set(item.sourceId, item.previewId);
        } else if (item.previewId) newFolders.push({ previewId: item.previewId, name: item.name });
      }
      after = page.nextCursor ?? undefined;
      if (!after) break;
    }
    return { filter, label: SYNC_FILTER_LABELS[filter], sourceIds: [...sourceIds], newFolders,
      ...(pendingBySource.size ? { pendingBySource: Object.fromEntries(pendingBySource) } : {}),
      ...(after ? { truncated: true } : {}),
    };
  });
}
