import { afterEach, describe, expect, it, vi } from "vitest";
import { ownerDiscussionUrl, workspacePath } from "@/lib/hub-paths";
import { googleGate, isGooglePublicPath, safeReturnTo } from "@/lib/auth-paths";
import { documentIdInPath } from "@/lib/document-shortcuts";
import { documentPath } from "@/components/knowledge/rendered-links";
import { hubSharePath, sharedDocumentParam, sharedFolderHref, sharedPagePath, sharedSignInTarget, shareDiscussionLink } from "@/lib/share-paths";

const workspace = "0199f100-0000-7000-8000-000000000001";
const source = "0199f100-0000-7000-8000-000000000101";
const documentId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const token = "6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f";
const code = "AZLzpFtsfY6fASNFZ4mrzQ";
const grant = "bxwsnkxeS4qdLjobLD1OXw";

afterEach(() => vi.unstubAllEnvs());

describe("private document navigation", () => {
  it("keeps the displayed revision and archive flag on an owner discussion without carrying unrelated state", () => {
    const url = new URL(`https://hub.example/d/${code}?graph=2&thread=old&revision=4&includeArchived=true#heading`);
    expect(ownerDiscussionUrl(url, documentId)).toBe(`https://hub.example/d/${code}?includeArchived=true&revision=4&thread=${documentId}`);
    const other = new URL("https://hub.example/w/w1/knowledge/s1/d1?revision=not-a-number&includeArchived=false");
    expect(ownerDiscussionUrl(other, documentId)).toBe(`https://hub.example/w/w1/knowledge/s1/d1?thread=${documentId}`);
  });

  it("can roll back every emitted address while still opening new links", () => {
    vi.stubEnv("KM_COMPACT_URLS_ENABLED", "false");
    expect(workspacePath(workspace, "/home")).toBe(`/w/${workspace}/home`);
    expect(documentPath(workspace, source, documentId)).toBe(`/w/${workspace}/knowledge/${source}/${documentId}`);
    expect(sharedPagePath(grant)).toBe(`/s/${token}`);
    expect(sharedFolderHref(token, documentId)).toBe(`/s/${token}?d=${documentId}`);
    expect(hubSharePath(workspace, grant)).toBe(`/w/${workspace}/shares/${token}`);
    expect(shareDiscussionLink(token, source, { documentId })).toBe(`/s/${token}?d=${documentId}&thread=${source}`);
    expect(documentIdInPath(`/d/${code}`)).toBe(documentId);
    expect(sharedDocumentParam(code)).toBe(documentId);
    expect(safeReturnTo(`/s/${grant}?d=${code}`)).toBe(`/s/${grant}?d=${code}`);
  });

  it("makes one 25-character address independent of source and workspace", () => {
    expect(documentPath(workspace, source, documentId)).toBe(`/d/${code}`);
    expect(documentIdInPath(`/d/${code}`)).toBe(documentId);
  });

  it("keeps scoped addresses during a share-only rollout", () => {
    vi.stubEnv("KM_COMPACT_URLS_ENABLED", "shares");
    expect(documentPath(workspace, source, documentId)).toBe(`/w/${workspace}/knowledge/${source}/${documentId}`);
  });

  it("does not reinterpret malformed or unrelated paths as private documents", () => {
    for (const bad of [`/s/${grant}`, `/d/${code}A`, `/d/${code}/edit`, `/d/${code.slice(0, -1)}R`]) {
      expect(documentIdInPath(bad)).toBeUndefined();
    }
  });
});

describe("public and named share navigation", () => {
  it("keeps the entire independent grant and names just the selected document", () => {
    expect(sharedPagePath(token)).toBe(`/s/${grant}`);
    expect(sharedFolderHref(token, documentId)).toBe(`/s/${grant}?d=${code}`);
    expect(sharedDocumentParam(code)).toBe(documentId);
    expect(sharedDocumentParam(documentId)).toBe(documentId);
    expect(sharedDocumentParam([code, code])).toBeNull();
    expect(sharedDocumentParam(code.slice(0, -1) + "R")).toBeNull();
  });

  it("carries the selected article and thread to the authenticated reader without exposing it anonymously", () => {
    const reader = hubSharePath(workspace, token);
    expect(reader).toBe(`/shares/${grant}`);
    expect(isGooglePublicPath(reader)).toBe(false);
    expect(isGooglePublicPath(`/s/${grant}/open`)).toBe(false);
    expect(isGooglePublicPath(`/s/${grant}`)).toBe(true);
    expect(shareDiscussionLink(token, source, { named: true, documentId })).toBe(`/s/${grant}/open?d=${code}&thread=${source}`);
    expect(sharedSignInTarget(reader, documentId, source)).toBe(`${reader}?d=${code}&thread=${source}`);
  });
});

