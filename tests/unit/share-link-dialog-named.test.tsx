// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShareLinkDialog } from "@/components/knowledge/share-link-dialog";
import { DOCUMENT_FLUSH_EVENT, type DocumentFlushRequest } from "@/components/knowledge/document-flush";
import type { ShareTarget } from "@/components/actions/action-menu";
import { ToastProvider } from "@/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/components/shell/use-workspace-authorization", () => ({ requestWorkspaceAccessCheck: vi.fn() }));

const ALICE = { id: "11111111-1111-4111-8111-111111111111", name: "愛麗絲", nameEn: "Alice", empId: "E1" };
const BOB = { id: "22222222-2222-4222-8222-222222222222", name: "鮑勃", nameEn: null, empId: "E2" };
const DOC = { documentId: "doc-1" };

type Call = { url: string; method: string; body: unknown };
let calls: Call[];
let root: Root;
let host: HTMLDivElement;
let writeText: ReturnType<typeof vi.fn>;
let existingLinks: unknown[];
let proposalPending: boolean;
let recipients: Array<{ userId: string; name: string; nameEn: string | null; empId: string; addedAt: string }>;

const link = (over: Record<string, unknown>) => ({
  id: "link-x", label: null, path: "/s/tok-x", createdAt: "2026-11-03T00:00:00.000Z", expiresAt: null, revokedAt: null,
  active: true, totalViews: 0, lastViewedAt: null, audience: "LINK", recipientCount: null, ...over,
});
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  existingLinks = [];
  proposalPending = false;
  recipients = [];
  writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (url === "/api/documents/doc-1/share-links" && method === "GET") return json({ links: existingLinks });
    if (/^\/api\/(tree-nodes\/folder-1|sources\/source-1)\/share-links$/.test(url) && method === "GET") return json({ links: [] });
    if (method === "POST" && url.endsWith("/share-links")) {
      if (body.recipients) recipients = [ALICE, BOB].filter(person => body.recipients.includes(person.id)).map(person => ({ ...person, userId: person.id, addedAt: "" }));
      return json({ link: body.recipients ? link({ id: "link-new", path: "/s/tok-new", label: body.label ?? null, audience: "NAMED", recipientCount: body.recipients.length }) : link({ id: "link-new", path: "/s/tok-new", expiresAt: "2099-12-03T00:00:00.000Z" }) }, 201);
    }
    if (url === "/api/documents/doc-1/share-links" && method === "PATCH") {
      existingLinks = existingLinks.map(item => (item as { audience: string }).audience === "LINK" ? { ...(item as object), active: false } : item);
      return new Response(null, { status: 204 });
    }
    if (url.startsWith("/api/share-recipients/candidates")) return json({ candidates: [ALICE, BOB] });
    if (/\/api\/share-links\/[^/]+\/recipients$/.test(url) && method === "GET") return json({ recipients });
    if (/\/api\/share-links\/[^/]+\/proposals$/.test(url) && method === "GET") return json({
      proposals: proposalPending ? [{ ...BOB, userId: BOB.id, id: "proposal-1", proposedByName: "Lee", orgCode: "Team" }] : [],
    });
    if (/\/proposals\/proposal-1\/(approve|decline)$/.test(url) && method === "POST") {
      proposalPending = false;
      return new Response(null, { status: 204 });
    }
    if (/\/api\/share-links\/[^/]+\/recipients$/.test(url) && method === "POST") {
      for (const id of body.userIds) { const who = [ALICE, BOB].find((person) => person.id === id)!; recipients.push({ userId: who.id, name: who.name, nameEn: who.nameEn, empId: who.empId, addedAt: "2026-11-03T00:00:00.000Z" }); }
      return new Response(null, { status: 204 });
    }
    if (/\/recipients\/[^/]+$/.test(url) && method === "DELETE") {
      const id = url.split("/").pop();
      recipients = recipients.filter((item) => item.userId !== id);
      return new Response(null, { status: 204 });
    }
    if (/\/api\/share-links\/[^/]+\/revoke$/.test(url) && method === "POST") {
      existingLinks = existingLinks.map((item) => ({ ...(item as object), active: false, revokedAt: "2026-11-03T01:00:00.000Z" }));
      return new Response(null, { status: 204 });
    }
    throw new Error(`unexpected ${method} ${url}`);
  }));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function open(target: ShareTarget = DOC) {
  await act(async () => { root.render(createElement(ToastProvider, null, createElement(ShareLinkDialog, { target, onOpenChange: () => {} }))); });
  if (vi.isFakeTimers()) await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  else await flush();
}
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const byText = <T extends HTMLElement>(selector: string, text: string) => [...document.querySelectorAll<T>(selector)].find((node) => node.textContent?.trim() === text);
const createButton = () => byText<HTMLButtonElement>("button", "Create share link")!;
// The audience choice is a native radio group; a reader clicks its label.
const mode = (name: string) => [...document.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.querySelector('input[type="radio"]') && label.querySelector("span")?.textContent === name)!;
const combobox = () => document.querySelector<HTMLInputElement>('form input[role="combobox"]')!;

