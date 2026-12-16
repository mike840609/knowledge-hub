// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ShareCommentNotificationView } from "@/modules/knowledge/domain/share-comment-event";

const { useShareCommentUnread } = await import("@/components/knowledge/share-comment-notifications");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
let notices: Partial<ShareCommentNotificationView>[];

beforeEach(() => {
  notices = [];
  vi.stubGlobal("fetch", async (url: string) => {
    if (url === "/api/review-notifications/unread") return new Response(JSON.stringify({ notifications: notices }), { headers: { "content-type": "application/json" } });
    throw new Error(`unexpected ${url}`);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("the owner panel's unread hook ignores mentions", async () => {
  notices = [{ kind: "MENTION", documentId: "doc-x", threadId: "t1" }, { kind: "OWNER", documentId: "doc-x", threadId: "t2" }];
  let seen: string[] = [];
  const Probe = () => { seen = [...useShareCommentUnread("doc-x").unreadThreadIds]; return null; };
  await act(async () => root.render(<Probe />));
  await act(async () => {});
  expect(seen).toEqual(["t2"]);
});

it("shares owner ids across documents and reloads after mark-read and focus", async () => {
  const { NotificationReadsProvider } = await import("@/components/shell/notification-reads");
  notices = [
    { kind: "OWNER", documentId: "a", threadId: "t1" },
    { kind: "OWNER", documentId: "b", threadId: "t2" },
    { kind: "OWNER", documentId: "b", threadId: "t2" },
  ];
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith("/mark-read")) { notices = []; return Response.json({}); }
    return Response.json({ notifications: notices });
  });
  vi.stubGlobal("fetch", fetcher);
  let api!: ReturnType<typeof useShareCommentUnread>;
  function Panel({ id }: { id: string }) { api = useShareCommentUnread(id); return null; }
  function Shell({ id }: { id: string }) {
    return <NotificationReadsProvider><Panel key={id} id={id} /></NotificationReadsProvider>;
  }
  await act(async () => root.render(<Shell id="a" />));
  expect([...api.unreadThreadIds]).toEqual(["t1"]);
  await act(async () => root.render(<Shell id="b" />));
  expect(api.unreadCount).toBe(2);
  expect([...api.unreadThreadIds]).toEqual(["t2"]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => api.markRead("t2"));
  expect(api.unreadCount).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(3);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it("coalesces badge reads, retries failures and expires successful counts", async () => {
  const { useNotificationReads } = await import("@/components/shell/notification-reads");
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ count: 3 }))
    .mockResolvedValueOnce(Response.json({ count: 4 }));
  vi.stubGlobal("fetch", fetcher);
  let reads!: ReturnType<typeof useNotificationReads>;
  function Probe() { reads = useNotificationReads(); return null; }
  const now = vi.spyOn(Date, "now").mockReturnValue(200_000);
  try {
    await act(async () => root.render(<Probe />));
    await expect(reads.count()).rejects.toThrow();
    expect(await Promise.all([reads.count(), reads.count()])).toEqual([3, 3]);
    expect(await reads.count()).toBe(3);
    expect(fetcher).toHaveBeenCalledTimes(2);
    now.mockReturnValue(211_000);
    expect(await reads.count()).toBe(4);
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally { now.mockRestore(); }
});

it("keeps the next unread thread available while the previous read refreshes", async () => {
  const first = { kind: "OWNER", documentId: "doc-x", threadId: "t1" };
  const second = { ...first, threadId: "t2" };
  let finish!: (response: Response) => void;
  const refresh = new Promise<Response>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ notifications: [first, second] }))
    .mockResolvedValueOnce(Response.json({}))
    .mockReturnValueOnce(refresh));
  let api!: ReturnType<typeof useShareCommentUnread>;
  function Panel() { api = useShareCommentUnread("doc-x"); return null; }
  await act(async () => root.render(<Panel />));
  await act(async () => api.markRead("t1"));
  expect([...api.unreadThreadIds]).toEqual(["t2"]);
  await act(async () => finish(Response.json({ notifications: [second] })));
  expect([...api.unreadThreadIds]).toEqual(["t2"]);
});