describe("sign-in continuations", () => {
  it.each([
    "/?includeArchived=true", `/w/${workspace}/home?includeArchived=true`,
    "/search", "/search?q=notes+%E7%AD%86%E8%A8%98", "/new", "/new?compose", `/new?compose=&folder=${source}`,
    `/knowledge/${source}?includeArchived=true`, `/sources/${source}/runs/${documentId}`, `/tasks/${documentId}`,
    `/new?compose=&recovery=${token}`,
    `/new?compose=&folder=${source}&title=%E8%A8%88%E7%95%AB+%26+notes&recovery=${token}`,
    `/w/${workspace}/knowledge/new?compose&title=My+notes&recovery=${token}`,
    `/new?title=Review...&from=${documentId}`,
    "/inbox", "/agents", "/profile/articles", "/sources/import",
    `/d/${code}?revision=3&includeArchived=true&graph=2`, `/d/${code}?thread=${source}`,
    `/s/${grant}/open?d=${code}&thread=${source}`, `/shares/${grant}?d=${code}`,
    `/w/${workspace}/knowledge/${source}/${documentId}?revision=2`,
  ])("keeps the protected destination %s", (target) => {
    const url = new URL(target, "https://hub.example");
    expect(googleGate({ pathname: url.pathname, search: url.search, hasSession: false }))
      .toEqual({ kind: "redirect", location: `/login?returnTo=${encodeURIComponent(target)}` });
  });

  it.each([
    "/tasks/bad", "/sources/aaa", "/sources/imports/---", "/new?compose&next=/", "/search?q=one&q=two",
    "/new?title=x%0D%0Ay", "/new?compose&recovery=arbitrary", `/new?recovery=${token}&recovery=${token}`,
    "/w/me/knowledge/new?compose&next=//external", "/new?title=%FF",
    "/login", "//foreign.example", "/sources/../login", "/d/example", `/d/${code}?returnTo=//other`,
    `/s/${grant}/open?d=${code}&d=${code}`, `/s/${grant}/open?d=${code}!`, `/shares/${grant}?d=${code}&next=//other`,
    `/d/${code}?revision=1&revision=2`, `/s/${grant}?d=${code.slice(0, -1)}R`,
  ])("rejects unsupported destinations and ambiguous queries %s", (target) => {
    expect(safeReturnTo(target)).toBe("/");
  });
});

describe("the compact UUID encoding", () => {
  it("matches the standard Base64url spelling for both UUID versions and all four possible endings", async () => {
    const { decodeUrlId, urlId } = await import("@/shared/ids/url-id");
    for (const version of ["4", "7"]) {
      for (let i = 0; i < 256; i++) {
        const id = `fffffafe-fefe-${version}fef-befe-fefefefefe${i.toString(16).padStart(2, "0")}`;
        const encoded = Buffer.from(id.replaceAll("-", ""), "hex").toString("base64url");
        expect(urlId(id)).toBe(encoded);
        expect(decodeUrlId(encoded)).toBe(id);
        expect(decodeUrlId(encoded + "==")).toBeNull();
      }
    }
  });
  it("does not confuse the nil UUID with a valid code", async () => {
    const { decodeUrlId } = await import("@/shared/ids/url-id");
    expect(decodeUrlId("A".repeat(22))).toBeNull();
  });
});

describe("signed-out navigation to a filtered destination", () => {
  it.each([
    `/graph?focus=${documentId}&source=${source}&view=list&orphans=0&unresolved=1`,
    `/agent-context?document=${documentId}`, `/agent-context?around=${documentId}&depth=2`,
    `/tasks/${documentId}?revision=3`, "/shares?tab=saved", "/shares?tab=discussions",
    "/shares?tab=discussions&status=unread",
    `/inbox?kind=mention&status=open&unread=1&item=${documentId}`, "/sources?sync=folders",
    "/sources?attention=1", "/sources?sync=failed&attention=1",
    "/tasks?q=review&archived=1", "/profile?days=30",
  ])("restores the exact personal and scoped destination %s", page => {
    for (const address of [page, `/w/${workspace}${page}`]) {
      expect(safeReturnTo(address)).toBe(address);
    }
  });

  // The short form of a moved page never answers, so a sign-in does not return to it.
  it.each(["/link-check", "/profile/sync?filter=failed", "/sources/health", "/sources/import/guide?lang=zh-TW", "/tasks/setup"])(
    "restores a moved page by its old address only: %s", page => {
      expect(safeReturnTo(`/w/${workspace}${page}`)).toBe(`/w/${workspace}${page}`);
      expect(safeReturnTo(page)).toBe("/");
    });

  it.each([
    "/sources?attention=0", "/sources?attention=1&attention=1",
    "/graph?focus=oops", `/graph?focus=${source}&focus=${documentId}`,
    `/agent-context?around=${source}&depth=3`, "/inbox?item=invalid", "/shares?tab=private",
    `/tasks/${documentId}?revision=-1`, "/shares?tab=saved&returnTo=https://other.example",
  ])("drops malformed controls %s", page => {
    expect(safeReturnTo(page)).toBe("/");
    expect(safeReturnTo(`/w/${workspace}${page}`)).toBe("/");
  });
});

it.each([`/d/${code}`, `/w/${workspace}/knowledge/${source}/${documentId}/edit`])(
  "retains unambiguous reading controls when an extra parameter accompanies %s through Google sign-in", pathname => {
    const search = `?revision=2&includeArchived=true&graph=1&graph=2&thread=${source}&utm_source=mail`;
    expect(safeReturnTo(pathname + search)).toBe("/");
    const target = pathname + `?includeArchived=true&revision=2&thread=${source}`;
    expect(googleGate({ pathname, search, hasSession: false }))
      .toEqual({ kind: "redirect", location: `/login?returnTo=${encodeURIComponent(target)}` });
  },
);
