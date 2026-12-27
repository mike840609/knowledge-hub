import { expect, it, vi } from "vitest";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { latestHomeTasks } from "@/server/home-tasks";

const caller = {} as CallerContext;
const item = { taskResultId: "t1", title: "Fix", agent: "opencode", completedAt: "2026-12-20T00:00:00Z", verificationStatus: "PASSED", lifecycle: "ACTIVE" as const, latestRevisionNo: 1, bindingLabel: "laptop", bindingStatus: "ACTIVE" as const };

it("asks for three active results and hands Home only what a row shows", async () => {
  const list = vi.fn(async () => ({ items: [item], nextCursor: null }));
  expect(await latestHomeTasks({ list }, caller, "ws")).toEqual([{ taskResultId: "t1", title: "Fix", agent: "opencode", completedAt: "2026-12-20T00:00:00Z" }]);
  expect(list).toHaveBeenCalledWith(caller, "ws", { lifecycle: "ACTIVE", limit: 3 });
});

it("never blocks Home on a failed read", async () => {
  expect(await latestHomeTasks({ list: async () => { throw new Error("down"); } }, caller, "ws")).toBeNull();
});
