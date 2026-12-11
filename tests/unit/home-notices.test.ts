import { describe, expect, it } from "vitest";
import { unreadHomeNotices } from "@/server/home-notices";
import type { CallerContext } from "@/modules/identity/domain/caller-context";

const caller = {} as CallerContext;
const view = { id: "n1", workspaceId: "ws", documentId: "d", sourceId: "s", documentTitle: "Plan", threadId: "t", commentId: "c", authorName: "Ana", excerpt: "Hi", createdAt: new Date("2026-10-18T00:00:00.000Z"), readAt: null, threadStatus: "OPEN" as const };
const proposal = { ...view, id: "p1", kind: "PROPOSAL_REQUEST" as const, workspaceId: "", documentId: "", sourceId: "", threadId: "", commentId: "", excerpt: "" };

const service = (over: Record<string, unknown> = {}) => ({
  listUnreadForOwner: async () => ({ notifications: [view, proposal] }),
  countUnreadForOwner: async () => ({ count: 42 }),
  ...over,
}) as never;

describe("unreadHomeNotices", () => {
  it("serialises dates for the client", async () => {
    const result = await unreadHomeNotices(service(), caller);
    expect(result.notices).toEqual([
      { ...view, createdAt: "2026-10-18T00:00:00.000Z", readAt: null },
      { ...proposal, createdAt: "2026-10-18T00:00:00.000Z", readAt: null },
    ]);
  });

  it("includes proposals: Home's queue renders their decision controls", async () => {
    const result = await unreadHomeNotices(service(), caller);
    expect(result.notices.map(item => item.id)).toEqual(["n1", "p1"]);
  });

  it("reports the badge-equal total from the count query, not the list length", async () => {
    const result = await unreadHomeNotices(service(), caller);
    expect(result.total).toBe(42);
  });

  it("yields none when the service throws, so Home still renders", async () => {
    const result = await unreadHomeNotices(service({ listUnreadForOwner: async () => { throw new Error("db down"); } }), caller);
    expect(result).toEqual({ notices: [], total: 0 });
  });

  it("falls back to the list length when the count query fails", async () => {
    const result = await unreadHomeNotices(service({ countUnreadForOwner: async () => { throw new Error("db down"); } }), caller);
    expect(result.total).toBe(2);
  });
});
