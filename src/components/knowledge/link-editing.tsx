"use client";

import { createContext, useContext, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { governanceRequest } from "@/components/workspaces/governance-error";
import type { DocumentLinkView, LinkTargetsView } from "@/modules/knowledge/application/knowledge-link-service";
import { applyLinkEdits, repairPreview, scanLinkEdits, uniqueLinkTitles, type LinkEdit } from "@/modules/knowledge/domain/link-edits";
import { isDocumentWikiTarget } from "@/modules/knowledge/domain/link-resolution";

type Editing = { markdown: string; replace: (expected: string, next: string) => boolean };
export const LinkEditingContext = createContext<Editing | null>(null);

export function LinkEditing({ view }: { view: DocumentLinkView }) {
  const editing = useContext(LinkEditingContext);
  return editing && <WorkspaceTitles key={view.documentId} view={view} editing={editing} />;
}

function WorkspaceTitles({ editing, view }: { editing: Editing; view: DocumentLinkView }) {
  const [data, setData] = useState<LinkTargetsView | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    void governanceRequest<LinkTargetsView>(`/api/workspaces/${view.workspaceId}/link-targets`)
      .then(result => { if (live) setData(result); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [view.workspaceId, attempt]);
  const titles = useMemo(() => data ? uniqueLinkTitles(data.targets, view.documentId, data.sharedTitles) : [], [data, view.documentId]);
  if (!data) return <p className="text-caption text-kh-text-muted">{data === null
    ? <>Couldn’t check mentions. <Button variant="link" onClick={() => retry(n => n + 1)}>Retry</Button></>
    : "Checking for unlinked mentions…"}</p>;
  return <>
    {data.truncated && <p className="text-caption text-kh-text-muted">Checking the {data.targets.length} most recently edited documents.</p>}
    <LinkTools view={view} editing={editing} titles={titles} />
  </>;
}

function LinkTools({ view, editing, titles }: { view: DocumentLinkView; editing: Editing; titles: string[] }) {
  const markdown = useDeferredValue(editing.markdown);
  const { mentions, broken } = useMemo(() => scanLinkEdits(markdown, titles, new Set(view.unresolved.map(link => link.lookupKey))), [markdown, titles, view.unresolved]);
  const [limit, setLimit] = useState(5);
  const [choices, setChoices] = useState(new Map<string, string>());
  const [preview, setPreview] = useState<{ markdown: string; edits: LinkEdit[] } | null>(null);
  const [message, setMessage] = useState("");
  function apply(edits: LinkEdit[]) {
    const next = applyLinkEdits(markdown, edits);
    if (!next) return setMessage("These links can’t be written safely. Check the Markdown source.");
    if (!editing.replace(markdown, next)) return setMessage("The note changed. Review the links again.");
    setPreview(null);
    setChoices(new Map());
    setMessage(edits.length === 1 ? "Updated 1 link." : `Updated ${edits.length} links.`);
  }
  const shown = preview?.markdown === markdown ? preview.edits : null;
  const replacements = useMemo(() => repairPreview(broken, choices), [broken, choices]);
  const pending = markdown !== editing.markdown;
  return <>
    <section aria-label="Unlinked mentions" data-links-section="mentions">
      <h3 className="flex justify-between text-caption font-medium text-kh-text-muted">Unlinked mentions <span>{mentions.length}</span></h3>
      {!mentions.length && <p className="mt-1 px-2 text-body-sm text-kh-text-muted">No unlinked titles in this note.</p>}
      <ul className="mt-1 space-y-1">
        {mentions.slice(0, limit).map(edit => <li key={edit.start} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-body-sm text-kh-text hover:bg-kh-bg-hover">
          <span className="min-w-0 break-words">
            <strong className="font-medium">{edit.before}</strong>
            <span className="block text-caption text-kh-text-muted">
              {markdown.slice(Math.max(0, edit.start - 26), edit.start).split("\n").at(-1)}
              <mark className="bg-kh-highlight text-kh-text">{edit.before}</mark>
              {markdown.slice(edit.start + edit.before.length, edit.start + edit.before.length + 26).split("\n")[0]}
            </span>
          </span>
          <Button size="sm" variant="secondary" disabled={pending || !!shown} aria-label={`Link ${edit.before}`} title={edit.after} onClick={() => apply([edit])}>Link</Button>
        </li>)}
      </ul>
      {mentions.length > limit && <Button variant="link" onClick={() => setLimit(limit + 10)}>Show more</Button>}
    </section>
    {message && <p role="status" className="text-caption text-kh-text-secondary">{message}</p>}
    {broken.size > 0 && <section aria-label="Repair broken links" className="space-y-2 border-t border-kh-border pt-3">
      <h3 className="text-caption font-medium text-kh-text-muted">{shown ? "Repair preview" : "Repair broken links"}</h3>
      {shown ? <>
        <ol className="max-h-60 space-y-2 overflow-y-auto text-caption">
          {shown.map(edit => <li key={edit.start} className="break-all rounded-md bg-kh-bg-hover p-2">
            <del className="block text-kh-text-muted">{edit.before}</del>
            <ins className="text-kh-text no-underline">{edit.after}</ins>
          </li>)}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => apply(shown)}>Apply {shown.length} {shown.length === 1 ? "repair" : "repairs"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>Cancel</Button>
        </div>
      </> : <>
        {view.unresolved.map(({ lookupKey, target, display }) => {
          // A link bound to a page that is gone is named by the title it showed, not by the page's id.
          const name = isDocumentWikiTarget(target) ? display ?? "Unavailable page" : target;
          return broken.has(lookupKey) && <label key={lookupKey} className="block text-body-sm text-kh-text">
            <span className="block truncate">{name} ({broken.get(lookupKey)?.length})</span>
            <Select aria-label={`Replace ${name} with`} className="mt-1 w-full"
              value={choices.get(lookupKey) ?? ""} onChange={event => setChoices(new Map(choices).set(lookupKey, event.target.value))}>
              <option value="">Keep unchanged</option>
              {titles.map(title => <option key={title} value={title}>{title}</option>)}
            </Select>
          </label>;
        })}
        <Button size="sm" variant="secondary" disabled={pending || !replacements.length}
          onClick={() => { setMessage(""); setPreview({ markdown, edits: replacements }); }}>Preview repairs</Button>
      </>}
    </section>}
  </>;
}
