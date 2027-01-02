// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DocumentTopbarContext, type DocumentTopbarState } from "@/components/shell/document-topbar-context";

/**
 * The command palette is a second surface for the document actions. It must receive the same
 * trusted owner flag as the row menu, or a My Space owner loses Share link… from ⌘K.
 */
const authorization = vi.hoisted(() => ({
  access: {
    workspace: { type: "PERSONAL" as const },
    actions: { canSearch: true, canWrite: false },
    isPersonalOwner: true,
  },
  confirmed: true,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushed }),
  usePathname: () => "/w/ws-1/knowledge/src-1/doc-1",
}));
vi.mock("@/components/shell/use-workspace-authorization", () => ({
  useWorkspaceAuthorization: () => authorization,
}));
vi.mock("@/components/knowledge/use-document-shortcuts", () => ({
  documentShortcutKey: (sourceId: string, documentId: string) => `${sourceId}:${documentId}`,
  useDocumentShortcuts: () => ({ shortcuts: { recent: [], favorites: [] }, update: () => {}, ready: true }),
}));
const ran = vi.hoisted(() => vi.fn());
const pushed = vi.hoisted(() => vi.fn());
vi.mock("@/components/actions/action-menu", () => ({ useActionRunner: () => ran }));

import { QuickSearch } from "@/components/search/quick-search";

const topbar: DocumentTopbarState = {
  pathname: "/w/ws-1/knowledge/src-1/doc-1",
  title: "Onboarding",
  visible: true,
  onDetailsClick: () => {},
  target: {
    documentId: "doc-1",
    sourceId: "src-1",
    label: "Onboarding",
    ownership: "HUB_MANAGED",
    status: "ACTIVE",
    sourceStatus: "ACTIVE",
    revision: "CURRENT",
  },
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ hits: [], tooLong: false, timedOut: false }), { status: 200 })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  authorization.access.actions.canWrite = false;
  ran.mockClear();
  pushed.mockClear();
});

function openPalette(isPersonalOwner: boolean, title = topbar.title) {
  authorization.access.isPersonalOwner = isPersonalOwner;
  const current = { ...topbar, title, target: { ...topbar.target, label: title } };
  act(() => root.render(
    <DocumentTopbarContext.Provider value={{ document: current, setDocument: () => {} }}>
      <QuickSearch workspaceId="ws-1" />
    </DocumentTopbarContext.Provider>,
  ));
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true })); });
  return [...document.querySelectorAll('[role="option"]')].map((element) => element.textContent ?? "");
}

it("offers Share link… to the My Space owner in the palette", () => {
  expect(openPalette(true).some((text) => text.includes("Share link…"))).toBe(true);
});

it("does not offer Share link… to a member who does not own the My Space", () => {
  expect(openPalette(false).some((text) => text.includes("Share link…"))).toBe(false);
});

