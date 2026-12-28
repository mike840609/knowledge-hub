// @vitest-environment jsdom
import { act, createElement, Fragment, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MarkdownEditor } from "@/components/knowledge/editor/editor-core";

/** What an open page offers when its save is refused (operation gaps design, part 2). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: () => {}, push: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => () => {} }));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  requestWorkspaceAccessCheck: () => {},
  useWorkspaceAuthorization: () => ({ confirmed: true, access: { actions: { canWrite: true }, workspace: { lifecycleState: "ACTIVE" } } }),
}));
vi.mock("@/components/knowledge/document-inspector", () => ({
  DocumentDetailClient: ({ titleControl, children }: { titleControl: ReactNode; children: ReactNode }) => createElement(Fragment, null, titleControl, children),
}));
vi.mock("@/components/knowledge/note-templates", () => ({ NoteTemplates: () => null }));
vi.mock("@/components/knowledge/archive-empty-note", () => ({ ArchiveEmptyNote: () => null }));
vi.mock("@/components/knowledge/document-position", () => ({ DocumentPosition: () => null, readPosition: () => 0 }));
vi.mock("@/components/knowledge/new-note-starter", () => ({ hasNewNoteDraft: () => false, takeNewNote: () => null }));
vi.mock("@/components/knowledge/editor/rendered-editor", () => ({
  RenderedEditor: ({ onReady }: { onReady: (editor: MarkdownEditor, openedWith: string) => void }) => {
    useEffect(() => { onReady({ focusEnd: () => {}, focusStart: () => {}, replaceMarkdown: () => {}, getMarkdown: () => "Body", headingKey: () => "", snapshot: () => null } as unknown as MarkdownEditor, "Body"); }, []);
    return createElement("div", { tabIndex: 0, "aria-label": "Content" });
  },
}));

import { EditableDocument } from "@/components/knowledge/editable-document";

let host: HTMLDivElement;
let root: Root;
let visit = 0;
/** What the server says to each request, by method and the end of its path; a save is answered with success once nothing is left to say. */
let refusals: Record<string, { status: number; code: string; message: string }[]>;
/** What a request that is not a refusal is answered with, where `{}` will not do. */
let answers: Record<string, object>;
let asked: string[];
/** A save waits for this before it is answered. */
let held: Promise<void> | undefined;
beforeEach(() => {
  visit += 1;
  refusals = {};
  answers = {};
  asked = [];
  held = undefined;
  router.refresh.mockClear();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const request = `${init?.method ?? "GET"} ${url.replace(`/api/documents/doc-${visit}`, "") || "document"}`;
    if (init?.method && init.method !== "GET") asked.push(request);
    if (request === "PATCH document") await held;
    const refusal = refusals[request]?.shift();
    if (refusal) return Response.json({ error: { code: refusal.code, message: refusal.message } }, { status: refusal.status });
    if (answers[request]) return Response.json(answers[request]);
    return Response.json(request === "PATCH document" ? { revisionId: `saved-${visit}`, revisionNo: 2, changed: true } : {});
  }));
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

const title = () => host.querySelector<HTMLTextAreaElement>('textarea[name="title"]')!;
const alert = () => host.querySelector('[role="alert"]')?.textContent ?? null;
const button = (name: string) => [...host.querySelectorAll("button")].find(item => item.textContent === name);
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });

