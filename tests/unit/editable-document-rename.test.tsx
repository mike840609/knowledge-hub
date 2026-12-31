// @vitest-environment jsdom
import { act, createElement, Fragment, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MarkdownEditor } from "@/components/knowledge/editor/editor-core";

/** What an open page does with its own rename (rename updates links design, part 1): the box, and the toast after it. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: () => {}, push: () => {} }));
const toast = vi.hoisted(() => vi.fn());
const typed = vi.hoisted(() => ({ markdown: "Body", edited: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  requestWorkspaceAccessCheck: () => {},
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { actions: { canWrite: true }, workspace: { lifecycleState: "ACTIVE" } } }),
}));
vi.mock("@/components/knowledge/document-inspector", () => ({
  DocumentDetailClient: ({ titleControl, children }: { titleControl: ReactNode; children: ReactNode }) => createElement(Fragment, null, titleControl, children),
}));
vi.mock("@/components/knowledge/owner-review-panel", () => ({ OwnerReviewPanel: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/knowledge/note-templates", () => ({ NoteTemplates: () => null }));
vi.mock("@/components/knowledge/archive-empty-note", () => ({ ArchiveEmptyNote: () => null }));
vi.mock("@/components/knowledge/document-position", () => ({ DocumentPosition: () => null, readPosition: () => 0 }));
vi.mock("@/components/knowledge/new-note-starter", () => ({ hasNewNoteDraft: () => false, takeNewNote: () => null }));
vi.mock("@/components/knowledge/editor/rendered-editor", () => ({
  RenderedEditor: ({ onReady, onUserEdit }: { onReady: (editor: MarkdownEditor, openedWith: string) => void; onUserEdit: () => void }) => {
    typed.edited = onUserEdit;
    useEffect(() => { onReady({ focusEnd: () => {}, focusStart: () => {}, replaceMarkdown: (markdown: string) => { typed.markdown = markdown; }, getMarkdown: () => typed.markdown, headingKey: () => "", snapshot: () => null } as unknown as MarkdownEditor, "Body"); }, []);
    return createElement("div", { tabIndex: 0, "aria-label": "Content" });
  },
}));

import { EditableDocument } from "@/components/knowledge/editable-document";
import { SourceTreeCache } from "@/components/knowledge/source-tree-cache";

let host: HTMLDivElement;
let root: Root;
let visit = 0;
let asked: string[];
/** The title the server has for the page. */
let stored: string;
/** Another tab saved this first: the next save here is refused, and merged with it. */
let theirs: { title: string; markdown: string } | null;
beforeEach(() => {
  visit += 1;
  asked = [];
  stored = "Plan";
  theirs = null;
  typed.markdown = "Body";
  toast.mockReset();
  router.refresh.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const at = new URL(url, "http://hub.test");
    const body = init?.body ? JSON.parse(init.body as string) : {};
    if (at.pathname.endsWith("/title-links")) {
      asked.push(`${init?.method ?? "GET"} links ${at.searchParams.get("from") ?? `${body.from} -> ${body.to}`}`);
      if (init?.method === "POST") return Response.json({ updated: [{ documentId: "other", previousRevisionId: "o1", revisionId: "o2" }], skipped: [], next: null });
      const pages = at.searchParams.get("from") === stored ? [] : [{ documentId: "other", sourceId: "s", sourceName: "Notes", title: "Other", count: 1, blocked: null }];
      return Response.json({ workspaceId: "ws-1", documentId: `doc-${visit}`, title: stored, total: pages.length, updatable: pages.length, pages, index: { documents: 2, stale: 0 } });
    }
    // The account's copy of the draft: none so far.
    if (at.pathname.endsWith("/personal")) return Response.json({ value: null, version: 0 });
    if (at.pathname.endsWith("/peek")) return Response.json({ ...theirs, revisionId: "r-theirs" });
    if (init?.method === "PATCH" && theirs && body.expectedCurrentRevisionId !== "r-theirs") return Response.json({ error: { code: "REVISION_CONFLICT", message: "Changed." } }, { status: 409 });
    if (init?.method === "PATCH") {
      stored = body.title;
      asked.push(`PATCH ${body.title}`);
      return Response.json({ revisionId: `r-${visit}-${body.title}`, revisionNo: 2, changed: true });
    }
    return Response.json({});
  }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("CSS", { supports: () => true, escape: (value: string) => value });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const field = () => host.querySelector<HTMLTextAreaElement>('textarea[name="title"]')!;
const button = (name: RegExp) => [...host.querySelectorAll("button")].find((item) => name.test(item.textContent ?? ""));
const pause = (ms = 20) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const page = (title = "Plan", revisionId = `r-${visit}`, revisionNo = 1, metadata = {}, personal = false) => act(async () => root.render(createElement(EditableDocument, {
  detail: {
    title, updatedAt: "2026-12-27T00:00:00.000Z", outline: [], breadcrumb: [{ label: "Plan" }],
    inspectorData: { workspaceId: "ws-1", documentId: `doc-${visit}`, sourceId: "src-1", revisions: [], selectedRevisionNo: revisionNo, headingAliases: [] },
  },
  markdown: "Body", metadata, revisionId, userId: "user-1", personal, standIn: null, backlinks: null,
} as never)));
async function open(metadata = {}, personal = false) {
  await page("Plan", `r-${visit}`, 1, metadata, personal);
  await vi.waitFor(async () => { await pause(); expect(field().disabled).toBe(false); expect(host.querySelector('[aria-label="Content"]')).not.toBeNull(); });
}
async function rename(title: string, save = true) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), title);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
  if (save) await act(async () => { host.querySelector('[aria-label="Content"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })); });
  await pause();
}

it("marks the page as read when it opens, and not once more with each save", async () => {
  await open({}, true);
  await rename("New plan");
  expect(asked).toContain("PATCH New plan");
  const marks = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/read"));
  expect(marks.map(([, init]) => JSON.parse(init!.body as string))).toEqual([{ revisionId: `r-${visit}`, opened: "yes" }]);
});

it("offers the update once the new title is saved, and goes on doing so after a refresh and another rename", async () => {
  await open();
  await rename("New plan");
  expect(host.textContent).not.toContain("links to");
  await pause(1_050);
  expect(host.textContent).toContain("1 document links to “Plan”. Update it to “New plan”?");
  // The refresh 30 seconds after a save brings the new title as the server's.
  await page("New plan", `r-${visit}-New plan`, 2);
  await pause(1_050);
  expect(host.textContent).toContain("1 document links to “Plan”. Update it to “New plan”?");
  await rename("Third");
  await pause(1_050);
  expect(host.textContent).toContain("1 document links to “Plan”. Update it to “Third”?");
  await act(async () => button(/^Update links/)!.click());
  await pause();
  expect(asked.at(-1)).toBe("POST links Plan -> Third");
  expect(host.textContent).not.toContain("links to");
  expect(toast).toHaveBeenCalledWith({ message: "Updated links in 1 document." });
  // Answered: leaving says nothing more.
  toast.mockReset();
  await act(async () => root.render(null));
  await pause();
  expect(toast).not.toHaveBeenCalled();
});

it("offers it in a toast when the page is left before answering, after its last save", async () => {
  await open();
  await rename("New plan", false);
  await act(async () => root.render(null));
  await pause();
  expect(asked).toEqual(["PATCH New plan", "GET links Plan"]);
  expect(toast).toHaveBeenCalledTimes(1);
  expect(toast.mock.calls[0][0]).toMatchObject({ message: "1 document still links to “Plan”.", undo: { label: "Update links" } });
});

it("says nothing on leaving when the links were left as they are, or the title came back", async () => {
  await open();
  await rename("New plan");
  await pause(1_050);
  await act(async () => button(/^Leave as they are/)!.click());
  await rename("Third");
  await rename("New plan");
  asked = [];
  await act(async () => root.render(null));
  await pause();
  expect(asked).toEqual([]);
  expect(toast).not.toHaveBeenCalled();
});

it("leaves a rename made somewhere else to whoever made it", async () => {
  await open();
  await page("Renamed elsewhere", "r-elsewhere", 5);
  expect(field().value).toBe("Renamed elsewhere");
  await pause(1_050);
  await act(async () => root.render(null));
  await pause();
  expect(asked).toEqual([]);
  expect(toast).not.toHaveBeenCalled();
});

it("leaves it to them too when their rename is merged with text written here", async () => {
  await open();
  theirs = { title: "Renamed elsewhere", markdown: "Body" };
  await act(async () => { typed.markdown = "Body\n\nMore."; typed.edited(); });
  await act(async () => { host.querySelector('[aria-label="Content"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })); });
  await vi.waitFor(async () => { await pause(); expect(asked).not.toEqual([]); }, 3_000);
  expect(asked).toEqual(["PATCH Renamed elsewhere"]);
  await pause(1_050);
  await act(async () => root.render(null));
  await pause();
  expect(asked).toEqual(["PATCH Renamed elsewhere"]);
});

it("asks nothing on leaving a page nobody changed, whatever its properties call it", async () => {
  await open({ title: "Another name" });
  await act(async () => root.render(null));
  await pause();
  expect(asked).toEqual([]);
});

/** The sidebar's tree, as it was read before the page was opened. */
function sidebar() {
  const cache = new SourceTreeCache("ws-1", [{ source: { id: "src-1" }, tree: [{ type: "document", id: "node", documentId: `doc-${visit}`, label: "Plan" }] } as never]);
  cache.subscribe(() => {});
  return () => (cache.snapshot()["src-1"] as unknown as { tree: { label: string }[] }).tree[0].label;
}
const write = (markdown: string) => act(async () => { typed.markdown = markdown; typed.edited(); });

it("tells the sidebar and the next page of a title whose save ends after the page was left", async () => {
  const label = sidebar();
  await open();
  const answer = vi.mocked(fetch).getMockImplementation()!;
  let land = () => {};
  const landed = new Promise<void>((resolve) => { land = resolve; });
  vi.mocked(fetch).mockImplementation(async (...request) => { if (request[1]?.method === "PATCH") await landed; return answer(...request); });
  await rename("New plan", false);
  await act(async () => root.render(null));
  await pause();
  // The next page was made before the save, and would only be made again as it was.
  expect(label()).toBe("Plan");
  expect(router.refresh).not.toHaveBeenCalled();
  land();
  await pause();
  expect(label()).toBe("New plan");
  expect(router.refresh).toHaveBeenCalledTimes(1);
});

it("waits for the recovery draft to be cleared: Home would list the saved page under Drafts, not in Recent", async () => {
  const answer = vi.mocked(fetch).getMockImplementation()!;
  const drafts: string[] = [];
  let clear = () => {};
  const cleared = new Promise<void>((resolve) => { clear = resolve; });
  vi.mocked(fetch).mockImplementation(async (...request) => {
    if (!new URL(String(request[0]), "http://hub.test").pathname.endsWith("/personal")) return answer(...request);
    if (request[1]?.method !== "PUT") return Response.json({ value: null, version: 0 });
    const { value } = JSON.parse(request[1].body as string) as { value: { title: string } | null };
    drafts.push(value ? value.title : "cleared");
    if (!value) await cleared;
    return Response.json({ value, version: drafts.length });
  });
  await open({}, true);
  await rename("New plan", false);
  await act(async () => root.render(null));
  await pause();
  expect(asked).toContain("PATCH New plan");
  expect(drafts).toEqual(["New plan", "cleared"]);
  expect(router.refresh).not.toHaveBeenCalled();
  clear();
  await pause();
  expect(router.refresh).toHaveBeenCalledTimes(1);
});

it("renders the other pages again on leaving, when the new title was saved and the refresh after it still to come", async () => {
  const label = sidebar();
  await open();
  await rename("New plan");
  expect(label()).toBe("New plan");
  expect(router.refresh).not.toHaveBeenCalled();
  await act(async () => root.render(null));
  await pause();
  expect(router.refresh).toHaveBeenCalledTimes(1);
});

it("does so, too, when the last save fails: the title went in with one before it", async () => {
  await open();
  await rename("New plan");
  const answer = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (...request) => request[1]?.method === "PATCH" ? Response.json({ error: { code: "INTERNAL_ERROR", message: "No." } }, { status: 500 }) : answer(...request));
  await write("Body\n\nThe last words.");
  await act(async () => root.render(null));
  await pause();
  expect(router.refresh).toHaveBeenCalledTimes(1);
});

it("leaves without a refresh when the title is the one it was opened with", async () => {
  await open();
  await write("Body\n\nMore.");
  await rename("New plan");
  await rename("Plan");
  await write("Body\n\nMore, and the last words.");
  await act(async () => root.render(null));
  await pause();
  expect(asked.filter((request) => request.startsWith("PATCH")).at(-1)).toBe("PATCH Plan");
  expect(router.refresh).not.toHaveBeenCalled();
});
