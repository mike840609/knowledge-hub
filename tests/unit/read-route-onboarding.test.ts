import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/workspaces/[workspaceId]/documents/[documentId]/read/route";

const { markRead, record } = vi.hoisted(() => ({ markRead: vi.fn(), record: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/onboarding-progress", () => ({ recordOnboardingStep: record }));
vi.mock("@/server/workspace-http", async (original) => ({
  ...(await original<typeof import("@/server/workspace-http")>()),
  workspaceHttp: async (work: (services: unknown, caller: unknown) => Promise<unknown>) => { await work({ documentReadProgress: { markRead }, personalPreferences: {} }, {}); return new Response(null, { status: 204 }); },
}));
const post = (body: object) => POST(new Request("http://test", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ workspaceId: "w", documentId: "d" }) });
beforeEach(() => { markRead.mockClear(); record.mockClear(); });

it("marks a version saved while writing as read, without completing the reading step", async () => {
  await post({ revisionId: "r" });
  expect(markRead).toHaveBeenCalledOnce();
  expect(record).not.toHaveBeenCalled();
});
it("completes the reading step for a document that was opened with text", async () => {
  await post({ revisionId: "r", opened: "yes" });
  expect(record).toHaveBeenCalledWith({}, {}, "w", "read");
});
