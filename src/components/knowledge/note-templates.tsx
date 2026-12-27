"use client";

import { useId, useState } from "react";
import { Dialog } from "@base-ui-components/react/dialog";
import { CalendarDays, DraftingCompass, FileText, LayoutTemplate, Plus, Trash2, Users, type LucideIcon } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/button";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuRoot, MenuSeparator, MenuSub, MenuSubTrigger, MenuTrigger } from "@/components/ui/menu";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { readStored, writeStored } from "@/components/shell/use-persisted-state";
import { markdownOpensWithHeading } from "@/lib/markdown-title";
import type { MarkdownEditor } from "./editor/editor-core";

type Template = { name: string; markdown: string; title?: string };
type Builtin = Template & { icon: LucideIcon };

function builtins(): Builtin[] {
  const today = new Date();
  const date = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return [
    { name: "Meeting notes", icon: Users, markdown: "## Agenda\n\n- \n\n## Decisions\n\n- \n\n## Action items\n\n- [ ] Follow up" },
    { name: "Technical design", icon: DraftingCompass, markdown: "## Context\n\n## Goals\n\n## Proposed changes\n\n## Alternatives\n\n## Verification" },
    { name: "Daily note", title: `Daily note ${date}`, icon: CalendarDays, markdown: "## " + date + "\n\n### Priorities\n\n- [ ] First task\n\n### Notes\n\n### Tomorrow" },
  ];
}

function readTemplates(key: string): Template[] {
  try {
    const items = JSON.parse(readStored("local", key) ?? "[]");
    return Array.isArray(items) ? items.filter(t => typeof t?.name === "string" && typeof t?.markdown === "string") : [];
  } catch { return []; }
}

/** A menu, so choosing a template moves nothing on the page; making one is a dialog of its own. */
export function NoteTemplates({ workspaceId, userId, getEditor, onApplied }: {
  workspaceId: string; userId: string; getEditor: () => MarkdownEditor | null;
  /** The name an inserted template gives a page without one; not called when its text opens with an H1. */
  onApplied: (title: string) => void;
}) {
  const key = "kh:templates:" + userId + ":" + workspaceId;
  const toast = useToast();
  const [saved, setSaved] = useState(() => readTemplates(key));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  function store(next: Template[]): boolean {
    const json = JSON.stringify(next);
    writeStored("local", key, json);
    if (readStored("local", key) !== json) return false;
    setSaved(next);
    return true;
  }
  function remove(template: Template) {
    if (!store(readTemplates(key).filter(item => item.name !== template.name))) {
      setError("Could not change the templates in this browser.");
      return;
    }
    setError("");
    toast({ message: `Removed template “${template.name}”.`, undo: { run: async () => {
      // Read again: the list may have changed, here or in another tab, since the removal.
      const now = readTemplates(key);
      if (!now.some(item => item.name === template.name) && !store([...now, template])) throw new Error("Not stored.");
    } } });
  }
  async function apply({ name, markdown, title = name }: Template) {
    setError("");
    try {
      const { insertTemplate } = await import("./editor/insert-template");
      const editor = getEditor();
      if (!editor || !insertTemplate(editor, markdown)) setError("Templates can only be inserted into an empty document.");
      else if (!markdownOpensWithHeading(markdown)) onApplied(title);
    } catch { setError("Could not insert this template. Check its Markdown and try again."); }
  }
  const row = (template: Template, Icon: LucideIcon) => (
    <MenuItem key={template.name} onClick={() => void apply(template)}>
      <Icon className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
      <span className="min-w-0 truncate">{template.name}</span>
    </MenuItem>
  );

  return <div>
    <MenuRoot>
      <MenuTrigger className={buttonClasses({ variant: "ghost" })}>
        <LayoutTemplate size={14} aria-hidden="true" />Start from a template
      </MenuTrigger>
      <MenuContent className="max-h-[var(--available-height)] w-56 overflow-y-auto">
        {builtins().map(template => row(template, template.icon))}
        {saved.length > 0 && <>
          <MenuSeparator />
          <MenuGroup>
            <MenuGroupLabel>Your templates</MenuGroupLabel>
            {saved.map(template => row(template, FileText))}
          </MenuGroup>
        </>}
        <MenuSeparator />
        <MenuItem onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />New template…
        </MenuItem>
        {saved.length > 0 && <MenuSub>
          <MenuSubTrigger>
            <span className="flex items-center gap-2"><Trash2 className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />Remove template</span>
          </MenuSubTrigger>
          {/* On a phone it opens in what is left beside the menu, not past the screen's edge. */}
          <MenuContent className="max-h-[var(--available-height)] w-56 !min-w-0 max-w-[var(--available-width)] overflow-y-auto">
            {saved.map(template => <MenuItem key={template.name} onClick={() => remove(template)}>
              <span className="min-w-0 truncate">{template.name}</span>
            </MenuItem>)}
          </MenuContent>
        </MenuSub>}
      </MenuContent>
    </MenuRoot>
    {error && <p role="alert" className="mb-2 ml-3 pl-6 text-body text-kh-danger">{error}</p>}
    <NewTemplateDialog open={creating} onClose={() => setCreating(false)} onSave={template => {
      const now = readTemplates(key);
      if ([...builtins(), ...now].some(item => item.name === template.name)) return "A template with this name already exists.";
      if (!store([...now, template])) return "Could not save templates in this browser.";
      toast({ message: `Saved template “${template.name}”.` });
      return null;
    }} />
  </div>;
}

/** `onSave` answers with what is wrong, or null once the template is kept. */
function NewTemplateDialog({ open, onClose, onSave }: {
  open: boolean; onClose: () => void; onSave: (template: Template) => string | null;
}) {
  const errorId = useId();
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Backdrop className={dialogBackdropClasses()} />
      <Dialog.Popup className={dialogPopupClasses("w-[min(32rem,92vw)] max-h-[85vh] overflow-y-auto")}>
        <Dialog.Title className="text-title font-semibold">New template</Dialog.Title>
        <Dialog.Description className="mt-1 text-body text-kh-text-muted">Saved for this workspace in this browser.</Dialog.Description>
        <form className="mt-4" onSubmit={event => {
          event.preventDefault();
          const found = onSave({ name: name.trim(), markdown: body });
          setProblem(found);
          if (found) return;
          setName("");
          setBody("");
          onClose();
        }}>
          <Label>
            Name
            <Input className="mt-1" value={name} maxLength={64} autoComplete="off" aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? errorId : undefined} onChange={event => { setName(event.target.value); setProblem(null); }} />
          </Label>
          {problem && <p id={errorId} role="alert" className="mt-2 text-body text-kh-danger">{problem}</p>}
          <Label className="mt-4">
            Markdown
            <Textarea className="mt-1 font-mono" rows={8} value={body} maxLength={20000} spellCheck={false}
              onChange={event => setBody(event.target.value)} />
          </Label>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!name.trim() || !body.trim()}>Save template</Button>
          </div>
        </form>
        <DialogCloseButton />
      </Dialog.Popup>
    </Dialog.Portal>
  </Dialog.Root>;
}
