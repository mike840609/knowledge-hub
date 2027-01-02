import { urlCode } from "../fixtures/url";
import { describe, expect, it } from "vitest";
import { googleGate, isGooglePublicPath, isSharedReturn, safeReturnTo } from "@/lib/auth-paths";
import { shareDiscussionHref } from "@/lib/share-paths";

describe("isGooglePublicPath", () => {
  it.each([
    "/login",
    "/privacy",
    "/demo",
    "/api/auth/callback/google",
    "/api/health",
    "/api/share-review/threads/x",
    "/sample-wiki/manifest.json",
    "/sample-wiki/tour.html",
    "/sample-wiki/tour/editor.png",
    "/s",
    "/s/token",
  ])("is public: %s", (path) => {
    expect(isGooglePublicPath(path)).toBe(true);
  });

  it.each(["/", "/privacy/private", "/api/privacy", "/demo/other", "/api/demo", "/w/ws/home", "/api/documents/x", "/s/token/open", "/s/token/other"])("is protected: %s", (path) => {
    expect(isGooglePublicPath(path)).toBe(false);
  });
});

describe("safeReturnTo", () => {
  it.each(["/", "/w/ws/home", "/w/ws/knowledge/source/doc", "/s/token", "/s/token/open"])("accepts %s", (value) => {
    expect(safeReturnTo(value)).toBe(value);
  });

  it.each([null, "", "https://evil.example", "//evil.example", "/w/../admin", "/login", "/api/documents/x"])("falls back to / for %s", (value) => {
    expect(safeReturnTo(value)).toBe("/");
  });
});

describe("googleGate", () => {
  it("allows public paths without a session", () => {
    expect(googleGate({ pathname: "/s/token", search: "", hasSession: false })).toEqual({ kind: "allow" });
  });

  it("returns 401 for protected APIs without a session", () => {
    expect(googleGate({ pathname: "/api/documents/x", search: "", hasSession: false })).toEqual({ kind: "unauthorized" });
  });

  it("redirects a protected page and preserves a safe /s returnTo", () => {
    expect(googleGate({ pathname: "/", search: "?returnTo=/s/token", hasSession: false })).toEqual({
      kind: "redirect",
      location: "/login?returnTo=%2Fs%2Ftoken",
    });
    expect(googleGate({ pathname: "/s/token/open", search: "", hasSession: false })).toEqual({
      kind: "redirect",
      location: "/login?returnTo=%2Fs%2Ftoken%2Fopen",
    });
  });

  it("drops an unsafe returnTo", () => {
    expect(googleGate({ pathname: "/", search: "?returnTo=https%3A%2F%2Fevil.example", hasSession: false })).toEqual({
      kind: "redirect",
      location: "/login?returnTo=%2F",
    });
  });

  it("allows a session through", () => {
    expect(googleGate({ pathname: "/w/ws/home", search: "", hasSession: true })).toEqual({ kind: "allow" });
  });
});

const uuid = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";

it("only the token-scoped image route can pass the Google gate without a session", () => {
  const image = `/s/token/assets/${uuid}`;
  expect(isGooglePublicPath(image)).toBe(true);
  expect(safeReturnTo(image)).toBe("/");
  expect(isGooglePublicPath(`/s/${urlCode(uuid)}/assets/${uuid}`)).toBe(true);
  for (const path of [`/api/assets/${uuid}`, `/api/shares/token/assets/${uuid}`, `/api/workspaces/${uuid}/images`, "/s/token/assets", image + "/extra"]) {
    expect(isGooglePublicPath(path)).toBe(false);
  }
  expect(googleGate({ pathname: `/api/shares/token/assets/${uuid}`, search: "", hasSession: false })).toEqual({ kind: "unauthorized" });
});

