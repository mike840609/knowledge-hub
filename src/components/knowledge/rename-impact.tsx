"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { GovernanceError, governanceFailure, type GovernanceFailure } from "@/components/workspaces/governance-error";
import { UNTITLED } from "@/lib/authored-title";
import type { TitleLinkPage, TitleLinkSkip, TitleLinksView } from "@/modules/knowledge/application/title-link-service";
import { UnsavedDocumentError, saveOpenEditor } from "./document-flush";
import { documentPath } from "./rendered-links";
import { documents, lookUpTitleLinks, refusedPages, updateTitleLinks, updatedMessage } from "./title-link-update";

/** Autosave saves half a title in a pause; the links are looked up once the saved one has stood for this long. */
const SETTLED_MS = 1_000;

const REASONS: Record<TitleLinkSkip["reason"], string> = {
  LOCKED: "Locked",
  SYNCED: "Synced from a folder",
  CHANGED: "Changed while updating",
  NOT_WRITTEN: "A link there could not be rewritten",
};

/**
 * The page was renamed, and documents link to it by the title it had: offers to write the new one there
 * (`2026-12-27-rename-updates-links-design.md`, part 1). It stays until it is answered.
 *
 * `previous`: the title the links may still have, the one the page was opened with or had when this was last answered.
 * `title` is what the page is called as it is written, `saved` what it is stored as.
 */
