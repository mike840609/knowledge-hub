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
/** Pages whose links are being updated, and the title the links have once that ends: the new one, or the old if it failed. */
const underWay = new Map<string, Promise<string>>();

export function lookUpTitleLinks(documentId: string, from: string): Promise<TitleLinksView> {
  return governanceRequest<TitleLinksView>(`${address(documentId)}?from=${encodeURIComponent(from)}`);
}

/**
 * Asks again until every page has had its turn. `progress` is told how many are written so far, also before a failure
 * rejects; what is written stays written, and asking again goes on with the rest.
 */
export function updateTitleLinks(
  documentId: string,
  titles: { from: string; to: string },
  progress?: (updated: number) => void,
): Promise<{ updated: number; skipped: TitleLinkSkip[] }> {
  const run = write(documentId, titles, progress);
  const ended = run.then(() => titles.to, () => titles.from).finally(() => {
    if (underWay.get(documentId) === ended) underWay.delete(documentId);
  });
  underWay.set(documentId, ended);
  return run;
}

async function write(documentId: string, titles: { from: string; to: string }, progress?: (updated: number) => void) {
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
    tabs?.close();
    if (updated > 0) window.dispatchEvent(new Event("kh:workspace-mutation"));
  }
}

/** What comes as news after an update: every page it left, but the locked and synced ones the reader was `told` of before. */
export function refusedPages(skipped: readonly TitleLinkSkip[], told?: TitleLinksView | null): TitleLinkSkip[] {
  // Of more pages than the list holds, the reader was told how many are blocked, not which.
  const known = (page: TitleLinkSkip) => !!told && (told.total > told.pages.length || told.pages.some((one) => one.documentId === page.documentId && one.blocked));
  return skipped.filter((page) => page.reason === "CHANGED" || page.reason === "NOT_WRITTEN" || !known(page));
}

export const documents = (count: number) => `${count} ${count === 1 ? "document" : "documents"}`;

export function updatedMessage(updated: number, refused: number): string {
  if (updated === 0) return refused === 0 ? "No links were left to update." : `No links were updated. ${documents(refused)} could not be updated.`;
  return `Updated links in ${documents(updated)}.${refused > 0 ? ` ${refused} could not be updated.` : ""}`;
}

/**
 * For a page renamed and no longer on screen: offers the update in a toast, when at least one page can be updated. Never
 * rejects: nobody asked for it, so a failure to look is not reported.
 *
 * An update under way goes first. The page may have been renamed again meanwhile, and then the title it wrote is old, too.
 */
export async function offerTitleLinks(toast: (request: ToastRequest) => void, documentId: string, previous: string): Promise<void> {
  const from = (await underWay.get(documentId)) ?? previous;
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