async function pick(query: string, name: string, input = combobox()) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(input, query); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((node) => node.textContent?.startsWith(name))!;
  act(() => { option.click(); });
}
const submit = () => act(async () => { document.querySelector("form")!.requestSubmit(); });
const posts = () => calls.filter((call) => call.method === "POST" && call.url === "/api/documents/doc-1/share-links");

async function withSave(save: () => Promise<void>, action = submit, expected: string[] = [DOC.documentId]) {
  const requested: Array<string | undefined> = [];
  const editor = (event: Event) => {
    const request = (event as CustomEvent<DocumentFlushRequest>).detail;
    requested.push(request.documentId);
    request.wait(save());
  };
  window.addEventListener(DOCUMENT_FLUSH_EVENT, editor);
  try { await action(); } finally { window.removeEventListener(DOCUMENT_FLUSH_EVENT, editor); }
  expect(requested).toEqual(expected);
}

function createSummary() {
  const descriptionId = document.querySelector('[role="dialog"]')?.getAttribute("aria-describedby");
  const summary = descriptionId ? document.getElementById(descriptionId) : null;
  expect(summary?.closest("form")).toBe(createButton().form);
  expect(createButton().getAttribute("aria-describedby")).toBe(descriptionId);
  expect(summary!.compareDocumentPosition(createButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  return summary?.textContent;
}

const click = (label: string) => act(async () => { byText<HTMLButtonElement>("button", label)!.click(); });

it("waits for the open document to save before granting access", async () => {
  await open();
  let saved!: () => void;
  await withSave(() => new Promise<void>(resolve => { saved = resolve; }));
  expect(posts()).toHaveLength(0);
  await act(async () => { saved(); });
  expect(posts()).toHaveLength(1);
});

it("does not create a link if the dialog moved to another target and back during a save", async () => {
  await open();
  let saved!: () => void;
  await withSave(() => new Promise<void>(resolve => { saved = resolve; }));
  await open({ folderNodeId: "folder-1" });
  await open();
  await act(async () => { saved(); });
  expect(posts()).toHaveLength(0);
  expect(createButton().disabled).toBe(false);
});

it.each(["LINK", "NAMED"])("refuses a %s link after a failed save and keeps existing links manageable", async audience => {
  existingLinks = [link({})];
  await open();
  if (audience === "NAMED") {
    await act(async () => { mode("Specific people").click(); });
    await pick("Ali", ALICE.name);
  }
  await withSave(async () => { throw new Error("Revision conflict"); });
  expect(posts()).toHaveLength(0);
  expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/not saved.*no link was created/i);
  expect(createButton().disabled).toBe(false);
  await click("Copy share link");
  expect(writeText).toHaveBeenCalledOnce();
  await click("Revoke");
  await click("Confirm revoke");
  expect(document.body.textContent).toContain("Expired or revoked (1)");
});

it("explains forwarding, future edits and visible comments before creating a link for either audience", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(json({ links: [], reviewReadAvailable: true, reviewWritesEnabled: true }));
  await open();
  expect(createSummary()).toMatch(/without signing in.*forward/i);
  expect(createSummary()).toMatch(/latest saved version.*future updates.*download.*Markdown.*frontmatter/i);
  expect(createSummary()).toMatch(/can’t edit/i);
  expect(createSummary()).toMatch(/visible comments.*signed-in readers can comment and reply/i);
  await act(async () => { mode("Specific people").click(); });
  expect(createSummary()).toMatch(/only you and the people you choose.*after signing in.*no expiry/i);
  expect(createSummary()).not.toMatch(/without signing in|expires after/i);
  expect(createSummary()).toMatch(/visible comments.*signed-in readers can comment and reply/i);
  expect(posts()).toHaveLength(0);
});

