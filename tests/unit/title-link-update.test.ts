// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ToastRequest } from "@/components/ui/toast";

vi.mock("@/components/shell/use-workspace-authorization", () => ({ requestWorkspaceAccessCheck: () => {} }));

import { wasReplaced } from "@/components/knowledge/replaced-revisions";
import { offerTitleLinks, updatedMessage, updateTitleLinks } from "@/components/knowledge/title-link-update";

/** Updating the links to a renamed page, from the browser (rename updates links design, parts 1 and 3). */
const page = (documentId: string) => ({ documentId, previousRevisionId: `${documentId}-1`, revisionId: `${documentId}-2` });
const view = { workspaceId: "ws", documentId: "doc", title: "New plan", total: 2, updatable: 2, pages: [], index: { documents: 3, stale: 0 } };
const fetched = vi.fn();
let told: unknown[];
let channel: BroadcastChannel;
const sent = () => fetched.mock.calls.filter(([, init]) => init?.method === "POST").map(([, init]) => JSON.parse(init.body));
const refusal = (code: string, status = 409) => Response.json({ error: { code, message: code } }, { status });
const heard = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.stubGlobal("fetch", fetched.mockReset());
  told = [];
  channel = new BroadcastChannel("kh:document-saved");
  channel.onmessage = ({ data }) => told.push(data);
});
afterEach(() => { channel.close(); vi.unstubAllGlobals(); });

it("goes on until no page is left, and tells open tabs and the router cache of each new version", async () => {
  fetched.mockResolvedValueOnce(Response.json({ updated: [page("a"), page("b")], skipped: [], next: "b" }))
    .mockResolvedValueOnce(Response.json({ updated: [page("c")], skipped: [{ documentId: "d", sourceId: "s", title: "D", reason: "LOCKED" }], next: null }));
  const progress: number[] = [];
  const result = await updateTitleLinks("doc", { from: "Old plan", to: "New plan" }, (done) => progress.push(done));
  expect(result).toEqual({ updated: 3, skipped: [{ documentId: "d", sourceId: "s", title: "D", reason: "LOCKED" }] });
  expect(sent()).toEqual([{ from: "Old plan", to: "New plan" }, { from: "Old plan", to: "New plan", after: "b" }]);
  expect(progress).toEqual([2, 3]);
  await heard();
  expect(told).toEqual([{ documentId: "a", revisionId: "a-2" }, { documentId: "b", revisionId: "b-2" }, { documentId: "c", revisionId: "c-2" }]);
  expect(wasReplaced("a-1")).toBe(true);
  expect(wasReplaced("a-2")).toBe(false);
});

it("passes a failure on, with what was done before it told all the same", async () => {
  fetched.mockResolvedValueOnce(Response.json({ updated: [page("a")], skipped: [], next: "a" })).mockResolvedValueOnce(refusal("WORKSPACE_BUSY", 503));
  const progress = vi.fn();
  await expect(updateTitleLinks("doc", { from: "Old plan", to: "New plan" }, progress)).rejects.toMatchObject({ failure: { code: "WORKSPACE_BUSY" } });
  expect(progress).toHaveBeenCalledWith(1);
  await heard();
  expect(told).toEqual([{ documentId: "a", revisionId: "a-2" }]);
});

it("offers the update of a page that is no longer on screen, and says what it did", async () => {
  fetched.mockResolvedValueOnce(Response.json(view)).mockResolvedValueOnce(Response.json({ updated: [page("a"), page("b")], skipped: [], next: null }));
  const toast = vi.fn<(request: ToastRequest) => void>();
  await offerTitleLinks(toast, "doc", "Old plan");
  expect(fetched.mock.calls[0][0]).toBe("/api/documents/doc/title-links?from=Old%20plan");
  expect(toast).toHaveBeenCalledTimes(1);
  const request = toast.mock.calls[0][0];
  expect(request).toMatchObject({ message: "2 documents still link to “Old plan”.", survivesNavigation: true, undo: { label: "Update links", busyLabel: "Updating…" } });
  expect(await request.undo!.run()).toBe("Updated links in 2 documents.");
  expect(sent()).toEqual([{ from: "Old plan", to: "New plan" }]);
});

it.each([
  ["nothing can be updated", () => Response.json({ ...view, updatable: 0 })],
  ["the page has no title now", () => Response.json({ ...view, title: "Untitled" })],
  ["the pages cannot be looked up", () => refusal("NOT_FOUND", 404)],
])("offers nothing when %s", async (_when, answer) => {
  fetched.mockResolvedValueOnce(answer());
  const toast = vi.fn();
  await offerTitleLinks(toast, "doc", "Old plan");
  expect(toast).not.toHaveBeenCalled();
});

it("counts the locked and synced pages it leaves: nobody was told of them before", async () => {
  fetched.mockResolvedValueOnce(Response.json({ ...view, total: 3 }))
    .mockResolvedValueOnce(Response.json({ updated: [page("a"), page("b")], skipped: [{ documentId: "c", sourceId: "s", title: "C", reason: "LOCKED" }], next: null }));
  const toast = vi.fn<(request: ToastRequest) => void>();
  await offerTitleLinks(toast, "doc", "Old plan");
  expect(await toast.mock.calls[0][0].undo!.run()).toBe("Updated links in 2 documents. 1 could not be updated.");
});

it.each([
  ["written, about the title just written", () => Response.json({ updated: [], skipped: [], next: null }), "New plan"],
  ["refused, about the title it was to replace", () => refusal("REVISION_CONFLICT"), "Old plan"],
])("waits for an update under way, then asks: %s", async (_how, outcome, from) => {
  let finish!: (response: Response) => void;
  fetched.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValue(Response.json({ ...view, title: "Third" }));
  const running = updateTitleLinks("doc", { from: "Old plan", to: "New plan" }).catch(() => {});
  const toast = vi.fn();
  const offered = offerTitleLinks(toast, "doc", "Old plan");
  await heard();
  expect(fetched).toHaveBeenCalledTimes(1);
  finish(outcome());
  await Promise.all([running, offered]);
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: `2 documents still link to “${from}”.` }));
});

it("counts documents in words that fit", () => {
  expect(updatedMessage(4, 0)).toBe("Updated links in 4 documents.");
  expect(updatedMessage(1, 0)).toBe("Updated links in 1 document.");
  expect(updatedMessage(3, 1)).toBe("Updated links in 3 documents. 1 could not be updated.");
  expect(updatedMessage(0, 2)).toBe("No links were updated. 2 documents could not be updated.");
});