const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...document.querySelectorAll('[role="option"]')];
const press = (key: string) => act(async () => { field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
async function search(query: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(field(), query); field().dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
}

it.each(["請假規定", "Share"])("finds the open title %s ahead of partial titles, passages and incidental commands", async title => {
  vi.mocked(fetch).mockResolvedValue(Response.json({
    hits: [
      { documentId: "body", title: "Team policies", snippet: `See ${title}.`, titleRank: 0 },
      { documentId: "partial", title: `${title} FAQ`, snippet: "", titleRank: 3 },
      { documentId: "doc-1", title, snippet: "", titleRank: 6 },
    ].map(hit => ({ ...hit, sourceId: "src-1", sourceName: "Notes" })),
  }));
  openPalette(true, title);
  await search(title);
  const rows = options();
  expect(rows[0].textContent).toContain(title);
  expect(rows[1].textContent).toContain(`${title} FAQ`);
  expect(rows[2].textContent).toContain(`See ${title}.`);
  expect(rows.slice(0, 3).map(row => row.querySelector("mark")?.textContent)).toEqual([title, title, title]);
  expect(rows[0].getAttribute("aria-selected")).toBe("true");
  if (title === "Share") expect(rows[3].textContent).toBe("Copy private link");
  await press("Enter");
  expect(pushed).toHaveBeenCalledWith("/w/ws-1/knowledge/src-1/doc-1");
  expect(ran).not.toHaveBeenCalled();
});

it("uses the server's exact-title rank for accent-insensitive matches", async () => {
  vi.mocked(fetch).mockResolvedValue(Response.json({
    hits: [{ documentId: "ref", sourceId: "src-1", title: "Références", titleRank: 6, sourceName: "Notes", snippet: "" }],
  }));
  openPalette(true);
  await search("references");
  expect(options()[0].textContent).toContain("Références");
  expect(options()[1].textContent).toContain("Show backlinks");
  await press("Enter");
  expect(pushed).toHaveBeenCalledWith("/w/ws-1/knowledge/src-1/ref");
  expect(ran).not.toHaveBeenCalled();
});

it("does not let an ambiguous keyword run a document command before results arrive", async () => {
  vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
  openPalette(true);
  await search("share");
  expect(document.querySelector('[role="listbox"]')?.getAttribute("aria-busy")).toBe("true");
  expect(field().hasAttribute("aria-activedescendant")).toBe(false);
  await press("Enter");
  expect(ran).not.toHaveBeenCalled();
  expect(pushed).toHaveBeenCalledWith("/w/ws-1/search?q=share");
});

it("runs an explicit command label immediately", async () => {
  vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
  openPalette(true);
  await search("Copy private link");
  await press("Enter");
  expect(ran).toHaveBeenCalledWith(expect.objectContaining({ id: "document.copy-link" }));
  expect(pushed).not.toHaveBeenCalled();
});

it("retains a document shortcut once the answer rules out a matching title", async () => {
  openPalette(true);
  await search("copy link");
  await press("Enter");
  expect(ran).toHaveBeenCalledWith(expect.objectContaining({ id: "document.copy-link" }));
  expect(pushed).not.toHaveBeenCalled();
});

it("does not interpret a failed lookup as permission to run the first document action", async () => {
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  openPalette(true);
  await search("share");
  expect(field().hasAttribute("aria-activedescendant")).toBe(false);
  await press("Enter");
  expect(ran).not.toHaveBeenCalled();
  expect(pushed).toHaveBeenCalledWith("/w/ws-1/search?q=share");
});

it("keeps focus on the combobox and makes each option the sole pointer target", async () => {
  openPalette(true);
  expect(document.querySelector('[role="option"] :is(button, a, [tabindex])')).toBeNull();
  const copy = options().find(row => row.textContent === "Copy private link")!;
  const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  act(() => { copy.dispatchEvent(down); });
  expect(down.defaultPrevented).toBe(true);
  act(() => { copy.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  expect(ran).toHaveBeenCalledWith(expect.objectContaining({ id: "document.copy-link" }));
});

it("offers to create the document a search did not find, but only Enter on that row does it", async () => {
  authorization.access.actions.canWrite = true;
  openPalette(true);
  await search("Zebra policy");
  expect(options().at(-1)?.textContent).toBe("Create document “Zebra policy”");
  expect(document.querySelector('[role="option"][aria-selected="true"]')).toBeNull();
  await press("ArrowDown");
  expect(options().at(-1)?.getAttribute("aria-selected")).toBe("true");
  await press("Enter");
  expect(ran).toHaveBeenCalledWith(expect.objectContaining({ effect: { kind: "navigate", href: expect.stringContaining("/new?title=Zebra+policy") } }));
});

it("still opens the search page for Enter on a search that found nothing", async () => {
  authorization.access.actions.canWrite = true;
  openPalette(true);
  await search("Zebra policy");
  await press("Enter");
  expect(ran).not.toHaveBeenCalled();
  expect(pushed).toHaveBeenCalledWith(expect.stringContaining("/search?q=Zebra%20policy"));
});

it("does not offer it to someone who cannot write", async () => {
  openPalette(true);
  await search("Zebra policy");
  expect(options()).toHaveLength(0);
});