it("describes read-only comments when writes are disabled and omits them if unavailable", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(json({ links: [], reviewReadAvailable: true, reviewWritesEnabled: false }));
  await open({ folderNodeId: "folder-1" });
  expect(createSummary()).toMatch(/visible comments.*disabled/i);
  await act(async () => { mode("Specific people").click(); });
  expect(createSummary()).toMatch(/visible comments.*disabled/i);
  await open({ sourceId: "source-1" });
  expect(createSummary()).not.toMatch(/comments|reply/i);
});

it("waits for the folder’s sharing settings before allowing creation, with a retry after failure", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(json({ error: { code: "INTERNAL_ERROR", message: "Unable to load." } }, 500));
  await open({ folderNodeId: "folder-1" });
  expect(createButton().disabled).toBe(true);
  await submit();
  expect(calls.some(call => call.method === "POST")).toBe(false);
  await click("Retry");
  expect(createButton().disabled).toBe(false);
});

it("shows an empty public list, then only per-link revocation for one public link", async () => {
  await open();
  expect(createSummary()).toMatch(/without signing in.*expires after 30 days.*download.*Markdown.*frontmatter/i);
  expect(document.body.textContent).toContain("Current access");
  expect(document.body.textContent).toContain("No active public links");
  expect(byText("button", "Revoke all public links")).toBeUndefined();
  await act(async () => { mode("Specific people").click(); });
  expect(createSummary()).toMatch(/after signing in.*no expiry.*download.*Markdown.*frontmatter/i);
  await act(async () => { mode("Anyone with the link").click(); });
  await click("Create share link");
  expect(posts()[0].body).toEqual({ expiresInDays: 30 });
  expect(document.activeElement).toBe(byText("button", "Copy share link"));
  expect(writeText).not.toHaveBeenCalled();
  expect(byText("button", "Revoke")).toBeTruthy();
  expect(byText("button", "Revoke all public links")).toBeUndefined();
  expect(document.body.textContent).not.toContain("No active public links");
});

it("confirms restriction once for all general links and keeps the named group", async () => {
  existingLinks = [link({id:"a"}), link({id:"b"}), link({id:"c", audience:"NAMED", recipientCount:0})];
  await open();
  const current = document.querySelector('section[aria-label="Current access"]')!;
  expect(current.textContent).toContain("Anyone with the link (2)");
  expect(current.textContent).toContain("Specific people");
  expect(current.textContent).toContain("even after you remove them");
  const before = current.textContent;
  await act(async () => { mode("Specific people").click(); });
  expect(current.textContent).toBe(before);
  expect(posts()).toHaveLength(0);
  await click("Revoke all public links");
  expect(current.textContent).toContain("Revoke all 2 public links for this document?");
  await click("Cancel");
  expect(calls.some(call => call.method === "PATCH")).toBe(false);
  await click("Revoke all public links");
  await click("Confirm revoke all");
  expect(calls.filter(call => call.method === "PATCH")).toEqual([{url:"/api/documents/doc-1/share-links", method:"PATCH", body:{generalAccess:"RESTRICTED"}}]);
  expect(document.body.textContent).toContain("Expired or revoked (2)");
  expect(document.body.textContent).toContain("No one yet");
  expect(document.body.textContent).not.toContain("even after you remove them");
  expect(document.body.textContent).toContain("No active public links");
});

it("keeps public access visible after bulk revocation fails", async () => {
  existingLinks = [link({id:"one"}), link({id:"two"})];
  await open();
  await click("Revoke all public links");
  vi.mocked(fetch).mockResolvedValueOnce(json({ error: { code: "INTERNAL_ERROR", message: "Failed" } }, 500));
  await click("Confirm revoke all");
  expect(document.querySelector('[role="alert"]')).toBeTruthy();
  expect(document.body.textContent).toContain("Anyone with the link");
  expect(document.body.textContent).toContain("Confirm revoke all");
});

it.each([
  [{ folderNodeId: "folder-1" }, /subfolders.*added later/i],
  [{ sourceId: "source-1" }, /source.*added later/i],
] as const)("describes documents added later for grouped sharing", async (target, scope) => {
  await open(target);
  expect(createSummary()).toMatch(scope);
  await act(async () => { mode("Specific people").click(); });
  expect(createSummary()).toMatch(scope);
});

it("cannot add an empty group", async () => {
  await open();
  await act(async () => { mode("Specific people").click(); });
  expect(createButton().disabled).toBe(true);
  await submit();
  expect(posts()).toEqual([]);
});

