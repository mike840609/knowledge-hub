import { beforeEach, expect, it, vi } from "vitest";
import { DomainError } from "@/shared/domain/errors";

const mocks = vi.hoisted(() => ({ list: vi.fn(), thumbnail: vi.fn(), reuse: vi.fn() }));
const caller = { identity: { id: "0192f3a4-5b6c-7d8e-9f01-23456789abce" } };
vi.mock("@/server/composition", () => ({
  applicationServices: () => ({ establishTrustedCaller: async () => ({ caller }), imageLibrary: mocks }),
}));

import { GET as list } from "@/app/api/workspaces/[workspaceId]/images/route";
import { GET as thumbnail } from "@/app/api/workspaces/[workspaceId]/images/[assetId]/route";
import { POST as reuse } from "@/app/api/workspaces/[workspaceId]/images/reuse/route";

const workspaceId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const assetId = "0199f000-0000-7000-8000-000000000011";
const base = `https://hub.test/api/workspaces/${workspaceId}/images`;
const context = { params: Promise.resolve({ workspaceId }) };
const post = (body: unknown, query = "", headers: Record<string, string> = { origin: "https://hub.test" }) =>
  reuse(new Request(`${base}/reuse${query}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers }), context);

beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset(); });

it("lists the next page of the caller's own images", async () => {
  mocks.list.mockResolvedValue({ images: [], next: null });
  expect(await (await list(new Request(base), context)).json()).toEqual({ images: [], next: null });
  expect(mocks.list).toHaveBeenLastCalledWith(caller, workspaceId, undefined);
  const response = await list(new Request(`${base}?after=${encodeURIComponent(`1~${assetId}`)}`), context);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.list).toHaveBeenLastCalledWith(caller, workspaceId, `1~${assetId}`);
});

it("answers a thumbnail as an image that is never cached, and nothing for one that is not the caller's", async () => {
  const get = () => thumbnail(new Request(`${base}/${assetId}?w=1680`), { params: Promise.resolve({ workspaceId, assetId }) });
  mocks.thumbnail.mockResolvedValue(new Uint8Array([1, 2]));
  const response = await get();
  expect(mocks.thumbnail).toHaveBeenCalledWith(caller, workspaceId, assetId);
  expect([response.headers.get("Content-Type"), response.headers.get("Cache-Control"), response.headers.get("X-Content-Type-Options")])
    .toEqual(["image/webp", "private, no-store", "nosniff"]);
  mocks.thumbnail.mockRejectedValue(new DomainError("ASSET_NOT_FOUND", "Image unavailable."));
  expect((await get()).status).toBe(404);
});

it("reuses images for the document or folder named in the address", async () => {
  mocks.reuse.mockResolvedValue({ urls: [`/api/assets/${assetId}`] });
  const response = await post({ assetIds: [assetId] }, `?documentId=${workspaceId}`);
  expect([response.status, await response.json()]).toEqual([200, { urls: [`/api/assets/${assetId}`] }]);
  expect(mocks.reuse).toHaveBeenLastCalledWith(caller, { workspaceId, documentId: workspaceId, parentId: undefined }, [assetId]);
  await post({ assetIds: [assetId] }, `?parentId=${workspaceId}`);
  expect(mocks.reuse).toHaveBeenLastCalledWith(caller, { workspaceId, documentId: undefined, parentId: workspaceId }, [assetId]);
});

it("copies nothing for another site or an unreadable list", async () => {
  const elsewhere: Record<string, string>[] = [{}, { origin: "https://evil.test" }];
  for (const headers of elsewhere) expect((await post({ assetIds: [assetId] }, "", headers)).status).toBe(403);
  for (const body of ["", "null", "[]", {}, { assetIds: assetId }, { assetIds: [1] }, { assetIds: [null] }, { assetIds: Array(10_001).fill(assetId) }]) {
    expect((await post(body)).status, JSON.stringify(body).slice(0, 40)).toBe(400);
  }
  expect(mocks.reuse).not.toHaveBeenCalled();
});
