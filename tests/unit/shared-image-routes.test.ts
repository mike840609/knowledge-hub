import { beforeEach, expect, it, vi } from "vitest";
import { AuthRequiredError, AuthUnavailableError } from "@/modules/identity/domain/identity-session-errors";
import { ShareLinkNotFoundError } from "@/modules/knowledge/domain/document-share-link";
import { urlCode } from "../fixtures/url";

const mocks = vi.hoisted(() => ({ readSharedImage: vi.fn(), establishTrustedCaller: vi.fn() }));
vi.mock("@/server/composition", () => ({
  shareReadService: () => ({ readSharedImage: mocks.readSharedImage }),
  applicationServices: () => ({ establishTrustedCaller: mocks.establishTrustedCaller }),
}));

import { GET as anonymous } from "@/app/s/[token]/assets/[assetId]/route";
import { GET as signedIn } from "@/app/api/shares/[token]/assets/[assetId]/route";

const token = "6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f";
const assetId = "0199f000-0000-7000-8000-000000000011";
const documentId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const viewer = "0192f3a4-5b6c-7d8e-9f01-23456789abce";
const bytes = new Uint8Array([1, 2, 3]);
function get(route: typeof anonymous | typeof signedIn, query = "", code = token) {
  const path = route === anonymous ? "/s" : "/api/shares";
  const request = new Request(`https://hub.test${path}/${code}/assets/${assetId}${query}`);
  return route(request, { params: Promise.resolve({ token: code, assetId }) });
}

beforeEach(() => {
  mocks.readSharedImage.mockReset().mockResolvedValue(bytes);
  mocks.establishTrustedCaller.mockReset().mockResolvedValue({ caller: { identity: { id: viewer } } });
});

it("the public route never supplies an identity, including with an existing session or a forged viewer", async () => {
  const response = await get(anonymous, `?d=${urlCode(documentId)}&viewerId=${viewer}`, urlCode(token));
  expect(mocks.establishTrustedCaller).not.toHaveBeenCalled();
  expect(mocks.readSharedImage).toHaveBeenCalledWith(token, assetId, documentId, null, undefined);
  expect(response.headers.get("Content-Type")).toBe("image/webp");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
});

it("the Hub route uses the signed-in viewer and rechecks access on every request", async () => {
  const forged = `?viewerId=${documentId}`;
  expect((await get(signedIn, forged)).status).toBe(200);
  expect(mocks.readSharedImage).toHaveBeenCalledWith(token, assetId, undefined, viewer, undefined);
  mocks.readSharedImage.mockRejectedValue(new ShareLinkNotFoundError());
  const removed = await get(signedIn, forged);
  expect(removed.status).toBe(404);
  expect(removed.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await removed.text()).toBe("");
  expect(mocks.establishTrustedCaller).toHaveBeenCalledTimes(2);
});

it.each([
  { error: new AuthRequiredError(), status: 401 },
  { error: new AuthUnavailableError(), status: 503 },
])("a failed sign-in ($status) never falls back to the public read", async ({ error, status }) => {
  mocks.establishTrustedCaller.mockRejectedValue(error);
  expect((await get(signedIn)).status).toBe(status);
  expect(mocks.readSharedImage).not.toHaveBeenCalled();
});

it.each(["?d=", "?d=invalid", `?d=${documentId}&d=${urlCode(documentId)}`])("refuses invalid or repeated selection %s before looking up the link", async query => {
  for (const route of [anonymous, signedIn]) expect((await get(route, query)).status).toBe(404);
  expect(mocks.readSharedImage).not.toHaveBeenCalled();
});

it("passes one exactly written size on, and asks for the original for anything else", async () => {
  for (const route of [anonymous, signedIn]) {
    const person = route === anonymous ? null : viewer;
    mocks.readSharedImage.mockClear();
    await get(route, `?d=${urlCode(documentId)}&w=320`);
    expect(mocks.readSharedImage).toHaveBeenLastCalledWith(token, assetId, documentId, person, 320);
    for (const query of ["?w=321", "?w=0320", "?w=", "?w=320&w=320", "?w=320&w=99999"]) {
      const response = await get(route, query);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      expect(mocks.readSharedImage).toHaveBeenLastCalledWith(token, assetId, undefined, person, undefined);
    }
  }
});