it("a named create posts the chosen ids and no expiry key at all", async () => {
  await open();
  await act(async () => { mode("Specific people").click(); });
  await pick("a", "愛麗絲");
  await pick("b", "鮑勃");
  expect(createButton().disabled).toBe(false);
  await submit();
  await flush();
  expect(posts()).toHaveLength(1);
  expect(posts()[0].body).toEqual({ recipients: [ALICE.id, BOB.id] });
  expect("expiresInDays" in (posts()[0].body as object)).toBe(false);
  // The people are cleared once the link exists, so the next create starts empty.
  expect(document.querySelectorAll('ul[aria-label="Selected people"] li')).toHaveLength(0);
  expect(createButton().disabled).toBe(true);
});

it("a named link's row says no expiry and how many people, and copies the /open address", async () => {
  await open();
  await act(async () => { mode("Specific people").click(); });
  await pick("a", "愛麗絲");
  await submit();
  await flush();
  const row = document.querySelector<HTMLElement>('[data-share-link="/s/tok-new"]')!;
  expect(row.textContent).toContain("No expiry");
  expect(row.textContent).toContain("1 person");
  const field = row.querySelector<HTMLInputElement>("input[readonly]")!;
  expect(field.value).toBe(`${window.location.origin}/s/tok-new/open`);
  await act(async () => { byText<HTMLButtonElement>("button", "Copy share link")!.click(); });
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/tok-new/open`);
});

it("an anyone-with-the-link row copies the plain /s address", async () => {
  existingLinks = [link({ id: "l1", path: "/s/tok-1", expiresAt: "2099-12-03T00:00:00.000Z" })];
  await open();
  await act(async () => { byText<HTMLButtonElement>("button", "Copy share link")!.click(); });
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/tok-1`);
  expect(byText("button", "Manage people")).toBeUndefined();
});

it("a failed save leaves new recipients pending and does not prevent removing an existing one", async () => {
  existingLinks = [link({ audience: "NAMED", recipientCount: 1 })];
  recipients = [{ ...BOB, userId: BOB.id, addedAt: "" }];
  await open();
  await pick("a", ALICE.name, document.querySelector<HTMLInputElement>('input[aria-label="Add people to this link"]')!);
  await withSave(async () => { throw new Error("Conflict"); }, async () => {
    await click("Add");
    expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/not saved.*no one was added/i);
    expect(calls.some(call => call.method === "POST")).toBe(false);
    expect(byText<HTMLButtonElement>("button", "Add")!.disabled).toBe(false);
    await click("Remove");
  });
  expect(recipients).toEqual([]);
  await click("Add");
  expect(recipients.map(person => person.userId)).toEqual([ALICE.id]);
});

it("a failed save leaves the proposal pending for a later decision", async () => {
  existingLinks = [link({ audience: "NAMED" })];
  proposalPending = true;
  await open();
  await withSave(async () => { throw new Error("Conflict"); }, () => click("Approve"));
  expect(proposalPending).toBe(true);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("No one was added.");
  await click("Approve");
  expect(proposalPending).toBe(false);
});

it.each(["decline", "revoke", "close"])("a late save does not approve a proposal after %s", async action => {
  existingLinks = [link({ audience: "NAMED" })];
  proposalPending = true;
  await open();
  let saved!: () => void;
  await withSave(() => new Promise<void>(resolve => { saved = resolve; }), async () => {
    await click("Approve");
    expect(calls.some(call => call.method === "POST")).toBe(false);
    if (action === "decline") await click("Decline");
    else if (action === "revoke") {
      await click("Copy share link");
      expect(writeText).toHaveBeenCalledOnce();
      await click("Revoke");
      await click("Confirm revoke");
      expect(document.body.textContent).toContain("Expired or revoked (1)");
    } else await act(async () => { root.render(null); });
  });
  await act(async () => { saved(); });
  expect(calls.some(call => call.url.endsWith("/approve"))).toBe(false);
  expect(calls.some(call => call.url.endsWith("/decline"))).toBe(action === "decline");
});

