// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewNoteStarter, hasNewNoteDraft, takeNewNote } from "@/components/knowledge/new-note-starter";
import { bufferTyping, takeTyped } from "@/components/knowledge/typing-ahead";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: navigation.replace }) }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("@/components/shell/refresh-on-arrival", () => ({ refreshOnArrival: vi.fn() }));

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  navigation.replace.mockClear();
  toast.mockClear();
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

async function start(seedTitle: string | null = null) {
  act(() => {
    root = createRoot(host);
    root.render(createElement(NewNoteStarter, { workspaceId: "ws-1", userId: "user-1", folderId: null, seedTitle, composeHref: "/w/ws-1/knowledge/new?compose=" }));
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

it.each(["Title", "Content"])("refuses shared thumbnail addresses and files in %s while the note opens", async field => {
  await start("Keep this");
  const textarea = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${field}"]`)!;
  for (const [kind, type, value] of [
    ["paste", "text/plain", "https://example.com/s/secret/assets/photo"],
    ["drop", "text/uri-list", "/api/shares/secret/assets/photo"],
    ["paste", "Files", ""],
  ]) {
    const transfer = { files: { length: Number(type === "Files") }, types: [type], getData: (key: string) => key === type ? value : "" };
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.assign(event, kind === "paste" ? { clipboardData: transfer } : { dataTransfer: transfer });
    textarea.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: expect.stringContaining("Insert image"), survivesNavigation: true }));
    toast.mockClear();
  }
  expect(takeNewNote("doc-1")).toMatchObject({ text: "Keep this", body: "" });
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

it("starts a note that a broken link named in its content, with the title as text", async () => {
  await start("Leave policy");
  expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Title"]')!.value).toBe("Leave policy");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Content");
  expect(takeNewNote("doc-1")).toMatchObject({ text: "Leave policy", body: "", entered: true });
});

it("puts what was typed before a named note opened in its content", async () => {
  bufferTyping({ text: "Annual leave" });
  await start("Leave policy");
  expect(takeNewNote("doc-1")).toMatchObject({ text: "Leave policy", body: "Annual leave", entered: true });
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
  it("makes another once the first was made: that one may have been archived, moved or written in since", async () => {
    visit(); back(); answers[0](made("doc-1")); await settle(); visit(); await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("makes another when the first has not been answered for ten seconds", async () => {
    visit(); back();
    const later = Date.now() + 10_001;
    vi.spyOn(Date, "now").mockReturnValue(later);
    visit();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("makes another in another folder, and when the first failed", async () => {
    visit(); back(); visit("folder-1");
    expect(fetch).toHaveBeenCalledTimes(2);
    back(); answers[1](new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "No" } }), { status: 500 })); await settle();
    visit("folder-1");
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe("a folder that is gone", () => {
  const refused = (code = "INVALID_PARENT") => new Response(JSON.stringify({ error: { code, message: "gone" } }), { status: 409, headers: { "content-type": "application/json" } });
  const visit = async () => {
    act(() => {
      root = createRoot(host);
      root.render(createElement(NewNoteStarter, { workspaceId: "ws-gone", userId: "user-1", folderId: "folder-1", seedTitle: null, composeHref: "/w/ws-gone/knowledge/new?compose=&folder=folder-1" }));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  };

  it("offers to create the document without the folder, there and in the form", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(refused()).mockResolvedValueOnce(new Response(JSON.stringify({ documentId: "doc-1", sourceId: "src-1" }), { status: 200, headers: { "content-type": "application/json" } })));
    await visit();
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.map(button => button.textContent)).toEqual(["Create without a folder"]);
    expect(host.querySelector("a")!.getAttribute("href")).not.toContain("folder=");
    await act(async () => { buttons[0].click(); await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string)).not.toHaveProperty("parentId");
    expect(navigation.replace).toHaveBeenCalledWith("/w/ws-gone/knowledge/src-1/doc-1");
  });

  it.each(["SOURCE_ARCHIVED", "SOURCE_MANAGED_READ_ONLY", "TREE_NODE_NOT_FOUND"])("does the same for %s, which is the folder's too", async (code) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(refused(code)));
    await visit();
    expect([...host.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Create without a folder"]);
  });

  it("goes on retrying in the folder when it was something else that failed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await visit();
    expect([...host.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Retry creation"]);
    expect(host.querySelector("a")!.getAttribute("href")).toContain("folder=folder-1");
  });
});