// A folder link's page names the document it shows in `?d=`; a return to it keeps exactly that and nothing else (folder share spec §4).
describe("returning to a shared folder page", () => {
  const accepted = ["/s/token", "/s/token/open", `/s/token?d=${uuid}`, `/s/token/open?d=${uuid}`];
  const refused = ["/s/token?d=x", `/s/token?d=${uuid}&e=1`, `/s/token/d/${uuid}`, `/s/token?d=${uuid}#x`, `/s/token?e=${uuid}`, `/s/token?d=${uuid.toUpperCase()}`, `/s/token/other?d=${uuid}`, "/s/token?d="];

  it.each(accepted)("SHARED_RETURN accepts %s", (value) => {
    expect(isSharedReturn(value)).toBe(true);
    expect(safeReturnTo(value)).toBe(value);
  });

  it.each(refused)("SHARED_RETURN refuses %s", (value) => {
    expect(isSharedReturn(value)).toBe(false);
    expect(safeReturnTo(value)).toBe("/");
  });

  it("the sign-in exemption stays the path alone: a query never reaches it, and `/open` stays protected", () => {
    expect(isGooglePublicPath(`/s/token?d=${uuid}`)).toBe(false);
    expect(googleGate({ pathname: "/s/token", search: `?d=${uuid}`, hasSession: false })).toEqual({ kind: "allow" });
    expect(isGooglePublicPath("/s/token/open")).toBe(false);
  });

  it("a sign-in on the way to `/open?d=` comes back to the same document", () => {
    expect(googleGate({ pathname: "/s/token/open", search: `?d=${uuid}`, hasSession: false })).toEqual({
      kind: "redirect",
      location: `/login?returnTo=${encodeURIComponent(`/s/token/open?d=${uuid}`)}`,
    });
  });

  it.each(["?d=", "?d=x&next=https://evil.test", `?d=${uuid}&d=${uuid}`])(
    "does not turn a malformed selection into a valid landing page after login: %s", search => {
      for (const pathname of ["/s/token/open", "/shares/token", "/w/ws1/shares/token"]) {
        expect(googleGate({ pathname, search, hasSession: false })).toEqual({
          kind: "redirect", location: "/login?returnTo=%2F",
        });
      }
    },
  );

  it("any other query on `/open` is dropped, not carried into the return", () => {
    expect(googleGate({ pathname: "/s/token/open", search: "?next=https://evil.test", hasSession: false })).toEqual({
      kind: "redirect",
      location: "/login?returnTo=%2Fs%2Ftoken%2Fopen",
    });
  });
});

