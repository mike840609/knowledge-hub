"use client";

import { createContext, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

/** What the document's header needs to offer a way into its discussions. */
export type ReviewEntry = {
  /** Every discussion, and those still open — what the owner's list shows by default, so what the control shows. */
  count: number;
  awaiting: number;
  /** Share-link comments the owner has not seen; clears when the panel opens. */
  unread: number;
  open: boolean;
  toggle: () => void;
};

type Shared = {
  /** Undefined until the panel reports whether it offers a comments button. */
  entry: ReviewEntry | null | undefined;
  publish: (entry: ReviewEntry | null) => void;
  /** The header's control, so the panel can hand focus back to it on closing. */
  buttonRef: RefObject<HTMLButtonElement | null>;
};

/**
 * Whether the header shows a way into the discussions. The owner may start a comment before the
 * thread request has answered, so the control is there from the first editable frame; the counts
 * and unread badge fill in when they arrive.
 */
export function reviewEntryOffered({ canStartComment, canStartDiscussion, count, open, unread }: {
  canStartComment: boolean;
  canStartDiscussion: boolean;
  count: number;
  open: boolean;
  unread: number;
}): boolean {
  return canStartComment || canStartDiscussion || count > 0 || open || unread > 0;
}

const Context = createContext<Shared | null>(null);

/**
 * Joins the discussions panel, which is under the article, to the document's header, which is
 * above it: the panel says how many discussions there are and whether they are open, and the
 * header draws the control. The header is pinned, so the control is in reach wherever the reader
 * is, and it is chrome that was already there, so a document's discussions arriving move nothing.
 */
export function ReviewEntryProvider({ children }: { children: ReactNode }) {
  const [entry, publish] = useState<ReviewEntry | null>();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const shared = useMemo(() => ({ entry, publish, buttonRef }), [entry]);
  return <Context value={shared}>{children}</Context>;
}

export function useReviewEntry(): Shared | null {
  return useContext(Context);
}
