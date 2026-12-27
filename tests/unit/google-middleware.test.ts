import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  session: null as null | { user: { hubUserId: string; empId: string; orgCode: string; displayName: string } },
  renewed: [] as string[],
}));

const gate = vi.hoisted(() => vi.fn());
vi.mock("@/auth.edge", () => ({
  googleAuth:
    (handler: (request: NextRequest & { auth: unknown }) => Response | Promise<Response>) =>
    async (request: NextRequest) => {
      gate();
      const response = await handler(Object.assign(request, { auth: state.session }));
      // As Auth.js does on every signed-in answer.
      if (state.session) for (const cookie of state.renewed) response.headers.append("set-cookie", cookie);
      return response;
    },
}));

import { middleware } from "@/middleware";

afterEach(() => vi.unstubAllEnvs());

function request(path: string): NextRequest {
  return new NextRequest(`https://km.example.com${path}`);
}

describe("Google middleware gate", () => {
  it("redirects a signed-out page to /login with its destination", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    state.session = null;
    const response = await middleware(request("/w/ws/home"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://km.example.com/login?returnTo=%2Fw%2Fws%2Fhome");
  });

  it("returns a JSON 401 for a signed-out API", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    state.session = null;
    const response = await middleware(request("/api/documents/x"));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: { code: "AUTH_REQUIRED", message: "Sign in required." },
    });
  });

  it.each(["/login", "/demo", "/s/token", "/api/health", "/api/share-review/threads/query"])(
    "allows a public path without a session: %s",
    async (path) => {
      vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
      state.session = null;
      const response = await middleware(request(path));
      expect(response.status).toBe(200);
    },
  );

  it("allows a signed-in page and keeps the CSP", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    state.session = { user: { hubUserId: "u1", empId: "DEMO-ABC1234567", orgCode: "DEMO", displayName: "Wang" } };
    const response = await middleware(request("/w/ws/home"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("script-src");
  });
});

describe("signing out", () => {
  const post = (site: string) => middleware(new NextRequest("https://km.example.com/api/sign-out", { method: "POST", headers: { "sec-fetch-site": site } }));

  it("needs no session", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    state.session = null;
    gate.mockClear();
    expect((await post("same-origin")).status).toBe(200);
    expect(gate).not.toHaveBeenCalled();
    await middleware(request("/w/ws/home"));
    expect(gate).toHaveBeenCalledOnce();
  });

  it("is not undone by a request answered later: only a page load renews the session", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    state.session = { user: { hubUserId: "u1", empId: "DEMO-ABC1234567", orgCode: "DEMO", displayName: "Wang" } };
    state.renewed = ["__Secure-authjs.session-token.0=new; Path=/", "authjs.session-token=new; Path=/", "authjs.callback-url=x; Path=/"];
    const answer = async (path: string, accept: string) =>
      (await middleware(new NextRequest(`https://km.example.com${path}`, { headers: { accept } }))).headers.getSetCookie();
    expect(await answer("/api/workspaces", "*/*")).toEqual(["authjs.callback-url=x; Path=/"]);
    expect(await answer("/d/x?_rsc=1", "*/*")).toEqual(["authjs.callback-url=x; Path=/"]);
    expect(await answer("/", "text/html,application/xhtml+xml")).toHaveLength(3);
    state.renewed = [];
  });

  it("is refused for another site's form", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    expect((await post("cross-site")).status).toBe(403);
  });
});

describe("the task export ingest exemption", () => {
  it("passes both gates without a session or a Basic header", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    vi.stubEnv("KM_SITE_PASSWORD", "s3cret");
    state.session = null;
    const response = await middleware(new NextRequest("https://km.example.com/api/task-results/ingest", { method: "POST" }));
    expect(response.status).toBe(200);
  });

  it("still answers 401 for the browser binding API without a session", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    vi.stubEnv("KM_SITE_PASSWORD", "s3cret");
    state.session = null;
    const basic = `Basic ${btoa("owner:s3cret")}`;
    const response = await middleware(new NextRequest("https://km.example.com/api/workspaces/ws/task-export-bindings", { headers: { authorization: basic } }));
    expect(response.status).toBe(401);
  });
});