describe("returning to a discussion link (?thread=)", () => {
  const threadId = "0192f3a4-5b6c-7d8e-9f01-abcdef012345";

  it.each([
    `/s/token?thread=${threadId}`,
    `/s/token/open?thread=${threadId}`,
    `/s/token?d=${uuid}&thread=${threadId}`,
    `/s/token/open?d=${uuid}&thread=${threadId}`,
  ])("SHARED_RETURN and safeReturnTo accept %s", (value) => {
    expect(isSharedReturn(value)).toBe(true);
    expect(safeReturnTo(value)).toBe(value);
  });

  it.each([
    `/s/token/open?thread=not-a-uuid`,
    `/s/token/open?d=${uuid}&thread=${threadId}&extra=1`,
    `/s/token/open?thread=${threadId}&d=${uuid}`,
    `/s/token/open?thread=${threadId.toUpperCase()}`,
  ])("SHARED_RETURN and safeReturnTo refuse %s", (value) => {
    expect(isSharedReturn(value)).toBe(false);
    expect(safeReturnTo(value)).toBe("/");
  });

  it("preserves ?d= and ?thread= on shared /open links through googleGate", () => {
    const search = `?d=${uuid}&thread=${threadId}`;
    expect(googleGate({ pathname: "/s/tok/open", search, hasSession: false })).toEqual({
      kind: "redirect",
      location: `/login?returnTo=${encodeURIComponent(`/s/tok/open${search}`)}`,
    });
  });

  it("keeps the Inbox's named folder destination through both sign-in checks", () => {
    const href = shareDiscussionHref({ audience: "NAMED", token: "tok" }, "ws1", threadId, uuid)!;
    for (const destination of [href, `/w/ws1/shares/tok?d=${uuid}`]) {
      const { pathname, search } = new URL(destination, "https://hub.example");
      expect(isSharedReturn(destination)).toBe(false);
      expect(googleGate({ pathname, search, hasSession: false })).toEqual({
        kind: "redirect",
        location: `/login?returnTo=${encodeURIComponent(destination)}`,
      });
      expect(safeReturnTo(destination)).toBe(destination);
    }
  });

  it.each([
    `/w/ws1/knowledge/src1/doc?d=${uuid}`,
    `/w/ws1/shares/tok/extra?d=${uuid}`,
  ])("drops unsupported workspace queries from %s", (destination) => {
    const { pathname, search } = new URL(destination, "https://hub.example");
    expect(safeReturnTo(destination)).toBe("/");
    expect(googleGate({ pathname, search, hasSession: false })).toEqual({
      kind: "redirect",
      location: `/login?returnTo=${encodeURIComponent(pathname)}`,
    });
  });

  it.each([
    [`?d=bad&thread=${threadId}`, "/"],
    [`?d=${uuid}&d=${uuid}`, "/"],
    [`?d=${uuid}&thread=bad`, `/w/ws1/shares/tok?d=${urlCode(uuid)}`],
    [`?d=${uuid}&thread=${threadId}&extra=1`, `/w/ws1/shares/tok?d=${urlCode(uuid)}&thread=${threadId}`],
  ])("only carries a validated reader selection through sign-in for %s", (search, target) => {
    const pathname = "/w/ws1/shares/tok";
    expect(safeReturnTo(pathname + search)).toBe("/");
    expect(googleGate({ pathname, search, hasSession: false })).toEqual({
      kind: "redirect", location: `/login?returnTo=${encodeURIComponent(target)}`,
    });
  });

  it("preserves ?thread= on workspace document links through safeReturnTo and googleGate", () => {
    const path = `/w/ws1/knowledge/src1/${uuid}`;
    const search = `?thread=${threadId}`;
    expect(safeReturnTo(`${path}${search}`)).toBe(`${path}${search}`);
    expect(googleGate({ pathname: path, search, hasSession: false })).toEqual({
      kind: "redirect",
      location: `/login?returnTo=${encodeURIComponent(`${path}${search}`)}`,
    });
    expect(safeReturnTo(`${path}?thread=bad`)).toBe("/");
    expect(googleGate({ pathname: path, search: "?thread=bad", hasSession: false })).toEqual({
      kind: "redirect",
      location: `/login?returnTo=${encodeURIComponent(path)}`,
    });
  });
});

describe("the task export ingest exemption", () => {
  const nonExempt = ["/api/task-results/ingest/", "/api/task-results/ingest/extra", "/api/task-results/Ingest", "/api/task-results/%69ngest", "/api/task-results"];

  it("is a Google public path only by its exact pathname", () => {
    expect(isGooglePublicPath("/api/task-results/ingest")).toBe(true);
    for (const path of nonExempt) expect(isGooglePublicPath(path)).toBe(false);
  });

  it("lets the exact path through the gate without a session, and no neighbour", () => {
    expect(googleGate({ pathname: "/api/task-results/ingest", search: "", hasSession: false })).toEqual({ kind: "allow" });
    for (const path of nonExempt) expect(googleGate({ pathname: path, search: "", hasSession: false })).toEqual({ kind: "unauthorized" });
  });
});

describe("the agent read exemptions", () => {
  const exempt = ["/api/agent/search", "/api/agent/documents", "/api/agent/tasks", "/api/agent/agent-documents"];
  const nonExempt = ["/api/agent/searchx", "/api/agent", "/api/agent/", "/api/agent/tasks/x", "/api/agent/agent-documents/x", "/api/agent/agent-documents/"];

  it("is a Google public path only by its exact pathname", () => {
    for (const path of exempt) expect(isGooglePublicPath(path)).toBe(true);
    for (const path of nonExempt) expect(isGooglePublicPath(path)).toBe(false);
  });

  it("lets the exact paths through the gate without a session, and no neighbour", () => {
    for (const path of exempt) expect(googleGate({ pathname: path, search: "", hasSession: false })).toEqual({ kind: "allow" });
    for (const path of nonExempt) expect(googleGate({ pathname: path, search: "", hasSession: false })).toEqual({ kind: "unauthorized" });
  });
});
