"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { DocumentContent } from "@/lib/document-autosave";
import { revisionDiff, revisionDiffContext } from "@/lib/revision-diff";
import { Button } from "@/components/ui/button";

/** Whether a text ends in a line break shows on no page, and as a line of its own it reads as a change. */
const ended = (markdown: string) => markdown.replace(/\r?\n$/, "");
const lines = (count: number) => `${count} ${count === 1 ? "line" : "lines"}`;

export function RevisionChanges({ historical, current, beforeLabel, afterLabel, caption, children }: {
  historical: DocumentContent;
  current: DocumentContent;
  beforeLabel: string;
  afterLabel: string;
  caption?: string;
  children?: ReactNode;
}) {
  const [visible, setVisible] = useState(100);
  const diff = useMemo(() => revisionDiff(ended(historical.markdown), ended(current.markdown)), [historical.markdown, current.markdown]);
  const changes = useMemo(() => revisionDiffContext(diff), [diff]);
  const added = diff.filter(line => line.kind === "added").length;
  const removed = diff.filter(line => line.kind === "removed").length;
  return (
    <div className="mt-3 space-y-3">
      <p className="text-caption text-kh-text-muted">{`${lines(added)} added · ${lines(removed)} removed`}</p>
      {children}
      {historical.title !== current.title ? <p className="text-body">Title: {historical.title} → {current.title}</p> : null}
      {changes.length ? <div className="max-h-96 overflow-auto rounded-md border border-kh-border">
        <table className="w-full text-body-sm"><caption className="sr-only">{caption ?? `Changed lines from ${beforeLabel} to ${afterLabel}`}</caption>
          <thead><tr className="text-caption text-kh-text-muted"><th className="px-2 py-1">Old</th><th className="px-2 py-1">New</th><th className="px-2 py-1 text-left">Content</th></tr></thead>
          <tbody>{changes.slice(0, visible).map((line, index) => line ? <tr key={index} className={line.kind === "added" ? "bg-kh-success-bg" : line.kind === "removed" ? "bg-kh-danger-bg" : ""}>
            <td className="select-none px-2 text-caption text-kh-text-muted">{line.before}</td><td className="select-none px-2 text-caption text-kh-text-muted">{line.after}</td>
            <td className="whitespace-pre-wrap break-words px-2 font-mono"><span aria-label={line.kind === "added" ? "Added" : line.kind === "removed" ? "Removed" : "Unchanged"}>{line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}</span>{line.text || " "}</td>
          </tr> : <tr key={index}><td colSpan={3} className="px-2 py-1 text-caption text-kh-text-muted">Unchanged lines omitted</td></tr>)}</tbody>
        </table>
      </div> : <p className="text-body text-kh-text-muted">No content changes.</p>}
      {visible < changes.length ? <Button type="button" variant="secondary" onClick={() => setVisible(count => count + 100)}>Show more changed lines</Button> : null}
      <details><summary className="cursor-pointer rounded-md text-body kh-focus-ring">View full Markdown</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">{[historical, current].map((r, i) => <section key={i} className="min-w-0"><h3 className="text-body font-medium">{i === 0 ? beforeLabel : afterLabel} · {r.title}</h3><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words bg-kh-bg-subtle p-3 text-body-sm">{r.markdown}</pre></section>)}</div>
      </details>
    </div>
  );
}