it.each(["Add", "Approve"])("confirming revoke cancels a waiting %s before the server answers, even if revocation fails", async action => {
  existingLinks = [link({ audience: "NAMED" })];
  proposalPending = true;
  await open();
  if (action === "Add") await pick("a", ALICE.name, document.querySelector<HTMLInputElement>('input[aria-label="Add people to this link"]')!);
  let saved!: () => void;
  await withSave(() => new Promise<void>(resolve => { saved = resolve; }), () => click(action));
  await click("Revoke");
  let answer!: (response: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(resolve => { answer = resolve; }));
  await click("Confirm revoke");
  expect(fetch).toHaveBeenCalledWith("/api/share-links/link-x/revoke", expect.objectContaining({ method: "POST" }));
  await act(async () => { saved(); });
  const grants = () => calls.filter(call => call.method === "POST" && /\/(approve|recipients)$/.test(call.url));
  expect(grants()).toHaveLength(0);
  await act(async () => { answer(json({ error: { code: "INTERNAL_ERROR", message: "Could not revoke." } }, 500)); });
  expect(grants()).toHaveLength(0);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("Could not revoke.");
  expect(byText<HTMLButtonElement>("button", "Approve")!.disabled).toBe(false);
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Add people to this link"]')!.disabled).toBe(false);
});

it.each([{ folderNodeId: "folder-1" }, { sourceId: "source-1" }])("approving a recipient for %o leaves any open editor alone", async target => {
  proposalPending = true;
  vi.mocked(fetch).mockResolvedValueOnce(json({ links: [link({ audience: "NAMED" })] }));
  await open(target);
  await click("Manage people");
  await withSave(async () => { throw new Error("Conflict"); }, () => click("Approve"), []);
  expect(proposalPending).toBe(false);
});

it("An expanded group lists who is named, says so plainly when no one is, and adds and removes people", async () => {
  existingLinks = [link({ id: "n1", path: "/s/tok-n", audience: "NAMED", recipientCount: 0, label: "Plan" })];
  await open();
  expect(document.body.textContent).toContain("0 people");
  await flush();
  expect(calls.some((call) => call.url === "/api/share-links/n1/recipients" && call.method === "GET")).toBe(true);
  expect(document.body.textContent).toContain("No one yet — only you can open it");

  const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(input, "a"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
  act(() => { [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((node) => node.textContent?.startsWith("愛麗絲"))!.click(); });
  await act(async () => { byText<HTMLButtonElement>("button", "Add")!.click(); });
  await flush();
  expect(calls.find((call) => call.url === "/api/share-links/n1/recipients" && call.method === "POST")!.body).toEqual({ userIds: [ALICE.id] });
  const list = document.querySelector<HTMLElement>('ul[aria-label="People who can open this link"]')!;
  expect(list.textContent).toContain("愛麗絲");
  expect(document.body.textContent).toContain("1 person");

  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Remove 愛麗絲 from this link"]')!.click(); });
  await flush();
  expect(calls.some((call) => call.method === "DELETE" && call.url === `/api/share-links/n1/recipients/${ALICE.id}`)).toBe(true);
  expect(document.body.textContent).toContain("No one yet — only you can open it");
  expect(document.body.textContent).toContain("0 people");
});

it("a failed removal shows the server's message and leaves the person listed", async () => {
  recipients = [{ userId: ALICE.id, name: ALICE.name, nameEn: ALICE.nameEn, empId: ALICE.empId, addedAt: "2026-11-03T00:00:00.000Z" }];
  existingLinks = [link({ id: "n1", path: "/s/tok-n", audience: "NAMED", recipientCount: 1 })];
  await open();
  await flush();
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (init?.method === "DELETE" ? json({ error: { code: "SHARE_LINK_NOT_FOUND", message: "That link is gone." } }, 404) : original(url, init))));
  await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Remove 愛麗絲 from this link"]')!.click(); });
  await flush();
  expect(document.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  expect(document.querySelector('ul[aria-label="People who can open this link"]')!.textContent).toContain("愛麗絲");
});

it("a revoked named link offers no Manage people, and revoking closes the people it had open", async () => {
  existingLinks = [link({ id: "l1", path: "/s/tok-1", audience: "NAMED", recipientCount: 0 })];
  await open();
  await flush();
  expect(document.querySelector('[data-share-link="/s/tok-1"]')!.textContent).toContain("No one yet — only you can open it.");
  await act(async () => { byText<HTMLButtonElement>("button", "Revoke")!.click(); });
  await act(async () => { byText<HTMLButtonElement>("button", "Confirm revoke")!.click(); });
  await flush();
  expect(byText("button", "Manage people")).toBeUndefined();
  expect(document.body.textContent).not.toContain("No one yet — only you can open it.");
  expect(document.body.textContent).toContain("Expired or revoked (1)");
});

it("the audience is one native radio group, locked while a link is being created", async () => {
  await open({ folderNodeId: "folder-1" });
  const group = document.querySelector("fieldset")!;
  expect(group.querySelector("legend")?.textContent).toBe("Who can open it");
  const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  expect(radios.map((radio) => [radio.name, radio.value])).toEqual([["share-audience", "LINK"], ["share-audience", "NAMED"]]);
  const original = globalThis.fetch;
  let release!: () => void;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") await new Promise<void>((resolve) => { release = resolve; });
    return original(url, init);
  }));
  await submit();
  expect(group.disabled).toBe(true);
  await act(async () => { release(); });
  await flush();
  expect(group.disabled).toBe(false);
});

