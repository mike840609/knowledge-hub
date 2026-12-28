import type { ReviewArrival, ReviewStatus, ReviewVisibility } from "@/modules/knowledge/domain/document-review";

/** Where the owner's closing of the rail on a document is remembered, as the discussions it was closed on. The root layout's pre-paint script reads it too. */
export const dismissedKey = (documentId: string) => `kh:review-dismissed:${documentId}`;

/**
 * Whether the rail opens by itself when the document is opened: when a discussion awaits the owner
 * that the owner has not already closed the rail on. So it is there when someone has said something
 * new, and stays out of the way once that has been seen — or dealt with. The one the address asks for always opens it.
 */
export function opensOnArrival({ awaiting, asked }: Pick<ReviewArrival, "awaiting" | "asked">, dismissed: readonly string[]): boolean {
  return asked || awaiting.some((id) => !dismissed.includes(id));
}

/**
 * What the loaded discussions made of an arrival. Back and Forward bring the page as it was first answered, the same
 * object however long ago that was; a page asked for anew brings another.
 */
const learned = new WeakMap<ReviewArrival, string[]>();
export const learnAwaiting = (arrival: ReviewArrival, awaiting: string[]) => { learned.set(arrival, awaiting); };
/** The arrival, with what is known by now to await the owner. */
export const asKnownNow = (arrival: ReviewArrival): ReviewArrival => ({ ...arrival, awaiting: learned.get(arrival) ?? arrival.awaiting });

/** Where a shared page's reader closing the rail is remembered. The token is already this browser's: it is in its address bar and history. */
export const sharedDismissedKey = (token: string) => `kh:share-review-dismissed:${token}`;

type ReaderDiscussion = { id: string; status: ReviewStatus; comments: readonly { own: boolean; visibility: ReviewVisibility; deleted?: boolean }[] };

/**
 * What a shared page's reader has not answered: open discussions whose last word that stands is
 * not the reader's own. A reader who is not signed in owns nothing, so for them it is every open one.
 */
export function awaitingReader(threads: readonly ReaderDiscussion[]): string[] {
  const last = (thread: ReaderDiscussion) => thread.comments.filter((comment) => comment.visibility === "VISIBLE" && !comment.deleted).at(-1);
  return threads.filter((thread) => thread.status === "OPEN" && last(thread) && !last(thread)!.own).map((thread) => thread.id);
}

/** The new comments in `next` that `previous` did not have: what a reader coming back has not seen. */
export function newComments(previous: readonly { comments: readonly { id: string }[] }[], next: readonly { comments: readonly { id: string; own: boolean }[] }[]): number {
  const seen = new Set(previous.flatMap((thread) => thread.comments.map((comment) => comment.id)));
  return next.flatMap((thread) => thread.comments).filter((comment) => !seen.has(comment.id) && !comment.own).length;
}

export function parseDismissed(stored: string | null): string[] {
  try {
    const value: unknown = JSON.parse(stored ?? "");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}
