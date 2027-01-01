import { beforeEach, expect, it, vi } from "vitest";
import { ImageCheckTimeoutError } from "@/modules/sources/domain/image-use";
import { DomainError } from "@/shared/domain/errors";

const mocks = vi.hoisted(() => ({ findUnused: vi.fn(), deleteUnused: vi.fn() }));
const caller = { identity: { id: "0192f3a4-5b6c-7d8e-9f01-23456789abce" } };
vi.mock("@/server/composition", () => ({
  applicationServices: () => ({ establishTrustedCaller: async () => ({ caller }), imageStorage: mocks }),
}));

import { POST as find } from "@/app/api/workspaces/[workspaceId]/images/unused/route";
import { POST as remove } from "@/app/api/workspaces/[workspaceId]/images/unused/delete/route";

const workspaceId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const [assetId, mentioned] = ["0199f000-0000-7000-8000-000000000011", "0199f000-0000-7000-8000-000000000012"];
const base = `https://hub.test/api/workspaces/${workspaceId}/images/unused`;
const post = (route: typeof find, body: unknown, headers: Record<string, string> = { origin: "https://hub.test" }) =>
  route(new Request(base, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers }), { params: Promise.resolve({ workspaceId }) });

beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset(); });

it("finds unused images, leaving out what the browser mentions", async () => {
  const answer = { images: [], kept: 1, more: false };
  mocks.findUnused.mockResolvedValue(answer);
  const response = await post(find, { keep: [mentioned] });
  expect([response.status, response.headers.get("Cache-Control"), await response.json()]).toEqual([200, "private, no-store", answer]);
  expect(mocks.findUnused).toHaveBeenCalledWith(caller, workspaceId, [mentioned]);
});

it("deletes only what is named, and passes on what the browser mentions", async () => {
  mocks.deleteUnused.mockResolvedValue({ deleted: [assetId], bytes: 12 });
  const response = await post(remove, { assetIds: [assetId, mentioned], keep: [mentioned] });
  expect([response.status, await response.json()]).toEqual([200, { deleted: [assetId], bytes: 12 }]);
  expect(mocks.deleteUnused).toHaveBeenCalledWith(caller, workspaceId, [assetId, mentioned], [mentioned]);
});

it("deletes nothing for another site, or without being told what the browser mentions", async () => {
  const elsewhere: Record<string, string>[] = [{}, { origin: "https://evil.test" }];
  for (const headers of elsewhere) for (const route of [find, remove]) {
    expect((await post(route, { assetIds: [assetId], keep: [] }, headers)).status).toBe(403);
  }
  for (const body of ["", "null", {}, { assetIds: [assetId] }, { assetIds: [assetId], keep: mentioned }, { assetIds: [assetId], keep: [1] }, { assetIds: [assetId], keep: Array(10_001).fill(assetId) }]) {
    for (const route of [find, remove]) expect((await post(route, body)).status, JSON.stringify(body).slice(0, 60)).toBe(400);
  }
  expect((await post(remove, { keep: [] })).status).toBe(400);
  for (const mock of Object.values(mocks)) expect(mock).not.toHaveBeenCalled();
});

it("says that a check which took too long deleted nothing, and hides spaces of others", async () => {
  mocks.findUnused.mockRejectedValue(new ImageCheckTimeoutError());
  mocks.deleteUnused.mockRejectedValue(new ImageCheckTimeoutError());
  for (const route of [find, remove]) {
    const response = await post(route, { assetIds: [assetId], keep: [] });
    expect([response.status, (await response.json()).error.code]).toEqual([503, "IMAGE_CHECK_TIMEOUT"]);
  }
  mocks.deleteUnused.mockRejectedValue(new DomainError("WORKSPACE_NOT_FOUND", "x"));
  const response = await post(remove, { assetIds: [assetId], keep: [] });
  expect([response.status, (await response.json()).error.code]).toEqual([404, "NOT_FOUND"]);
});
