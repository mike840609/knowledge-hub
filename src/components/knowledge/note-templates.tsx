"use client";

import { useState } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { readStored, writeStored } from "@/components/shell/use-persisted-state";
import type { MarkdownEditor } from "./editor/editor-core";

type Template = { name: string; markdown: string };

function builtins(): Template[] {
  const today = new Date();
  const date = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return [
    { name: "Meeting notes", markdown: "## Agenda\n\n- \n\n## Decisions\n\n- \n\n## Action items\n\n- [ ] Follow up" },
    { name: "Technical design", markdown: "## Context\n\n## Goals\n\n## Proposed changes\n\n## Alternatives\n\n## Verification" },
    { name: "Daily note", markdown: "## " + date + "\n\n### Priorities\n\n- [ ] First task\n\n### Notes\n\n### Tomorrow" },
  ];
}

function readTemplates(key: string): Template[] {
  try {
    const items = JSON.parse(readStored("local", key) ?? "[]");
    return Array.isArray(items) ? items.filter(t => typeof t?.name === "string" && typeof t?.markdown === "string") : [];
  } catch { return []; }
}

export function NoteTemplates({ workspaceId, userId, getEditor }: {
  workspaceId: string; userId: string; getEditor: () => MarkdownEditor | null;
}) {
  const key = "kh:templates:" + userId + ":" + workspaceId;
  const [saved, setSaved] = useState(() => readTemplates(key));
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function store(next: Template[]) {
    const json = JSON.stringify(next);
    writeStored("local", key, json);
    if (readStored("local", key) !== json) {
      setError("Could not save templates in this browser.");
      return;
    }
    setError("");
    setSaved(next);
    setBody("");
    setName("");
  }
  async function apply(markdown: string) {
    setBusy(true);
    try {
      const { insertTemplate } = await import("./editor/insert-template");
      const editor = getEditor();
      if (!editor || !insertTemplate(editor, markdown)) setError("Templates can only be inserted into a blank note.");
    } catch { setError("Could not insert this template. Check its Markdown and try again."); }
    finally { setBusy(false); }
  }
  return <details className="min-w-0 self-stretch text-body-sm">
    <summary className={`kh-focus-ring ${buttonClasses({ variant: "ghost", className: "before:mr-0" })}`}>Start from a template</summary>
    {/* Under the label, past the glyph (the button's padding, then its icon and gap). */}
    <div className="mb-2 ml-3 pl-6">
      <div className="mt-1 flex flex-wrap gap-1">
        {builtins().map(t => <Button key={t.name} type="button" variant="secondary" size="sm" disabled={busy}
          onClick={() => void apply(t.markdown)}>{t.name}</Button>)}
      </div>
      {saved.map(t => <div key={t.name} className="flex items-center gap-2">
        <Button type="button" size="sm" variant="link" disabled={busy} onClick={() => void apply(t.markdown)}>{t.name}</Button>
        <Button type="button" size="sm" variant="ghost" aria-label={"Remove template: " + t.name}
          onClick={() => store(saved.filter(item => item.name !== t.name))}>Remove</Button>
      </div>)}
      <details className="my-2">
        <summary className="kh-focus-ring w-fit cursor-pointer rounded-md text-kh-text-muted hover:text-kh-text">New template</summary>
        <div className="my-2 space-y-2">
          <p className="text-caption text-kh-text-muted">Saved for this workspace in this browser.</p>
          <Input placeholder="Template name" aria-label="Template name" value={name} maxLength={64} onChange={event => setName(event.target.value)} />
          <Textarea aria-label="Template Markdown" placeholder="Template Markdown" rows={5} value={body} maxLength={20000}
            className="kh-focus-ring w-full rounded-md border border-kh-border bg-kh-bg p-2 font-mono" onChange={event => setBody(event.target.value)} />
          <Button type="button" size="sm" disabled={!name.trim() || !body.trim()} onClick={() => {
            if (saved.some(t => t.name === name.trim())) { setError("Choose a different template name."); return; }
            store([...saved, { name: name.trim(), markdown: body }]);
          }}>Save template</Button>
        </div>
      </details>
      {error && <p role="alert" className="text-kh-danger">{error}</p>}
    </div>
  </details>;
}