it.each([{ folderNodeId: "folder-1" }, { sourceId: "source-1" }])("refreshes group access at expiry for %o", async target => {
  vi.useFakeTimers();
  try {
    vi.mocked(fetch).mockResolvedValueOnce(json({ links: [link({ expiresAt: new Date(Date.now() + 10000).toISOString() })] }));
    await open(target);
    expect(byText("button", "Copy share link")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
    expect(byText("button", "Copy share link")).toBeUndefined();
    expect(document.body.textContent).toContain("No active links.");
  } finally {
    vi.useRealTimers();
  }
});

it("drops an older expiry response if a new general link was created meanwhile", async () => {
  existingLinks = [link({ expiresAt: new Date(Date.now() + 10000).toISOString() })];
  vi.useFakeTimers();
  try {
    await open();
    let release!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; }));
    await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
    await click("Create share link");
    await act(async () => { release(json({ links: [] })); });
    expect(document.querySelector('[data-share-link="/s/tok-new"]')).toBeTruthy();
    expect(document.body.textContent).toContain("Revoke all public links");
  } finally {
    vi.useRealTimers();
  }
});

it.each([0, 1])("clears bulk confirmation when expiry leaves %i public links", async remaining => {
  const other = link({ id: "other", path: "/s/other" });
  existingLinks = [other, link({ expiresAt: new Date(Date.now() + 10000).toISOString() })];
  vi.useFakeTimers();
  try {
    await open();
    await click("Revoke all public links");
    existingLinks = remaining ? [other] : [];
    await act(async () => { await vi.advanceTimersByTimeAsync(11000); });
    expect(document.body.textContent).toContain(remaining ? "Anyone with the link (1)" : "No active public links");
    expect(createButton().disabled).toBe(false);
    expect(byText("button", "Confirm revoke all")).toBeUndefined();
    expect(byText("button", "Revoke all public links")).toBeUndefined();
    expect(calls.some(call => call.method === "PATCH")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("excludes named and inactive links from the public bulk action threshold", async () => {
  existingLinks = [
    link({ id: "public" }),
    link({ id: "inactive", active: false }),
    link({ id: "named", audience: "NAMED", recipientCount: 0 }),
  ];
  await open();
  expect(document.body.textContent).toContain("Anyone with the link (1)");
  expect(document.body.textContent).toContain("even after you remove them");
  expect(byText("button", "Revoke all public links")).toBeUndefined();
});

it("reveals the correct URL for manual copying when clipboard access fails", async () => {
  existingLinks = [link({ id: "one", path: "/s/one" }), link({ id: "two", path: "/s/two" })];
  await open();
  writeText.mockRejectedValue(new Error("blocked"));
  await click("Copy share link");
  expect(document.querySelector<HTMLDetailsElement>('[data-share-link="/s/one"] details')?.open).toBe(true);
  expect(document.querySelector<HTMLDetailsElement>('[data-share-link="/s/two"] details')?.open).toBe(false);
  const details = document.querySelector<HTMLDetailsElement>('[data-share-link="/s/one"] details')!;
  await act(async () => { details.open = false; });
  await flush();
  await click("Copy share link");
  expect(details.open).toBe(true);
});

it("puts the caret where people are named once Specific people is pressed, and leaves the arrow keys in the choice", async () => {
  await open();
  const press = async (name: string) => act(async () => {
    mode(name).dispatchEvent(new Event("pointerdown", { bubbles: true }));
    mode(name).click();
  });
  await press("Specific people");
  expect(document.activeElement).toBe(combobox());
  await press("Anyone with the link");
  const radio = mode("Specific people").querySelector("input")!;
  await act(async () => { radio.focus(); radio.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); radio.click(); });
  expect(combobox()).not.toBeNull();
  expect(document.activeElement).toBe(radio);
});
