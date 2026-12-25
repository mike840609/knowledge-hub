import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isCrossSiteWrite } from "@/lib/cross-site-write";
import { middleware } from "@/middleware";

afterEach(() => vi.unstubAllEnvs());

const PATH = "/api/documents/x/archive";
function crossSite(headers: Record<string, string>, { method = "POST", path = PATH, publicOrigin = "" } = {}) {
  return isCrossSiteWrite(new Request(`http://127.0.0.1:3000${path}`, { method, headers }), path, publicOrigin);
}

describe("isCrossSiteWrite", () => {
  it.each(["cross-site", "same-site"])("refuses what the browser calls %s, whatever the other headers say", (site) => {
    expect(crossSite({ "sec-fetch-site": site, origin: "http://km.test", host: "km.test" })).toBe(true);
  });
  it.each(["same-origin", "none"])("lets %s through", (site) => {
    expect(crossSite({ "sec-fetch-site": site, origin: "https://km.test", host: "127.0.0.1:3000" })).toBe(false);
  });
  it.each(["POST", "PUT", "PATCH", "DELETE"])("judges %s", (method) => {
    expect(crossSite({ "sec-fetch-site": "cross-site" }, { method })).toBe(true);
  });
  it.each(["GET", "HEAD"])("leaves %s alone", (method) => {
    expect(crossSite({ "sec-fetch-site": "cross-site" }, { method })).toBe(false);
  });
  it.each(["/w/ws/home", "/s/token", "/api/auth/callback/google"])("leaves %s alone", (path) => {
    expect(crossSite({ "sec-fetch-site": "cross-site" }, { path })).toBe(false);
  });
  it("lets a client that is no browser through: the CLI, curl, a server", () => {
    expect(crossSite({})).toBe(false);
  });

  describe("without Sec-Fetch-Site (plain http on a network name)", () => {
    it("lets the page's own host through, whatever scheme the proxy ended", () => {
      expect(crossSite({ origin: "http://km.lan:3000", host: "km.lan:3000" })).toBe(false);
      expect(crossSite({ origin: "https://km.lan", host: "KM.lan" })).toBe(false);
      expect(crossSite({ origin: "https://km.lan", host: "127.0.0.1:3000", "x-forwarded-host": "km.lan" })).toBe(false);
    });
    it("lets the configured public origin through when the proxy rewrites Host", () => {
      expect(crossSite({ origin: "http://km.lan", host: "127.0.0.1:3000" }, { publicOrigin: " http://km.lan/ " })).toBe(false);
    });
    it.each(["http://evil.test", "http://km.lan:8080", "http://evil.km.lan", "null", "nonsense"])("refuses %s", (origin) => {
      expect(crossSite({ origin, host: "km.lan" })).toBe(true);
      expect(crossSite({ origin, host: "km.lan" }, { publicOrigin: "http://km.lan" })).toBe(true);
    });
    it("a malformed public origin accepts nothing", () => {
      expect(crossSite({ origin: "null", host: "km.lan" }, { publicOrigin: "data:text/plain,x" })).toBe(true);
      expect(crossSite({ origin: "http://evil.test", host: "km.lan" }, { publicOrigin: "km.lan" })).toBe(true);
    });
  });
});

describe("middleware", () => {
  const form = (path: string, headers: Record<string, string> = {}) => new NextRequest(`https://km.example.com${path}`, {
    method: "POST", body: "{}", headers: { "content-type": "text/plain", origin: "https://evil.test", "sec-fetch-site": "cross-site", ...headers },
  });

  it("answers a cross-site form 403 even with the right site password", async () => {
    vi.stubEnv("KM_SITE_PASSWORD", "s3cret");
    const response = await middleware(form(PATH, { authorization: `Basic ${btoa("owner:s3cret")}` }));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).error.code).toBe("CROSS_SITE_REQUEST");
  });
  it("refuses it before Google's gate too", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    expect((await middleware(form(PATH))).status).toBe(403);
  });
  it("passes the page's own write on", async () => {
    const response = await middleware(form(PATH, { origin: "https://km.example.com", "sec-fetch-site": "same-origin" }));
    expect(response.status).toBe(200);
  });
});
