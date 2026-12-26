import { beforeEach, expect, it, vi } from "vitest";
import { DomainError } from "@/shared/domain/errors";
import WorkspaceLayout from "@/app/w/[workspaceId]/layout";

const w = "0199f100-0000-7000-8000-000000000001";
const s = "0199f100-0000-7000-8000-000000000101";
const d = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const state = vi.hoisted(() => ({ path: "", getDocument: vi.fn(), workspace: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-hub-path": state.path }) }));
vi.mock("next/navigation", () => ({
  redirect: (href: string) => { throw new Error("redirect:" + href); },
  notFound: () => { throw new Error("notFound"); },
}));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: () => null }));
vi.mock("@/server/composition", () => ({
  applicationServices: () => ({
    establishTrustedCaller: async () => ({ caller: { personalWorkspaceOnly: w }, personalWorkspace: { id: w } }),
    queries: { getDocument: state.getDocument },
  }),
}));
vi.mock("@/server/knowledge-read", async (original) => ({
  ...await original<typeof import("@/server/knowledge-read")>(),
  getWorkspaceShellModel: state.workspace,
  getWorkspaceKnowledgeSources: async () => [],
}));

beforeEach(() => {
  state.path = `/w/${w}/knowledge/${s}/${d}?revision=2&includeArchived=true&graph=2`;
  state.workspace.mockResolvedValue({ workspace: { type: "PERSONAL", id: w } });
  state.getDocument.mockReset().mockResolvedValue({ workspaceId: w, sourceId: s, documentId: d });
});

const open = () => WorkspaceLayout({ params: Promise.resolve({ workspaceId: w }), children: null });
it("forwards a matching old bookmark, preserving the selected revision and archive state", async () => {
  await expect(open()).rejects.toThrow("redirect:/d/AZLzpFtsfY6fASNFZ4mrzQ?revision=2&includeArchived=true&graph=2");
  expect(state.getDocument).toHaveBeenCalledWith({ personalWorkspaceOnly: w }, d, { includeArchived: true });
});
it.each([{ workspaceId: s, sourceId: s }, { workspaceId: w, sourceId: w }])("refuses a mismatched old scope %j", async scope => {
  state.getDocument.mockResolvedValue({ ...scope, documentId: d });
  await expect(open()).rejects.toThrow("notFound");
});
it("never turns a membership failure into a valid short link", async () => {
  state.getDocument.mockRejectedValue(new DomainError("WORKSPACE_ACCESS_DENIED", "denied"));
  await expect(open()).rejects.toThrow("notFound");
});
it("keeps operational errors distinct from denial", async () => {
  state.getDocument.mockRejectedValue(new Error("connection error"));
  await expect(open()).rejects.toThrow("connection error");
});
it.each([["home", "/"], ["knowledge/new?compose", "/new?compose"], ["search?q=wiki", "/search?q=wiki"], ["inbox", "/inbox"]])(
  "redirects old %s without a document read", async (from, to) => {
    state.path = `/w/${w}/${from}`;
    await expect(open()).rejects.toThrow("redirect:" + to);
    expect(state.getDocument).not.toHaveBeenCalled();
  },
);

it("never opens a readable Team note through another user's personal alias", async () => {
  const { personalDocumentParams } = await import("@/server/personal-routes");
  state.getDocument.mockResolvedValue({ workspaceId: s, sourceId: s, documentId: d });
  await expect(personalDocumentParams("AZLzpFtsfY6fASNFZ4mrzQ", false)).rejects.toThrow("notFound");
});

it("rejects a malformed personal code before fetching a document", async () => {
  const { personalDocumentParams } = await import("@/server/personal-routes");
  await expect(personalDocumentParams("AZLzpFtsfY6fASNFZ4mrzR", false)).rejects.toThrow("notFound");
  expect(state.getDocument).not.toHaveBeenCalled();
});

it("keeps the archived sidebar at home without forwarding arbitrary return targets", async () => {
  state.path = `/w/${w}/home?includeArchived=true&returnTo=/s/link`;
  await expect(open()).rejects.toThrow(/^redirect:\/\?includeArchived=true$/);
});

it("keeps old URLs in place while the rollback flag is off and continues to resolve compact URLs", async () => {
  vi.stubEnv("KM_COMPACT_URLS_ENABLED", "false");
  try {
    const { default: HomePage } = await import("@/app/(personal)/page");
    await expect(HomePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/w/" + w + "/home");
    await expect(open()).resolves.toBeDefined();
    const { personalDocumentParams } = await import("@/server/personal-routes");
    await expect(personalDocumentParams("AZLzpFtsfY6fASNFZ4mrzQ", false)).resolves.toEqual({
      workspaceId: w, sourceId: s, documentId: d,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});
