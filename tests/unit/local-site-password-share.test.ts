import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Under the local identity every request is the operator; the site password is what tells them apart
 * (Vercel deployment design §6). The share routes are exempt from that gate, so without the password
 * they must establish no caller: a share-link holder reads as an anonymous reader and writes nothing.
 */
const mocks = vi.hoisted(() => ({ services: vi.fn(), read: vi.fn(), headers: vi.fn() }));
vi.mock("@/server/composition", () => ({ applicationServices: mocks.services, reviewReadService: mocks.read }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/server/share-read", () => ({ sharedOpenTarget: async () => ({ kind: "DOCUMENT", audience: "LINK", documentId: "doc" }) }));
vi.mock("@/server/share-platform-destination", () => ({ sharePlatformDestination: async () => "/w/ws/knowledge/src/doc" }));
vi.mock("next/navigation", () => ({
  redirect: (destination: string) => { throw new Error(`redirect:${destination}`); },
  notFound: () => { throw new Error("notFound"); },
}));
import { reviewHttp, reviewReadHttp } from "@/server/review-http";
import { withoutSitePassword } from "@/server/local-site-password";
import OpenSharedDocument from "@/app/s/[token]/open/page";

const ORIGIN = "http://localhost";
const basic = (password: string) => `Basic ${btoa(`operator:${password}`)}`;
const post = (authorization?: string) => new Request(`${ORIGIN}/api/share-review/threads`, { method: "POST", headers: { Origin: ORIGIN, ...(authorization ? { Authorization: authorization } : {}) } });
const operator = { caller: { identity: { id: "operator" } }, personalWorkspace: { id: "ws" } };

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

function localWithPassword() {
  vi.stubEnv("KM_IDENTITY_PROVIDER", "local");
  vi.stubEnv("KM_SITE_PASSWORD", "s3cret");
  mocks.services.mockReturnValue({ reviews: {}, establishTrustedCaller: async () => operator, queries: {} });
}

describe("share routes under the local identity with a site password", () => {
  it("refuses a share-review write without the password, before any caller is established", async () => {
    localWithPassword();
    const operation = vi.fn();
    const response = await reviewHttp(post(), operation);
    expect(response.status).toBe(401);
    expect(operation).not.toHaveBeenCalled();
    expect(mocks.services).not.toHaveBeenCalled();
  });

  it("refuses a wrong password the same way", async () => {
    localWithPassword();
    expect((await reviewHttp(post(basic("wrong")), vi.fn())).status).toBe(401);
  });

  it("lets the operator, who holds the password, write as before", async () => {
    localWithPassword();
    const operation = vi.fn(async () => ({ ok: true }));
    expect((await reviewHttp(post(basic("s3cret")), operation)).status).toBe(200);
    expect(operation).toHaveBeenCalledWith({}, operator.caller);
  });

  it("reads a discussion without the password as an anonymous reader", async () => {
    localWithPassword();
    const anonymous = { queryForLink: vi.fn() };
    mocks.read.mockReturnValue(anonymous);
    const operation = vi.fn(async () => ({ threads: [] }));
    expect((await reviewReadHttp(post(), operation)).status).toBe(200);
    expect(operation).toHaveBeenCalledWith(anonymous, null);
    expect(mocks.services).not.toHaveBeenCalled();
  });

  it("opens the Hub's front door, naming no id, without the password", async () => {
    localWithPassword();
    mocks.headers.mockResolvedValue(new Headers());
    await expect(OpenSharedDocument({ params: Promise.resolve({ token: "tok" }) })).rejects.toThrow(/^redirect:\/$/);
    expect(mocks.services).not.toHaveBeenCalled();
  });

  it("opens the document for the operator", async () => {
    localWithPassword();
    mocks.headers.mockResolvedValue(new Headers({ Authorization: basic("s3cret") }));
    await expect(OpenSharedDocument({ params: Promise.resolve({ token: "tok" }) })).rejects.toThrow("redirect:/w/ws/knowledge/src/doc");
  });
});

describe("withoutSitePassword elsewhere", () => {
  it.each([
    ["local without a site password", { KM_IDENTITY_PROVIDER: "local", KM_SITE_PASSWORD: "" }],
    ["google", { KM_IDENTITY_PROVIDER: "google", KM_SITE_PASSWORD: "s3cret" }],
    ["company-sso", { KM_IDENTITY_PROVIDER: "company-sso", KM_SITE_PASSWORD: "s3cret" }],
  ])("changes nothing under %s, without reading the header", async (_label, env) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const read = vi.fn(() => null);
    expect(await withoutSitePassword(read)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
});
