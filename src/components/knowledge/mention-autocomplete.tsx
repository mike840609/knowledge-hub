"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Select } from "@/components/ui/select";
import { readStored, removeStored, writeStored } from "@/components/shell/use-persisted-state";
import { mentionStarts } from "@/modules/knowledge/domain/mention-text";
import { reviewRequest } from "./review-thread-list";

/**
 * Whose `@` list a composer offers: a link reader's (`token`) or the owner's (`documentId`).
 * Absent, the composer offers none — an anonymous reader cannot write, and an edit never adds a mention.
 */
/** A link reader's scope is its token (and, on a folder link's page, the document read); the owner's is the document alone. */
export type MentionScope = { token: string; documentId?: string } | { documentId: string };
export type MentionPick = { id: string; name: string };
/**
 * Not on the NAMED link the mention goes through: naming them proposes them to its owner (`needsApproval`), or, when the
 * owner writes, adds them to it (`addsRecipient`).
 */
type Candidate = { id: string; name: string; nameEn: string | null; empId: string; needsApproval?: boolean; addsRecipient?: boolean };
type TargetKind = "DOCUMENT" | "FOLDER" | "SOURCE";
/** A NAMED link handed over by its owner adds the people it does not name yet. */
type MentionLink = { id: string; label: string | null; audience?: "LINK" | "NAMED"; targetKind?: TargetKind };

export const DEBOUNCE_MS = 150;
export const NO_LINK_HINT = "Create a share link first to mention someone";
const ADDS_PEOPLE = "Adds people not yet on it";
const NO_MATCH_HINT = "No one found.";

/** The `@word` being typed just before the caret, when its `@` may start a mention (`mentionStarts`). */
export function mentionTrigger(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const at = before.lastIndexOf("@");
  if (at === -1) return null;
  if (!mentionStarts(before)(at)) return null;
  const query = before.slice(at + 1);
  if ([...query].length > 32 || /\s/.test(query)) return null;
  return { start: at, query };
}

/** How many times `@name` stands in the text as a whole name: followed by whitespace, punctuation or the end. */
function occurrences(body: string, name: string): number {
  const written = `@${name}`;
  let count = 0;
  const starts = mentionStarts(body);
  for (let at = body.indexOf(written); at !== -1; at = body.indexOf(written, at + 1)) {
    if (!starts(at)) continue;
    const next = body[at + written.length];
    if (next === undefined || /[\s\p{P}]/u.test(next)) count++;
  }
  return count;
}

/**
 * The picks (oldest first) the text still holds: each needs its own `@name`. When several picks
 * share a name, only as many as the text has occurrences are kept, the most recent first.
 */
export function livePicks(body: string, picks: readonly MentionPick[]): MentionPick[] {
  const left = new Map<string, number>();
  const kept: MentionPick[] = [];
  for (const pick of [...picks].reverse()) {
    const remaining = left.get(pick.name) ?? occurrences(body, pick.name);
    left.set(pick.name, remaining - 1);
    if (remaining > 0) kept.unshift(pick);
  }
  return kept;
}

/** Who the text mentions: the ids of its live picks, once each. */
export function mentionedIds(body: string, picks: readonly MentionPick[]): string[] {
  return [...new Set(livePicks(body, picks).map(pick => pick.id))];
}

/**
 * The `@` list for a composer's field. `field` goes on the textarea (a native textbox that points at the list: `aria-autocomplete`, `aria-controls`, `aria-activedescendant`) and `track` in its `onChange`,
 * `list` under it, `linkChoice` before the form's buttons. `collect` says who the text mentions,
 * and for the owner through which live link; `reset` forgets the picks once the comment is sent.
 */
/** The picks kept beside an unsent draft, still valid for the text restored with it. */
function restoredPicks(key: string | undefined, body: string): MentionPick[] {
  if (!key) return [];
  try {
    const parsed: unknown = JSON.parse(readStored("session", key) ?? "[]");
    const valid = Array.isArray(parsed) ? parsed.filter((pick): pick is MentionPick => typeof pick?.id === "string" && typeof pick?.name === "string") : [];
    return livePicks(body, valid);
  } catch { return []; }
}

