// @vitest-environment jsdom
import { act, createElement, Fragment, useEffect, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import type { NewNoteDraft } from "@/components/knowledge/typing-ahead";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const stage = vi.hoisted(() => ({ draft: null as unknown, ready: () => {}, fail: () => {}, closeMenu: () => {}, applied: (() => {}) as (name: string) => void }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, replace: () => {}, push: () => {} }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { actions: { canWrite: true }, workspace: { lifecycleState: "ACTIVE" } } }),
}));
vi.mock("@/components/knowledge/document-inspector", () => ({
  DocumentDetailClient: ({ titleControl, children }: { titleControl: ReactNode; children: ReactNode }) => createElement(Fragment, null, titleControl, children),
}));
vi.mock("@/components/knowledge/note-templates", () => ({ NoteTemplates: ({ onApplied }: { onApplied: (name: string) => void }) => { stage.applied = onApplied; return null; } }));
vi.mock("@/components/knowledge/archive-empty-note", () => ({ ArchiveEmptyNote: ({ ready, revisionId }: { ready: boolean; revisionId: string }) => createElement("i", { "data-archive": revisionId, "data-ready": String(ready) }) }));
vi.mock("@/components/knowledge/document-position", () => ({ DocumentPosition: () => null, readPosition: () => 0 }));
vi.mock("@/components/knowledge/new-note-starter", () => ({
  hasNewNoteDraft: () => stage.draft !== null,
  takeNewNote: () => { const { draft } = stage; stage.draft = null; return draft; },
}));
// An editor that says it is ready, or that it failed, when the test does: with the commit that closes the menu.
vi.mock("@/components/knowledge/editor/rendered-editor", () => ({
  RenderedEditor: ({ onReady, onFail }: { onReady: (editor: MarkdownEditor, openedWith: string) => void; onFail: () => void }) => {
    const [body, setBody] = useState<HTMLElement | null>(null);
    useEffect(() => {
      if (!body) return;
      stage.ready = () => onReady({ focusEnd: () => body.focus(), focusStart: () => body.focus(), replaceMarkdown: () => {}, headingKey: () => "", snapshot: () => null } as unknown as MarkdownEditor, "");
      stage.fail = onFail;
    });
    return createElement("div", { ref: setBody, tabIndex: 0, "aria-label": "Content" });
  },
}));

import { EditableDocument } from "@/components/knowledge/editable-document";
import { SourceTreeCache } from "@/components/knowledge/source-tree-cache";
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from "@/components/ui/menu";

let host: HTMLDivElement;
let root: Root;
// A document saved in this tab is not opened again at the revision it replaced, so each test has its own.
let visit = 0;
beforeEach(() => {
  visit += 1;
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("CSS", { supports: () => true, escape: (value: string) => value });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function Page() {
  const [menu, setMenu] = useState(true);
  useEffect(() => { stage.closeMenu = () => setMenu(false); }, []);
  const detail = {
    title: "Untitled", updatedAt: "2026-12-26T00:00:00.000Z", outline: [], breadcrumb: [{ label: "Untitled" }],
    inspectorData: { workspaceId: "ws-1", documentId: `doc-${visit}`, sourceId: "src-1", revisions: [], selectedRevisionNo: 1, headingAliases: [] },
  };
  return createElement(Fragment, null,
    createElement(MenuRoot, { open: menu, modal: false },
      createElement(MenuTrigger, { "aria-label": "Actions" } as never),
      menu ? createElement(MenuContent, null, createElement(MenuItem, null, "Create document here")) : null),
    createElement(EditableDocument, { detail, markdown: "", metadata: {}, revisionId: `r-${visit}`, userId: "user-1", personal: false, standIn: null, backlinks: null } as never));
}

/** The note arrives with `draft` in the very commit that takes the menu away. */
async function arrive(draft: NewNoteDraft, outcome: "ready" | "fail" = "ready") {
  stage.draft = draft;
  await act(async () => { root.render(createElement(Page)); });
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(document.querySelector('[aria-label="Content"]')).not.toBeNull();
    expect(document.querySelector('[role="menu"]')!.contains(document.activeElement)).toBe(true);
  });
  await act(async () => { stage[outcome](); stage.closeMenu(); });
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(stage.draft).toBeNull();
  return document.activeElement as HTMLTextAreaElement;
}

