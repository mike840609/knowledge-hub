// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/components/shell/use-workspace-authorization", () => ({ requestWorkspaceAccessCheck: () => {} }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import { DOCUMENT_FLUSH_EVENT, type DocumentFlushRequest } from "@/components/knowledge/document-flush";
import { RenameImpact } from "@/components/knowledge/rename-impact";
import type { TitleLinkPage } from "@/modules/knowledge/application/title-link-service";

/** The box above a renamed page (rename updates links design, part 1). */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const linking = (title: string, extra: Partial<TitleLinkPage> = {}): TitleLinkPage => ({ documentId: title.toLowerCase(), sourceId: "s", sourceName: "Notes", title, count: 1, blocked: null, ...extra });
const view = (pages: TitleLinkPage[], extra: object = {}) =>
  ({ workspaceId: "ws", documentId: "doc", title: "New plan", total: pages.length, updatable: pages.filter((page) => !page.blocked).length, pages, index: { documents: 9, stale: 0 }, ...extra });
const updated = (...ids: string[]) => ids.map((documentId) => ({ documentId, previousRevisionId: `${documentId}-1`, revisionId: `${documentId}-2` }));
const refusal = (code: string, message = code, status = 409) => Response.json({ error: { code, message } }, { status });

let host: HTMLElement;
let root: Root;
let answers: Record<"GET" | "POST", (Response | Promise<Response>)[]>;
let asked: string[];
const answered = vi.fn();
type Shown = { previous?: string; title?: string; saved?: string };
const show = ({ previous = "Old plan", title = "New plan", saved = title }: Shown = {}) =>
  act(async () => root.render(<RenameImpact documentId="doc" previous={previous} title={title} saved={saved} onAnswered={answered} />));