/** Opens the page, types a title, and has the save answered with `refusal`. */
async function refusedSave(refusal: { status: number; code: string; message: string }, stored = "Plan") {
  refusals["PATCH document"] = [refusal];
  const detail = {
    title: stored, updatedAt: "2026-12-27T00:00:00.000Z", outline: [], breadcrumb: [{ label: "Plan" }],
    inspectorData: { workspaceId: "ws-1", documentId: `doc-${visit}`, sourceId: "src-1", revisions: [], selectedRevisionNo: 1, headingAliases: [] },
  };
  await act(async () => root.render(createElement(EditableDocument, { detail, markdown: "Body", metadata: {}, revisionId: `r-${visit}`, userId: "user-1", personal: false, standIn: null, backlinks: null } as never)));
  await vi.waitFor(async () => { await settle(); expect(title().disabled).toBe(false); expect(host.querySelector('[aria-label="Content"]')).not.toBeNull(); });
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(title(), "Plan, revised");
    title().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { host.querySelector('[aria-label="Content"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })); });
  await settle();
  expect(asked).toEqual(["PATCH document"]);
  asked = [];
}

describe("a sign-in that expired while writing", () => {
  const expired = { status: 401, code: "AUTH_REQUIRED", message: "Sign in required." };

  it("offers sign-in beside the text, and saves by itself once the reader is back", async () => {
    await refusedSave(expired);
    expect(alert()).toBe("Your sign-in has expired. Sign in again in a new tab, then come back here and try again.");
    expect(host.textContent).toContain("Your text is kept here. Saving goes on when you come back to this tab.");
    // Nothing of what is typed is lost by typing more.
    expect(title().disabled).toBe(false);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await settle();
    expect(asked).toEqual(["PATCH document"]);
    expect(alert()).toBeNull();
  });

  it("asks again when the window is chosen, and still says so while signed out", async () => {
    await refusedSave(expired);
    refusals["PATCH document"] = [expired];
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    await settle();
    expect(asked).toEqual(["PATCH document"]);
    expect(alert()).toContain("Your sign-in has expired.");
  });
});

describe("a save that is being tried again (2026-12-28-ui-review-third-round-design.md, part 5)", () => {
  const down = { status: 503, code: "REQUEST_FAILED", message: "Unable to complete the request. Please try again." };
  const online = (value: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);
  afterEach(() => vi.restoreAllMocks());

  it("is one message that does not ask for what it is doing", async () => {
    await refusedSave(down);
    expect(alert()).toBe("Couldn't save just now. Your text is kept here. Trying again automatically.");
    expect(host.textContent).not.toContain("Please try again");
    expect(host.textContent).not.toContain(".kh-recovery.md");
    for (const name of ["Retry save", "Load latest version", "Download my changes"]) expect(button(name)).toBeDefined();
  });

  it("stays while an attempt is under way, and goes once it is saved", async () => {
    await refusedSave(down);
    let answer!: () => void;
    held = new Promise(resolve => { answer = resolve; });
    await act(async () => { button("Retry save")!.click(); });
    expect(alert()).toContain("Trying again automatically.");
    await act(async () => { answer(); });
    await settle();
    expect(alert()).toBeNull();
    expect(button("Download my changes")).toBeUndefined();
  });

  it("says offline once, with only the download beside it", async () => {
    online(false);
    await refusedSave(down);
    expect(alert()).toBeNull();
    expect(host.textContent).toContain("You're offline. Your text is kept here and will save when you reconnect.");
    expect(host.textContent).not.toContain("Trying again automatically");
    expect(button("Download my changes")).toBeDefined();
    for (const name of ["Retry save", "Load latest version"]) expect(button(name)).toBeUndefined();
  });

  it("does not promise a save the server refused", async () => {
    online(false);
    await refusedSave({ status: 401, code: "AUTH_REQUIRED", message: "Sign in required." });
    expect(host.textContent).toContain("You're offline.");
    expect(host.textContent).not.toContain("will save when you reconnect");
    expect(alert()).toContain("Your sign-in has expired.");
  });
});

describe("coming back to the window while still signed out", () => {
  it("leaves the message and its link in place while the save is tried", async () => {
    await refusedSave({ status: 401, code: "AUTH_REQUIRED", message: "Sign in required." });
    const link = host.querySelector('[role="alert"] a')!;
    let answer!: () => void;
    held = new Promise(resolve => { answer = resolve; });
    refusals["PATCH document"] = [{ status: 401, code: "AUTH_REQUIRED", message: "Sign in required." }];
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(asked).toEqual(["PATCH document"]);
    // The press that brought the window back may be on this very link.
    expect(host.querySelector('[role="alert"] a')).toBe(link);
    await act(async () => answer());
    await settle();
    expect(host.querySelector('[role="alert"] a')).toBe(link);
  });
});

describe("a page archived elsewhere while it was open", () => {
  const archived = { status: 409, code: "DOCUMENT_ARCHIVED", message: "The Knowledge document is archived." };

  it("stops taking more, and is restored and saved in one step", async () => {
    await refusedSave(archived);
    expect(alert()).toBe("This page was archived while you were editing.");
    expect(host.textContent).toContain("Your text is still here and has not been saved. Restore the page to save it, or download your changes.");
    expect(title().disabled).toBe(true);
    await act(async () => button("Restore and save")!.click());
    await settle();
    expect(asked).toEqual(["POST /restore", "PATCH document"]);
    expect(alert()).toBeNull();
    expect(title().disabled).toBe(false);
    // The tree lost the row when the page was archived.
    expect(router.refresh).toHaveBeenCalled();
  });

  it("says why it cannot be restored, and keeps the text", async () => {
    await refusedSave(archived);
    refusals["POST /restore"] = [{ status: 409, code: "SOURCE_ARCHIVED", message: "The source is archived." }];
    await act(async () => button("Restore and save")!.click());
    await settle();
    expect(asked).toEqual(["POST /restore"]);
    expect([...host.querySelectorAll('[role="alert"]')].map(item => item.textContent)).toContain("The source is archived.");
    expect(title().value).toBe("Plan, revised");
    expect(button("Restore and save")!.disabled).toBe(false);
  });
});

it("a page locked elsewhere while it was open is unlocked and saved in one step", async () => {
  await refusedSave({ status: 409, code: "DOCUMENT_LOCKED", message: "This page is locked. Unlock it to make changes." });
  expect(title().disabled).toBe(true);
  await act(async () => button("Unlock and save")!.click());
  await settle();
  expect(asked).toEqual(["PUT /lock", "PATCH document"]);
  expect(JSON.parse(vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith("/lock"))![1]!.body as string)).toEqual({ locked: false });
  expect(alert()).toBeNull();
  expect(title().disabled).toBe(false);
});

it.each([
  ["DOCUMENT_ARCHIVED", "Restore and save"],
  ["DOCUMENT_LOCKED", "Unlock and save"],
])("a word composed while the %s refusal came does not keep the save from going on", async (code, name) => {
  await refusedSave({ status: 409, code, message: "Refused." });
  const content = host.querySelector('[aria-label="Content"]')!;
  await act(async () => { content.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })); });
  await act(async () => { content.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); });
  await act(async () => button(name)!.click());
  await settle();
  expect(asked.at(-1)).toBe("PATCH document");
  expect(alert()).toBeNull();
});