it("an untitled note opens on an empty title, with its name as the placeholder", async () => {
  const field = await arrive({ text: "", body: "", entered: false });
  expect(field.getAttribute("aria-label")).toBe("Title");
  expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["", 0, 0]);
  expect(field.placeholder).toBe("Untitled");
});

it("a file imported in one render moves the caret from the title to the content", async () => {
  const title = await arrive({ text: "", body: "", entered: false });
  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".md,.markdown"]')!;
  const bytes = new TextEncoder().encode("Notes");
  const file = { name: "plan.md", size: bytes.byteLength, arrayBuffer: async () => bytes.buffer };
  Object.defineProperty(input, "files", { value: [file] });
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({
    title: "Plan", markdown: "Notes", metadata: {}, revisionId: "imported", revisionNo: 2,
  }));
  // A fast response can be batched with the start of the import, skipping the busy render.
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(title.value).toBe("Plan");
  expect(document.activeElement).toBe(host.querySelector('[aria-label="Content"]'));
});

it("a file whose import ends after the note was left names it in the sidebar all the same", async () => {
  const tree = [{ type: "document", id: "node", documentId: `doc-${visit}`, label: "Untitled" }];
  const sidebar = new SourceTreeCache("ws-1", [{ source: { id: "src-1" }, tree } as never]);
  sidebar.subscribe(() => {});
  await arrive({ text: "", body: "", entered: false });
  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".md,.markdown"]')!;
  const bytes = new TextEncoder().encode("Notes");
  Object.defineProperty(input, "files", { value: [{ name: "plan.md", size: bytes.byteLength, arrayBuffer: async () => bytes.buffer }] });
  let land!: (response: Response) => void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  await act(async () => root.render(null));
  await act(async () => {
    land(Response.json({ title: "Plan", markdown: "Notes", metadata: {}, revisionId: "imported", revisionNo: 2 }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(sidebar.snapshot()["src-1"]).toMatchObject({ tree: [{ label: "Plan" }] });
});

it("a title of blanks is no title to keep over the file's", async () => {
  await arrive({ text: " ", body: "", entered: false });
  const input = host.querySelector<HTMLInputElement>('input[type="file"][accept=".md,.markdown"]')!;
  const bytes = new TextEncoder().encode("Notes");
  Object.defineProperty(input, "files", { value: [{ name: "plan.md", size: bytes.byteLength, arrayBuffer: async () => bytes.buffer }] });
  vi.mocked(fetch).mockImplementation(async () => Response.json({ title: "Plan", markdown: "Notes", metadata: {}, revisionId: "imported", revisionNo: 2 }));
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  const imported = vi.mocked(fetch).mock.calls.map(([, init]) => init?.method === "PATCH" ? JSON.parse(String(init.body)) as Record<string, unknown> : {}).find(body => body.filename);
  expect(imported).toBeDefined();
  expect(imported).not.toHaveProperty("title");
});

it("a title typed early is kept, with the caret after it", async () => {
  const field = await arrive({ text: "Plan", body: "", entered: false });
  expect(field.getAttribute("aria-label")).toBe("Title");
  expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Plan", 4, 4]);
});

it("the body keeps the caret when the writer had moved on to it", async () => {
  expect((await arrive({ text: "Plan", body: "", entered: true })).getAttribute("aria-label")).toBe("Content");
});

it("so does the Markdown field that stands in for an editor that failed", async () => {
  const field = await arrive({ text: "Plan", body: "First words", entered: true }, "fail");
  expect(field.getAttribute("aria-label")).toBe("Markdown");
  expect([field.value, field.selectionStart]).toEqual(["First words", 11]);
});

it("a title that is cleared says what the page will be called, instead of leaving a blank", async () => {
  const field = await arrive({ text: "", body: "", entered: false });
  expect(field.name).toBe("title");
  expect(field.placeholder).toBe("Untitled");
});

it("a template names a page nobody named, and only such a page", async () => {
  const title = await arrive({ text: "", body: "", entered: false });
  await act(async () => stage.applied("Meeting notes"));
  expect(title.value).toBe("Meeting notes");
  await act(async () => stage.applied("Technical design"));
  expect(title.value).toBe("Meeting notes");
});

it("offers to archive a page without text, also a named one, but not while it is being saved", async () => {
  await arrive({ text: "Leave policy", body: "", entered: true });
  expect(host.querySelector("[data-archive]")?.getAttribute("data-ready")).toBe("false");
});