/** The new title has been the saved one for a while. */
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
const text = () => host.textContent;
const button = (name: string | RegExp) => [...host.querySelectorAll("button")].find((item) => typeof name === "string" ? item.textContent === name : name.test(item.textContent ?? ""));
const press = (name: string | RegExp) => act(async () => { button(name)!.click(); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  toast.mockReset();
  answered.mockReset();
  answers = { GET: [], POST: [] };
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method === "POST" ? "POST" : "GET";
    asked.push(method === "POST" ? `POST ${init!.body}` : `GET ${new URL(url, "http://hub.test").searchParams.get("from")}`);
    return answers[method].shift() ?? refusal("REQUEST_FAILED", "Nothing was prepared for this request.", 500);
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("asks nothing until a new title is saved, and says nothing when no link needs it", async () => {
  await show({ title: "Old plan" });
  await settle();
  await show({ title: "New", saved: "Old plan" });
  await settle();
  expect(asked).toEqual([]);
  answers.GET.push(Response.json(view([])));
  await show();
  await settle();
  expect(asked).toEqual(["GET Old plan"]);
  expect(text()).toBe("");
});

it("says how many documents link, which cannot be updated and why, and lists them", async () => {
  answers.GET.push(Response.json(view([linking("Alpha", { count: 2 }), linking("Beta", { blocked: "LOCKED" }), linking("New plan", { documentId: "doc" })])));
  await show();
  await settle();
  expect(text()).toContain("3 documents link to “Old plan”. Update them to “New plan”?");
  expect(text()).toContain("2 can be updated. 1 can't: it is locked.");
  expect([...host.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Alpha · Notes · 2 links", "Beta · Notes · Locked", "This document"]);
  expect(host.querySelector("li a")?.getAttribute("href")).toBe("/w/ws/knowledge/s/alpha");
  expect(button("Update links in 2 documents")).toBeDefined();
  expect(button("Leave as they are")).toBeDefined();
  expect(text()).not.toContain("index");
});

it.each([
  [[linking("Alpha")], "1 document links to “Old plan”. Update it to “New plan”?", null, "Update links in 1 document"],
  [[linking("A", { blocked: "SYNCED" })], "1 document links to “Old plan”.", "It can't be updated: it is synced from a folder.", null],
  [[linking("A", { blocked: "LOCKED" }), linking("B", { blocked: "LOCKED" })], "2 documents link to “Old plan”.", "They can't be updated: they are locked.", null],
  [[linking("A", { blocked: "LOCKED" }), linking("B", { blocked: "SYNCED" }), linking("C")], "3 documents link to “Old plan”. Update them to “New plan”?", "1 can be updated. 2 can't: they are locked or synced from a folder.", "Update links in 1 document"],
])("fits its words to the documents (%#)", async (pages, headline, blocked, action) => {
  answers.GET.push(Response.json(view(pages)));
  await show();
  await settle();
  const lines = [...host.querySelectorAll("p")].map((line) => line.textContent);
  expect(lines[0]).toBe(headline);
  expect(lines[1] ?? null).toBe(blocked);
  expect(button(/^Update/)?.textContent ?? null).toBe(action);
  expect(button("Leave as they are")).toBeDefined();
});

it("counts the documents past the end of the list, and says when the index is incomplete", async () => {
  answers.GET.push(Response.json(view([linking("Alpha")], { total: 205, updatable: 205, index: { documents: 300, stale: 4 } })));
  await show();
  await settle();
  expect(text()).toContain("205 documents link to");
  expect(host.querySelector("details")!.textContent).toContain("and 204 more");
  expect(text()).toContain("The link index is incomplete, so other documents may link here too.");
});

it("asks for a title when the page has none", async () => {
  answers.GET.push(Response.json(view([linking("Alpha")], { title: "Untitled" })));
  await show({ title: "Untitled" });
  await settle();
  expect(text()).toContain("Give this page a title to update the links.");
  expect(button(/^Update/)).toBeUndefined();
});

it("saves the open page, updates, and says so in the toast", async () => {
  answers.GET.push(Response.json(view([linking("Alpha"), linking("Beta"), linking("Gamma", { blocked: "LOCKED" })])), Response.json(view([linking("Alpha"), linking("Beta")])));
  let finish!: (response: Response) => void;
  answers.POST.push(Response.json({ updated: updated("alpha"), skipped: [], next: "alpha" }), new Promise((resolve) => { finish = resolve; }));
  const flushed = vi.fn((event: Event) => { asked.push("save"); (event as CustomEvent<DocumentFlushRequest>).detail.wait(Promise.resolve()); });
  window.addEventListener(DOCUMENT_FLUSH_EVENT, flushed);
  await show();
  await settle();
  await press(/^Update links/);
  expect(asked.slice(1)).toEqual(["save", "GET Old plan", 'POST {"from":"Old plan","to":"New plan"}', 'POST {"from":"Old plan","to":"New plan","after":"alpha"}']);
  expect(button("Updating… 1 of 2")?.disabled).toBe(true);
  expect(button("Leave as they are")!.disabled).toBe(true);
  await act(async () => finish(Response.json({ updated: updated("beta"), skipped: [{ documentId: "gamma", sourceId: "s", title: "Gamma", reason: "LOCKED" }], next: null })));
  expect(toast).toHaveBeenCalledWith({ message: "Updated links in 2 documents." });
  expect(answered).toHaveBeenCalledWith("New plan");
  window.removeEventListener(DOCUMENT_FLUSH_EVENT, flushed);
});

it("stays with the documents it could not update, and tries them again", async () => {
  answers.GET.push(Response.json(view([linking("Alpha"), linking("Beta")])), Response.json(view([linking("Alpha"), linking("Beta")])), Response.json(view([linking("Beta")])));
  answers.POST.push(Response.json({ updated: updated("alpha"), skipped: [{ documentId: "beta", sourceId: "s", title: "Beta", reason: "CHANGED" }], next: null }), Response.json({ updated: updated("beta"), skipped: [], next: null }));
  await show();
  await settle();
  await press(/^Update links/);
  expect(answered).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
  expect(host.querySelector("p")!.textContent).toBe("Updated links in 1 document. 1 could not be updated.");
  expect(host.querySelector("details")!.open).toBe(true);
  expect([...host.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Beta · Changed while updating"]);
  await press("Try again");
  expect(answered).toHaveBeenCalledWith("New plan");
  expect(toast).toHaveBeenCalledWith({ message: "Updated links in 1 document." });
});

it("names a page that was locked since the reader was told what can be updated, and no other locked one", async () => {
  const locked = linking("Beta", { blocked: "LOCKED" });
  answers.GET.push(Response.json(view([linking("Alpha"), locked, linking("Gamma")])), Response.json(view([linking("Alpha"), locked, linking("Gamma", { blocked: "LOCKED" })])));
  const left = (title: string) => ({ documentId: title.toLowerCase(), sourceId: "s", title, reason: "LOCKED" });
  answers.POST.push(Response.json({ updated: updated("alpha"), skipped: [left("Beta"), left("Gamma")], next: null }));
  await show();
  await settle();
  await press("Update links in 2 documents");
  expect(answered).not.toHaveBeenCalled();
  expect([...host.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["Gamma · Locked"]);
});

it("says why nothing was updated, next to the button, and can be pressed again", async () => {
  answers.GET.push(Response.json(view([linking("Alpha")])), Response.json(view([linking("Alpha")])), Response.json(view([linking("Alpha")])));
  answers.POST.push(refusal("WORKSPACE_BUSY", "This workspace is busy.", 503), Response.json({ updated: updated("alpha"), skipped: [], next: null }));
  await show();
  await settle();
  await press(/^Update links/);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("This workspace is busy.");
  expect(answered).not.toHaveBeenCalled();
  await press(/^Update links/);
  expect(answered).toHaveBeenCalledWith("New plan");
});

it("asks about the newer title when the page was renamed while updating, then about the links already changed", async () => {
  answers.GET.push(Response.json(view([linking("Alpha"), linking("Beta")])), Response.json(view([linking("Alpha"), linking("Beta")])),
    Response.json(view([linking("Beta")], { title: "Third" })), Response.json(view([linking("Beta")], { title: "Third" })));
  answers.POST.push(Response.json({ updated: updated("alpha"), skipped: [], next: "alpha" }), refusal("REVISION_CONFLICT"), Response.json({ updated: updated("beta"), skipped: [], next: null }));
  await show();
  await settle();
  await press(/^Update links/);
  expect(answered).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await show({ title: "Third" });
  expect(text()).toContain("1 document links to “Old plan”. Update it to “Third”?");
  await press(/^Update links/);
  expect(asked.at(-1)).toBe('POST {"from":"Old plan","to":"Third"}');
  // Alpha says "New plan" now, which the page is not called any more.
  expect(answered).toHaveBeenCalledWith("New plan");
});

it("goes away when told to leave the links", async () => {
  answers.GET.push(Response.json(view([linking("Alpha")])));
  await show();
  await settle();
  await press("Leave as they are");
  expect(answered).toHaveBeenCalledWith("New plan");
  await show({ previous: "New plan" });
  await settle();
  expect(text()).toBe("");
  expect(asked).toHaveLength(1);
});

it("drops an answer about a title the page no longer has", async () => {
  let late!: (response: Response) => void;
  answers.GET.push(new Promise((resolve) => { late = resolve; }), Response.json(view([], { title: "Third" })));
  await show();
  await settle();
  await show({ title: "Third" });
  await settle();
  await act(async () => late(Response.json(view([linking("Alpha")]))));
  expect(text()).toBe("");
});

it("finishes an update the reader walked away from, and says so in the toast", async () => {
  answers.GET.push(Response.json(view([linking("Alpha")])), Response.json(view([linking("Alpha")])));
  let finish!: (response: Response) => void;
  answers.POST.push(new Promise((resolve) => { finish = resolve; }));
  await show();
  await settle();
  await press(/^Update links/);
  await act(async () => root.render(null));
  await act(async () => finish(Response.json({ updated: [], skipped: [{ documentId: "alpha", sourceId: "s", title: "Alpha", reason: "CHANGED" }], next: null })));
  expect(toast).toHaveBeenCalledWith({ message: "No links were updated. 1 document could not be updated.", tone: "danger" });
});