export function RenameImpact({ documentId, previous, title, saved, onAnswered }: {
  documentId: string;
  previous: string;
  title: string;
  saved: string;
  /** Answered: from now on only links by `title` may need an update. */
  onAnswered: (title: string) => void;
}) {
  const toast = useToast();
  const [view, setView] = useState<TitleLinksView | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [refused, setRefused] = useState<{ updated: number; pages: TitleLinkSkip[] } | null>(null);
  const [failure, setFailure] = useState<GovernanceFailure | null>(null);
  /** The page was renamed while an update ran, and links were given this title before it was: they are asked about next. */
  const between = useRef<string | null>(null);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);

  useEffect(() => {
    setRefused(null);
    if (previous === saved) { setView(null); return; }
    let current = true;
    const timer = setTimeout(() => {
      // Nobody asked for this look: when it fails there is no box, and the one on leaving looks again.
      void lookUpTitleLinks(documentId, previous).then((found) => { if (current) setView(found); }, () => {});
    }, SETTLED_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [documentId, previous, saved]);

  function answer(now: string) {
    setView(null);
    setRefused(null);
    setFailure(null);
    onAnswered(between.current ?? now);
    between.current = null;
  }

  async function update() {
    let done = 0;
    let to = title;
    setProgress(0);
    setFailure(null);
    try {
      await saveOpenEditor(documentId);
      const now = await lookUpTitleLinks(documentId, previous);
      setView(now);
      to = now.title;
      if (to === UNTITLED || (now.total > 0 && now.updatable === 0)) return;
      const { updated, skipped } = await updateTitleLinks(documentId, { from: previous, to }, (count) => { done = count; setProgress(count); });
      const pages = refusedPages(skipped, view);
      const message = updatedMessage(updated, pages.length);
      if (pages.length === 0) {
        toast({ message });
        if (here.current) answer(to);
      } else if (here.current) setRefused({ updated, pages });
      else toast({ message, tone: "danger" });
    } catch (error) {
      const reason = error instanceof UnsavedDocumentError
        ? { code: "UNSAVED", message: "Save this document first, then update the links." }
        : governanceFailure(error);
      if (!here.current) {
        toast({ message: `Could not update all the links to “${previous}”. ${reason.message}`, tone: "danger" });
      } else if (reason.code === "REVISION_CONFLICT") {
        if (done > 0) between.current ??= to;
        setView(await lookUpTitleLinks(documentId, previous).catch(() => null));
      } else setFailure(reason);
    } finally {
      setProgress(null);
    }
  }

  const shown = view !== null && view.total > 0 && previous !== title;
  const busy = progress !== null;
  const nameless = title === UNTITLED;
  const listed = view?.pages ?? [];
  const blocked = view ? view.total - view.updatable : 0;
  // The first line stays mounted, empty while there is nothing to say: a live region that arrives with its words is not
  // reliably read out. The toast layer is the page's one `status`, so this one has no role.
  return (
    <div {...(shown ? { role: "region", "aria-label": "Links to the previous title" } : {})}
      className={shown ? "mb-3 space-y-2 break-words rounded-md border border-kh-border p-3 text-body-sm" : undefined}>
      <p aria-live="polite">
        {!shown ? null : refused ? updatedMessage(refused.updated, refused.pages.length) : <>
          {documents(view.total)} {view.total === 1 ? "links" : "link"} to “{previous}”.
          {view.updatable > 0 && !nameless && ` Update ${view.total === 1 ? "it" : "them"} to “${title}”?`}
        </>}
      </p>
      {shown && <>
        {!refused && blocked > 0 && <p>{blockedSentence(view)}</p>}
        {view.index.stale > 0 && <p>The link index is incomplete, so other documents may link here too.</p>}
        {nameless && <p>Give this page a title to update the links.</p>}
        <details key={refused ? "refused" : "all"} open={refused ? true : undefined}>
          <summary className="kh-focus-ring cursor-pointer rounded-md font-medium">Review documents</summary>
          <ul className="mt-1 max-h-40 space-y-1 overflow-auto">
            {refused
              ? refused.pages.map((page) => <Linking key={page.documentId} page={page} own={page.documentId === documentId} workspaceId={view.workspaceId} notes={[REASONS[page.reason]]} />)
              : listed.map((page) => <Linking key={page.documentId} page={page} own={page.documentId === documentId} workspaceId={view.workspaceId} notes={notesOn(page, documentId)} />)}
          </ul>
          {!refused && view.total > listed.length && <p className="mt-1">and {view.total - listed.length} more</p>}
        </details>
        <GovernanceError error={failure} />
        <div className="flex flex-wrap items-center gap-2">
          {view.updatable > 0 && !nameless && <Button variant="secondary" disabled={busy} onClick={() => void update()}>
            {busy ? `Updating… ${progress} of ${view.updatable}` : refused ? "Try again" : `Update links in ${documents(view.updatable)}`}
          </Button>}
          <Button variant="ghost" disabled={busy} onClick={() => answer(title)}>Leave as they are</Button>
        </div>
      </>}
    </div>
  );
}

function Linking({ page, own, workspaceId, notes }: {
  page: { documentId: string; sourceId: string; title: string };
  own: boolean;
  workspaceId: string;
  notes: string[];
}) {
  return <li>
    {own ? "This document" : <Link prefetch={false} className="kh-focus-ring rounded-md underline" href={documentPath(workspaceId, page.sourceId, page.documentId)}>{page.title}</Link>}
    {notes.map((note) => ` · ${note}`).join("")}
  </li>;
}

function notesOn(page: TitleLinkPage, documentId: string): string[] {
  return [
    ...(page.documentId === documentId ? [] : [page.sourceName]),
    ...(page.count > 1 ? [`${page.count} links`] : []),
    ...(page.blocked ? [REASONS[page.blocked]] : []),
  ];
}

function blockedSentence({ total, updatable, pages }: TitleLinksView): string {
  const count = total - updatable;
  const reasons = new Set(pages.flatMap((page) => page.blocked ?? []));
  // Of more than the list holds, some may be blocked for the other reason.
  const why = reasons.size === 1 && total === pages.length
    ? reasons.has("LOCKED") ? "locked" : "synced from a folder"
    : "locked or synced from a folder";
  const they = count === 1 ? "it is" : "they are";
  return updatable > 0
    ? `${updatable} can be updated. ${count} can't: ${they} ${why}.`
    : `${count === 1 ? "It" : "They"} can't be updated: ${they} ${why}.`;
}