/** `draftKey`: the picks live beside that unsent draft, so a restored `@name` is still a mention. */
export function useMentionAutocomplete(scope: MentionScope | undefined, body: string, setBody: (value: string) => void, draftKey?: string) {
  const picksKey = draftKey && `${draftKey}:mentions`;
  const listId = useId();
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  const [found, setFound] = useState<{ query: string; candidates: Candidate[]; targetKind?: TargetKind }>();
  const [failure, setFailure] = useState<string>();
  const [active, setActive] = useState(0);
  const [picks, setPicks] = useState<MentionPick[]>(() => restoredPicks(picksKey, body));
  useEffect(() => {
    if (!picksKey) return;
    if (picks.length) writeStored("session", picksKey, JSON.stringify(picks)); else removeStored("session", picksKey);
  }, [picks, picksKey]);
  const [links, setLinks] = useState<MentionLink[]>();
  const [linkId, setLinkId] = useState<string>();
  const token = scope && "token" in scope ? scope.token : undefined;
  const owner = scope && !token && "documentId" in scope ? scope.documentId : undefined;
  const linkDocument = scope && token && "documentId" in scope ? scope.documentId : undefined;

  const trigger = scope ? mentionTrigger(body, Math.min(caret, body.length)) : null;
  const open = !!trigger && trigger.start !== dismissed;
  const query = open ? trigger.query : "";
  const noLink = !!owner && links?.length === 0;
  const searchable = open && query.length > 0 && (!owner || (links?.length ?? 0) > 0);

  const triggerStart = trigger?.start;
  // The owner mentions through a live link of the document. Its links are read on each new `@` (one may have been created,
  // revoked or expired), and once for a restored draft that already names someone without opening the list in this mount.
  const needsLinksForRestoredMentions = !!owner && !open && links === undefined && mentionedIds(body, picks).length > 0;
  useEffect(() => {
    if (!owner || (!open && !needsLinksForRestoredMentions)) return;
    let current = true;
    reviewRequest<{ links: MentionLink[] }>(`/api/review-mentions/links?documentId=${encodeURIComponent(owner)}`)
      .then(result => { if (current) { setLinks(result.links); setFailure(undefined); } })
      .catch(error => { if (current) setFailure(error instanceof Error ? error.message : "Could not load share links."); });
    return () => { current = false; };
  }, [open, owner, triggerStart, needsLinksForRestoredMentions]);

  useEffect(() => {
    if (!searchable) return;
    let current = true;
    const timer = window.setTimeout(() => {
      const door = owner ? `documentId=${encodeURIComponent(owner)}` : `token=${encodeURIComponent(token!)}${linkDocument ? `&documentId=${encodeURIComponent(linkDocument)}` : ""}`;
      reviewRequest<{ candidates: Candidate[]; targetKind?: TargetKind }>(`/api/review-mentions/candidates?query=${encodeURIComponent(query)}&${door}`)
        .then(result => { if (current) { setFound({ query, candidates: result.candidates, targetKind: result.targetKind }); setActive(0); setFailure(undefined); } })
        .catch(error => { if (current) setFailure(error instanceof Error ? error.message : "Could not find people."); });
    }, DEBOUNCE_MS);
    return () => { current = false; window.clearTimeout(timer); };
  }, [searchable, query, owner, token, linkDocument]);

  // A pick whose name has left the text is forgotten: typing the name again does not bring it back.
  useEffect(() => {
    setPicks(previous => { const kept = livePicks(body, previous); return kept.length === previous.length ? previous : kept; });
  }, [body]);

  // A new `@` opens again what Esc closed.
  useEffect(() => { if (triggerStart === undefined) setDismissed(undefined); }, [triggerStart]);

  const candidates = searchable && found?.query === query ? found.candidates : [];
  const answeredEmpty = searchable && found?.query === query && found.candidates.length === 0;
  const hint = !open ? undefined : noLink ? NO_LINK_HINT : failure ?? (answeredEmpty ? NO_MATCH_HINT : undefined);
  const listed = candidates.length > 0;
  const addsNote = `Adds them to this link${found?.targetKind === "FOLDER" ? " (whole folder)" : found?.targetKind === "SOURCE" ? " (whole source)" : ""}`;

  // Keep the list mounted from its first appearance at this `@` until the trigger goes away: a
  // debounced query empties it between keystrokes, and remounting would replay the entrance on
  // every result. It still hides while empty, so nobody is picked from a list that is not
  // answering the text as it is now.
  const [shownFor, setShownFor] = useState<number>();
  useEffect(() => {
    if (!open) { setShownFor(undefined); return; }
    if ((listed || hint) && shownFor !== triggerStart) setShownFor(triggerStart);
  }, [open, listed, hint, shownFor, triggerStart]);
  const showList = open && (listed || hint || shownFor === triggerStart);
  const optionId = (index: number) => `${listId}-option-${index}`;

  function track() { if (ref.current) setCaret(ref.current.selectionStart ?? 0); }

  function pick(candidate: Candidate) {
    if (!trigger) return;
    const inserted = `@${candidate.name} `;
    const end = trigger.start + 1 + trigger.query.length;
    const next = body.slice(0, trigger.start) + inserted + body.slice(end);
    const at = trigger.start + inserted.length;
    setBody(next);
    // The newest pick last: it wins an `@name` it shares with an older one.
    setPicks(previous => [...previous.filter(item => item.id !== candidate.id), { id: candidate.id, name: candidate.name }]);
    setCaret(at);
    setFound(undefined);
    // Now, not on a later frame: a key or arrow pressed before that frame would be undone. React's
    // render then finds the value already written and leaves the caret alone.
    if (ref.current) { ref.current.value = next; ref.current.setSelectionRange(at, at); }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Only what is shown takes a key: with nothing drawn, Esc is the form's as before.
    if (!(listed || hint) || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      // The list's, not the form's: closing it leaves the comment being written.
      event.preventDefault(); event.stopPropagation();
      setDismissed(trigger!.start);
      return;
    }
    if (!listed || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(index => (index + step + candidates.length) % candidates.length);
    } else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault(); event.stopPropagation();
      pick(candidates[Math.min(active, candidates.length - 1)]);
    }
  }

  const field = {
    ref, onKeyDown, onSelect: track, onKeyUp: track, onClick: track,
    ...(scope && {
      "aria-autocomplete": "list" as const,
      "aria-controls": listed ? listId : undefined,
      "aria-activedescendant": listed ? optionId(Math.min(active, candidates.length - 1)) : undefined,
    }),
  };

  const list: ReactNode = showList && <div hidden={!listed && !hint} className="kh-pop-in absolute inset-x-0 top-full z-30 mt-1 rounded-md border border-kh-border bg-kh-bg p-1 shadow-popover">
    {listed
      ? <ul id={listId} role="listbox" aria-label="People to mention">{candidates.map((candidate, index) => <li key={candidate.id} id={optionId(index)} role="option" aria-selected={index === active}
          className={`cursor-default rounded-md px-2 py-1 ${index === active ? "bg-kh-bg-selected text-kh-selected-text" : ""}`}
          onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => pick(candidate)}>
          <span className="block truncate text-body-sm">{candidate.name}</span>
          <span className="block truncate text-caption text-kh-text-muted">{candidate.nameEn ? `${candidate.nameEn} · ${candidate.empId}` : candidate.empId}</span>
          {candidate.needsApproval && <span className="block text-caption text-kh-text-muted">Needs owner approval</span>}
          {candidate.addsRecipient && <span className="block text-caption text-kh-text-muted">{addsNote}</span>}
        </li>)}</ul>
      : <p className="px-2 py-1 text-body-sm text-kh-text-muted">{hint}</p>}
  </div>;

  const mentions = mentionedIds(body, picks);
  const chosenLink = links?.find(link => link.id === linkId) ?? links?.[0];
  // Whether the people mentioned are already on the link is not known here; the label says what it does to those who are not.
  const linkName = (link: MentionLink, index: number) => `${link.label || `Link ${index + 1}`}${link.audience === "NAMED" ? ` · ${ADDS_PEOPLE}${link.targetKind === "FOLDER" ? " (whole folder)" : link.targetKind === "SOURCE" ? " (whole source)" : ""}` : ""}`;
  // A choice when there are several; a lone NAMED link is no choice, but the owner still sees that it adds people.
  const linkChoice: ReactNode = owner && mentions.length > 0 && links && (links.length > 1 ? <label className="flex items-center justify-end gap-2 text-caption text-kh-text-muted">
    Share via
    <Select size="sm" value={chosenLink?.id} onChange={event => setLinkId(event.target.value)}>{links.map((link, index) => <option key={link.id} value={link.id}>{linkName(link, index)}</option>)}</Select>
  </label> : links[0]?.audience === "NAMED" && <p className="text-right text-caption text-kh-text-muted">Share via {linkName(links[0], 0)}</p>);

  function collect(text: string): { mentions: string[]; mentionLinkId?: string } {
    const ids = mentionedIds(text, picks);
    return { mentions: ids, mentionLinkId: owner && ids.length > 0 ? chosenLink?.id : undefined };
  }

  function reset() { setPicks([]); setFound(undefined); setDismissed(undefined); }

  return { field, track, list, linkChoice, collect, reset };
}
