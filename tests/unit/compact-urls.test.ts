import { afterEach, describe, expect, it, vi } from "vitest";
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
  it("makes one 25-character address independent of source and workspace", () => {
    vi.stubEnv("KM_TEAM_WORKSPACES_ENABLED", "false");
    expect(documentPath(workspace, source, documentId)).toBe(`/d/${code}`);
    expect(documentIdInPath(`/d/${code}`)).toBe(documentId);
  });

  it("keeps scoped addresses in Team deployments", () => {
    vi.stubEnv("KM_TEAM_WORKSPACES_ENABLED", "true");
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
    vi.stubEnv("KM_TEAM_WORKSPACES_ENABLED", "false");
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
    "/search", "/search?q=notes+%E7%AD%86%E8%A8%98", "/new", "/new?compose", `/new?compose=&folder=${source}`,
    `/knowledge/${source}?includeArchived=true`, `/sources/${source}/runs/${documentId}`, `/tasks/${documentId}`,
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