it("says that the page was unlocked when the save is then refused for something else", async () => {
  await refusedSave({ status: 409, code: "DOCUMENT_LOCKED", message: "This page is locked. Unlock it to make changes." });
  refusals["PATCH document"] = [{ status: 409, code: "REVISION_CONFLICT", message: "Changed." }];
  refusals["GET /peek?brief"] = [{ status: 500, code: "REQUEST_FAILED", message: "Down." }];
  await act(async () => button("Unlock and save")!.click());
  await settle();
  expect(alert()).toBe("Someone updated this document.");
  expect(host.textContent).toContain("The page is unlocked now, but your text has not been saved.");
});

it("a page whose stored title still has a line break is merged like any other, not left for the writer to decide", async () => {
  const theirs = `theirs-${visit}`;
  answers["GET /peek?brief"] = { title: "Login\nredirect", markdown: "Body", revisionId: theirs };
  await refusedSave({ status: 409, code: "REVISION_CONFLICT", message: "Changed." }, "Login\nredirect");
  // The merged page is saved as typing is, about a second later.
  await vi.waitFor(async () => { await settle(); expect(asked).toEqual(["PATCH document"]); }, { timeout: 4000 });
  expect(alert()).toBeNull();
  expect(title().value).toBe("Plan, revised");
});
