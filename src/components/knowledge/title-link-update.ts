import type { ToastRequest } from "@/components/ui/toast";
import { governanceRequest } from "@/components/workspaces/governance-error";
import { UNTITLED } from "@/lib/authored-title";
import type { TitleLinkSkip, TitleLinksUpdate, TitleLinksView } from "@/modules/knowledge/application/title-link-service";
import { rememberReplacement } from "./replaced-revisions";

/**
 * After a rename: which documents still link to the page by its old title, and writing the new one there
 * (`2026-12-27-rename-updates-links-design.md`). The box in the open page asks (`rename-impact`); once that page is
 * gone, a toast does.
 */

const address = (documentId: string) => `/api/documents/${documentId}/title-links`;
/** Pages whose links are being updated: leaving one meanwhile offers nothing, since it is already happening. */
const underWay = new Set<string>();

export function lookUpTitleLinks(documentId: string, from: string): Promise<TitleLinksView> {
  return governanceRequest<TitleLinksView>(`${address(documentId)}?from=${encodeURIComponent(from)}`);
}

/**
 * Asks again until every page has had its turn. `progress` is told how many are written so far, also before a failure
 * rejects; what is written stays written, and asking again goes on with the rest.
 */
export async function updateTitleLinks(
  documentId: string,
  titles: { from: string; to: string },
  progress?: (updated: number) => void,
): Promise<{ updated: number; skipped: TitleLinkSkip[] }> {
  underWay.add(documentId);
  const tabs = typeof BroadcastChannel === "function" ? new BroadcastChannel("kh:document-saved") : null;
  const skipped: TitleLinkSkip[] = [];
  let updated = 0;
  try {
    for (let after: string | null | undefined; after !== null;) {
      const answer: TitleLinksUpdate = await governanceRequest<TitleLinksUpdate>(address(documentId), "POST", { ...titles, ...(after ? { after } : {}) }, { notifyMutation: false });
      for (const page of answer.updated) {
        rememberReplacement(page.previousRevisionId, page.revisionId);
        tabs?.postMessage({ documentId: page.documentId, revisionId: page.revisionId });
      }
      updated += answer.updated.length;
      skipped.push(...answer.skipped);
      progress?.(updated);
      after = answer.next;
    }
    return { updated, skipped };
  } finally {
    underWay.delete(documentId);
    tabs?.close();
    if (updated > 0) window.dispatchEvent(new Event("kh:workspace-mutation"));
  }
}

/** Locked and synced pages are named before the update; only these come as news after it. */
export function refusedPages(skipped: readonly TitleLinkSkip[]): TitleLinkSkip[] {
  return skipped.filter((page) => page.reason === "CHANGED" || page.reason === "NOT_WRITTEN");
}

export const documents = (count: number) => `${count} ${count === 1 ? "document" : "documents"}`;

export function updatedMessage(updated: number, refused: number): string {
  if (updated === 0) return refused === 0 ? "No links were left to update." : `No links were updated. ${documents(refused)} could not be updated.`;
  return `Updated links in ${documents(updated)}.${refused > 0 ? ` ${refused} could not be updated.` : ""}`;
}

/**
 * For a page renamed and no longer on screen: offers the update in a toast, when at least one page can be updated. Never
 * rejects: nobody asked for it, so a failure to look is not reported.
 */
export async function offerTitleLinks(toast: (request: ToastRequest) => void, documentId: string, from: string): Promise<void> {
  if (underWay.has(documentId)) return;
  const view = await lookUpTitleLinks(documentId, from).catch(() => null);
  if (!view || view.updatable === 0 || view.title === UNTITLED || underWay.has(documentId)) return;
  toast({
    message: `${documents(view.total)} still ${view.total === 1 ? "links" : "link"} to “${from}”.`,
    // It is shown as the reader arrives somewhere else, and an address there may redirect.
    survivesNavigation: true,
    undo: {
      label: "Update links",
      busyLabel: "Updating…",
      run: async () => {
        const { updated, skipped } = await updateTitleLinks(documentId, { from, to: view.title });
        return updatedMessage(updated, refusedPages(skipped).length);
      },
      failureMessage: `Could not update all the links. The rest still say “${from}”.`,
    },
  });
}
