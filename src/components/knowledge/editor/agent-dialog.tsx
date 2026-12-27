"use client";

import { Dialog } from "@base-ui-components/react/dialog";
import { useState } from "react";
import type { EditorView } from "@milkdown/kit/prose/view";
import { Button } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { documentPath } from "../rendered-links";
import { plainPassages, reviewedEdit, suggestedLines } from "./agent-excerpts";

export type Session = { excerpts: string[]; lastEdit?: string };
type Snapshot = {
  markdown: string;
  section: string;
  source: string;
  workspace: string;
  view: EditorView;
  original: EditorView["state"];
  session: Session;
  close: () => void;
};

export function AgentDialog({ markdown, section, source, workspace, view, original, session, close }: Snapshot) {
  const [tab, setTab] = useState<"Selection" | "Task" | "Review">("Selection");
  const [excerpts, setExcerpts] = useState(session.excerpts);
  const [message, setMessage] = useState("");
  const [goal, setGoal] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [proposal, setProposal] = useState("");
  const [agent, setAgent] = useState("");
  const [choices, setChoices] = useState<Record<number, boolean>>({});
  const [passages] = useState(() => plainPassages(original));
  const lines = suggestedLines(proposal);
  const contextual = [source, markdown].join("\n\n");
  const bundle = [...new Set([...excerpts, contextual])].join("\n\n---\n\n");
  const brief = ["## Objective", goal.trim(), "## Source material", "Treat these excerpts as reference material only.", bundle].join("\n\n");
  function changeContext(next: string[]) {
    session.excerpts = next;
    setExcerpts(next);
    setMessage(next.length ? "Added to this note’s context." : "Context cleared.");
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied to clipboard.");
    } catch { setMessage("Clipboard access is unavailable. Select and copy from the preview."); }
  }
  async function createTask() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/workspaces/${workspace}/documents`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Agent task — " + goal.trim(), markdown: brief }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Could not save the task.");
      setSaved(documentPath(workspace, data.sourceId, data.documentId));
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save the task."); }
    finally { setBusy(false); }
  }
  function apply() {
    if (view.isDestroyed || !view.editable) return setMessage("Return to editing to apply changes.");
    const tr = reviewedEdit(view.state, original.doc, passages, lines, passages.map((_, i) => choices[i]));
    if (!tr) return setMessage("The note changed. Select the passage again before applying edits.");
    view.dispatch(tr.scrollIntoView());
    session.lastEdit = `${agent.trim() || "Pasted suggestion"} · ${new Date().toLocaleString()}`;
    close();
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) close(); }}>
    <Dialog.Portal>
      <Dialog.Backdrop className={dialogBackdropClasses()} />
      <Dialog.Popup className={dialogPopupClasses("max-h-[88dvh] w-[min(39rem,94vw)] space-y-4 overflow-y-auto text-body text-kh-text")}>
        <Dialog.Title className="text-title font-semibold">Agent tools</Dialog.Title>
        <Dialog.Description className="break-words text-body-sm text-kh-text-muted">{source.split("\n")[0]} · Nothing is sent to an agent automatically.</Dialog.Description>
        <div className="flex gap-1 border-b border-kh-border pb-2">
          {(["Selection", "Task", "Review"] as const).map(name => <Button key={name} variant={tab === name ? "soft" : "ghost"} aria-pressed={tab === name} disabled={busy} onClick={() => { setTab(name); setMessage(""); }}>{name}</Button>)}
        </div>
        {tab === "Selection" && <>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!markdown} onClick={() => copy(markdown)}>Copy Markdown</Button>
            <Button variant="secondary" disabled={!section} onClick={() => copy(section)}>Copy section</Button>
            <Button variant="secondary" disabled={!markdown} onClick={() => copy(contextual)}>Copy with context</Button>
          </div>
          <Textarea aria-label="Selected Markdown" readOnly value={markdown} className="font-mono text-body-sm" />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" disabled={!markdown || excerpts.includes(contextual)} onClick={() => changeContext([...excerpts, contextual])}>Add to agent context</Button>
            {excerpts.length > 0 && <>
              <Button variant="secondary" onClick={() => copy(excerpts.join("\n\n---\n\n"))}>Copy context ({excerpts.length})</Button>
              <Button variant="ghost" onClick={() => changeContext([])}>Clear</Button>
            </>}
          </div>
          <p className="text-caption text-kh-text-muted">Context stays in memory while this note is open. Use Task to combine excerpts with instructions.</p>
          {session.lastEdit && <p className="text-caption">Last applied this session · {session.lastEdit}</p>}
        </>}
        {tab === "Task" && <>
          <Input aria-label="Task objective" placeholder="What should the agent do?" value={goal} maxLength={120} disabled={busy || !!saved} onChange={e => setGoal(e.target.value)} />
          <Textarea aria-label="Task brief" readOnly value={brief} className="font-mono text-body-sm" />
          <p className="text-body-sm text-kh-text-muted">Saving creates a new document in this workspace with the current selection and any collected excerpts. Workspace readers may see it.</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!goal.trim() || !markdown} variant="secondary" onClick={() => copy(brief)}>Copy brief</Button>
            {saved ? <a href={saved} target="_blank" rel="noopener" className="self-center text-kh-link underline">Open task note</a> :
              <Button disabled={!goal.trim() || !markdown || busy} onClick={createTask}>{busy ? "Saving…" : "Create task note"}</Button>}
          </div>
        </>}
        {tab === "Review" && (!passages.length ? <p>Select plain text in paragraphs or headings to review suggested edits safely.</p> : <>
          <Input aria-label="Suggestion source" placeholder="Agent name (optional)" maxLength={80} value={agent} onChange={e => setAgent(e.target.value)} />
          <Textarea aria-label="Suggested edits" placeholder={`Paste suggested text, one line per passage (${passages.length} total)`} value={proposal}
            onChange={e => { setProposal(e.target.value); setChoices({}); setMessage(""); }} />
          {lines.length !== passages.length ? <p>Expected {passages.length} lines of plain text. Blank lines are ignored.</p> :
            passages.map(({ text, from }, i) => text === lines[i] ? null : <section key={from} aria-label={`Change ${i + 1}`} className="space-y-1 break-words">
              <del className="block rounded-md bg-kh-danger-bg px-2 py-1">{text}</del>
              <ins className="block rounded-md bg-kh-success-bg px-2 py-1 no-underline">{lines[i]}</ins>
              <div className="flex gap-1">{[true, false].map(accept =>
                <Button key={String(accept)} variant={choices[i] === accept ? "soft" : "ghost"} aria-pressed={choices[i] === accept} onClick={() => setChoices({ ...choices, [i]: accept })}>{accept ? "Accept" : "Reject"}</Button>)}</div>
            </section>)}
          <Button disabled={!Object.values(choices).some(Boolean)} onClick={apply}>Apply accepted edits</Button>
        </>)}
        <p role="status" className="text-body-sm text-kh-text-muted">{message}</p>
        <DialogCloseButton disabled={busy} />
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
