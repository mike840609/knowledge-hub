// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewNoteStarter, hasNewNoteDraft, takeNewNote } from "@/components/knowledge/new-note-starter";
import { takeTyped } from "@/components/knowledge/typing-ahead";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: navigation.replace }) }));
vi.mock("@/components/shell/refresh-on-arrival", () => ({ refreshOnArrival: vi.fn() }));

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  navigation.replace.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ documentId: "doc-1", sourceId: "src-1" }), { status: 200, headers: { "content-type": "application/json" } })));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  takeNewNote("doc-1");
  takeTyped();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function start() {
  act(() => {
    root = createRoot(host);
    root.render(createElement(NewNoteStarter, { workspaceId: "ws-1", userId: "user-1", folderId: null, seedTitle: null, composeHref: "/w/ws-1/knowledge/new?compose=" }));
  });
  for (let attempt = 0; attempt < 20 && navigation.replace.mock.calls.length === 0; attempt++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  expect(navigation.replace).toHaveBeenCalledWith("/w/ws-1/knowledge/src-1/doc-1");
}

it("disables browser spell checking on the title and body while the new note opens", async () => {
  await start();
  for (const field of ["Title", "Content"]) {
    expect(host.querySelector(`textarea[aria-label="${field}"]`)?.getAttribute("spellcheck")).toBe("false");
  }
});

it("hands the starter's fields to the editor once, then forgets them", async () => {
  await start();
  const title = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { setter.call(title, "Typed while creating"); title.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(hasNewNoteDraft("doc-1")).toBe(true);
  expect(takeNewNote("doc-1")).toMatchObject({ text: "Typed while creating", entered: false });
  expect(takeNewNote("doc-1")).toBeNull();
});

it("does not replay an arrival the editor never reached after ten seconds", async () => {
  await start();
  expect(hasNewNoteDraft("doc-1")).toBe(true);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10_001);
  expect(hasNewNoteDraft("doc-1")).toBe(false);
  expect(takeNewNote("doc-1")).toBeNull();
});

describe("Create, Back before the note is made, then Create again", () => {
  let space = 1;
  const visit = (folderId: string | null = null) => act(() => {
    root = createRoot(host);
    root.render(createElement(NewNoteStarter, { workspaceId: `ws-${space}`, userId: "user-1", folderId, seedTitle: null, composeHref: "/compose=" }));
  });
  const back = () => act(() => { root!.unmount(); root = null; });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const answers: ((response: Response) => void)[] = [];
  const made = (id: string) => new Response(JSON.stringify({ documentId: id, sourceId: "src-1" }), { status: 200, headers: { "content-type": "application/json" } });
  // Each in its own space: what one test left behind is not found by the next.
  beforeEach(() => { space += 1; answers.length = 0; vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { answers.push(resolve); }))); });
  afterEach(() => { takeNewNote("doc-2"); });

  it("opens the note the first Create made, instead of leaving it empty beside a second", async () => {
    visit(); back(); visit();
    expect(fetch).toHaveBeenCalledTimes(1);
    answers[0](made("doc-1")); await settle();
    expect(navigation.replace).toHaveBeenCalledWith(`/w/ws-${space}/knowledge/src-1/doc-1`);
    // That note is used now: the next Create makes another.
    back(); visit();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("does so when the note was made meanwhile", async () => {
    visit(); back(); answers[0](made("doc-1")); await settle(); visit(); await settle();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith(`/w/ws-${space}/knowledge/src-1/doc-1`);
  });
  it("makes another in another folder, once the first was opened, after ten seconds, or when the first failed", async () => {
    visit(); back(); visit("folder-1");
    expect(fetch).toHaveBeenCalledTimes(2);
    back(); answers[1](made("doc-1")); await settle();
    // Opened from the tree: it is no longer a note nobody has seen.
    takeNewNote("doc-1");
    visit("folder-1");
    expect(fetch).toHaveBeenCalledTimes(3);
    back(); answers[2](made("doc-2")); await settle();
    const later = Date.now() + 10_001;
    vi.spyOn(Date, "now").mockReturnValue(later);
    visit("folder-1");
    expect(fetch).toHaveBeenCalledTimes(4);
    back(); answers[3](new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "No" } }), { status: 500 })); await settle();
    visit("folder-1");
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
