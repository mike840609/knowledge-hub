// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Which row Enter takes, with the real registry (2026-12-24-navigation-findability-design.md §1). A keyword typed
 * exactly puts its command above the documents; any other match lists the command after them. A new palette row
 * may not take Enter from a command that had it, nor from the documents a generic word finds.
 */
const navigation = vi.hoisted(() => ({ push: vi.fn(), run: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navigation.push }),
  usePathname: () => "/w/ws-1/home",
}));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => ({
    access: {
      workspace: { type: "PERSONAL" },
      isPersonalOwner: true,
      actions: { canWrite: true, canImport: true, canSearch: true, canInspectSources: true, canOpenSettings: true },
    },
    confirmed: true,
  }),
}));
vi.mock("@/components/knowledge/use-document-shortcuts", () => ({
  documentShortcutKey: (sourceId: string, documentId: string) => `${sourceId}:${documentId}`,
  useDocumentShortcuts: () => ({ shortcuts: { recent: [], favorites: [] }, update: () => {}, ready: true }),
}));
vi.mock("@/components/actions/action-menu", () => ({ useActionRunner: () => navigation.run }));

import { QuickSearch } from "@/components/search/quick-search";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  navigation.push.mockClear();
  navigation.run.mockClear();
  // Every query finds one document, named for the query, so a document is always there to be outranked.
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const q = new URL(url, "http://localhost").searchParams.get("q") ?? "";
    const hits = [{ documentId: "doc-1", sourceId: "src-1", title: `Notes on ${q}`, sourceName: "Notes", snippet: "" }];
    return { ok: true, json: async () => ({ hits, tooLong: false, timedOut: false }) };
  }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

async function search(value: string) {
  await act(async () => root.render(<QuickSearch workspaceId="ws-1" />));
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
  });
  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]');
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await wait(300); // past the debounce, and the answer
  return input!;
}

const options = () => [...document.querySelectorAll('[role="option"]')].map((el) => el.textContent ?? "");
const enter = (input: HTMLInputElement) =>
  act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
/** A command goes through the action runner; a document through the router. */
const ranTo = () => navigation.run.mock.calls.map(([action]) => action.effect?.href);

describe("a word that names one page takes Enter there", () => {
  it.each([
    ["statistics", "Go to Insights", "/w/ws-1/profile"],
    ["stats", "Go to Insights", "/w/ws-1/profile"],
    ["notifications", "Go to Inbox", "/w/ws-1/inbox"],
    ["bindings", "Go to Agents", "/w/ws-1/agents"],
    ["tasks", "Go to Task results", "/w/ws-1/tasks"],
    ["help", "Open user guide", "/help"],
    ["user guide", "Open user guide", "/help"],
  ])("%s → %s", async (query, label, href) => {
    const input = await search(query);
    expect(options()[0]).toContain(label);
    await enter(input);
    expect(ranTo()).toEqual([href]);
    expect(navigation.push).not.toHaveBeenCalled();
  });
});

describe("a word that already had its command keeps it", () => {
  it.each([
    ["folder", "Import knowledge", "/w/ws-1/sources/import"],
    ["sync", "Go to Sources", "/w/ws-1/sources"],
  ])("%s → %s, not Updates", async (query, label, href) => {
    const input = await search(query);
    expect(options()[0]).toContain(label);
    expect(options().findIndex((text) => text.includes("Go to Updates"))).toBeGreaterThan(0);
    await enter(input);
    expect(ranTo()).toEqual([href]);
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it("import lists Import knowledge and Sources, and not the user guide", async () => {
    await search("import");
    expect(options().some((text) => text.includes("Import knowledge"))).toBe(true);
    expect(options().some((text) => text.includes("Go to Sources"))).toBe(true);
    expect(options().some((text) => text.includes("Open user guide"))).toBe(false);
  });
});

describe("a word a document could be about leaves Enter on the document, and still lists the page", () => {
  it.each([
    ["guide", "Open user guide"],
    ["docs", "Open user guide"],
    ["manual", "Open user guide"],
    ["rules", "Open user guide"],
    ["setup", "Go to Agents"],
    ["skills", "Go to Agents"],
    ["token", "Go to Agents"],
    ["results", "Go to Task results"],
    ["exports", "Go to Task results"],
    ["reading", "Go to Insights"],
    ["activity", "Go to Insights"],
    ["profile", "Go to Insights"],
    ["comments", "Go to Inbox"],
    ["mentions", "Go to Inbox"],
    ["discussions", "Go to Inbox"],
    ["replies", "Go to Inbox"],
    ["changes", "Go to Updates"],
    ["feed", "Go to Updates"],
  ])("%s → the document first, %s after it", async (query, label) => {
    const input = await search(query);
    expect(options()[0]).toContain(`Notes on ${query}`);
    expect(options().findIndex((text) => text.includes(label))).toBeGreaterThan(0);
    await enter(input);
    expect(navigation.push).toHaveBeenCalledWith("/w/ws-1/knowledge/src-1/doc-1");
    expect(navigation.run).not.toHaveBeenCalled();
  });

  it("unread lists both Inbox and Updates after the document", async () => {
    await search("unread");
    expect(options()[0]).toContain("Notes on unread");
    expect(options().some((text) => text.includes("Go to Inbox"))).toBe(true);
    expect(options().some((text) => text.includes("Go to Updates"))).toBe(true);
  });
});
