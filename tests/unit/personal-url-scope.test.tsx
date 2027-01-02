import { beforeEach, expect, it, vi } from "vitest";
import { Suspense } from "react";
import { renderToReadableStream } from "react-dom/server";
import PersonalDocumentPane from "@/app/(personal)/d/layout";
import PersonalDocumentLayout from "@/app/(personal)/d/[code]/layout";
import DocumentLoading from "@/app/(personal)/d/[code]/loading";
import PersonalDocumentPage from "@/app/(personal)/d/[code]/page";
import KnowledgeDocumentPage from "@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/page";
import { PageScripts } from "@/components/shell/page-arrival";
import { ScriptsFirst } from "@/components/shell/scripts-first";
import { DomainError } from "@/shared/domain/errors";
import WorkspaceLayout from "@/app/w/[workspaceId]/layout";

const w = "0199f100-0000-7000-8000-000000000001";
const s = "0199f100-0000-7000-8000-000000000101";
const d = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const state = vi.hoisted(() => ({ path: "", accept: "", getDocument: vi.fn(), workspace: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-hub-path": state.path, accept: state.accept }) }));
vi.mock("next/navigation", () => ({
  redirect: (href: string) => { throw new Error("redirect:" + href); },
  usePathname: () => "/d/AZLzpFtsfY6fASNFZ4mrzQ",
  notFound: () => { throw new Error("notFound"); },
}));
vi.mock("@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/page", () => ({ default: () => null }));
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
  expect(state.getDocument).toHaveBeenCalledWith({ personalWorkspaceOnly: w }, d, { includeArchived: true, imageSizes: true });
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
    await expect(HomePage({ searchParams: Promise.resolve({ includeArchived: "true" }) })).rejects.toThrow("redirect:/w/" + w + "/home?includeArchived=true");
    await expect(open()).resolves.toBeDefined();
    const { personalDocumentParams } = await import("@/server/personal-routes");
    await expect(personalDocumentParams("AZLzpFtsfY6fASNFZ4mrzQ", false)).resolves.toEqual({
      workspaceId: w, sourceId: s, documentId: d,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("preserves validated reading state on the old edit bookmark even when scoped links are emitted", async () => {
  const { default: EditPage } = await import("@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/edit/page");
  const params = Promise.resolve({ workspaceId: w, sourceId: s, documentId: d });
  const searchParams = Promise.resolve({ includeArchived: "true", revision: "4", graph: "2", thread: d, bad: "x" });
  await expect(EditPage({ params, searchParams })).rejects.toThrow(
    `redirect:/w/${w}/knowledge/${s}/${d}?includeArchived=true&revision=4&graph=2&thread=${d}`,
  );
  const malformed = Promise.resolve({ revision: ["1", "2"], thread: "invalid", graph: "0", returnTo: "//foreign" });
  await expect(EditPage({ params, searchParams: malformed })).rejects.toThrow(
    new RegExp(`^redirect:/w/${w}/knowledge/${s}/${d}$`),
  );
});

it("marks a personal alias current when a workspace or rollback deployment emits scoped links", async () => {
  const { currentness } = await import("@/components/shell/knowledge-destinations");
  expect(currentness("/graph", { href: `/w/${w}/graph` })).toBe("page");
  expect(currentness("/inbox", { href: `/w/${w}/inbox` })).toBe("page");
  expect(currentness("/sources/abc", { href: `/w/${w}/sources` })).toBe("location");
  expect(currentness("/shares/abc", { href: `/w/${w}/shares` })).toBe("location");
  expect(currentness("/tasks", { href: `/w/${w}/agents`, within: [`/w/${w}/tasks`] })).toBe("location");
  expect(currentness(`/w/${s}/graph`, { href: `/w/${w}/graph` })).toBeUndefined();
  expect(currentness("/tasks-extra", { href: `/w/${w}/tasks` })).toBeUndefined();
});

it("marks the open tab current in both address forms", async () => {
  const { isOpenPage } = await import("@/lib/hub-paths");
  expect(isOpenPage("/tasks", `/w/${w}/tasks`)).toBe(true);
  expect(isOpenPage(`/w/${w}/tasks`, `/w/${w}/tasks`)).toBe(true);
  expect(isOpenPage("/tasks", "/tasks")).toBe(true);
  expect(isOpenPage("/tasks/abc", `/w/${w}/tasks`)).toBe(false);
  expect(isOpenPage(`/w/${s}/tasks`, `/w/${w}/tasks`)).toBe(false);
});

it("forwards an old bookmark whose ids another tool upper-cased", async () => {
  const source = "0199f100-0000-7000-8000-000000000abc";
  state.getDocument.mockResolvedValue({ workspaceId: w, sourceId: source, documentId: d });
  state.path = `/w/${w}/knowledge/${source.toUpperCase()}/${d.toUpperCase()}?revision=2`;
  await expect(open()).rejects.toThrow("redirect:/d/AZLzpFtsfY6fASNFZ4mrzQ?revision=2");
});

// The tree Next builds for /d/<code>: loading.tsx sits between the segment's layout and its page.
const openNote = (code: string) => renderToReadableStream(
  <PersonalDocumentPane>
    <PersonalDocumentLayout params={Promise.resolve({ code })}>
      <Suspense fallback={<DocumentLoading />}>
        <PersonalDocumentPage params={Promise.resolve({ code })} searchParams={Promise.resolve({})} />
      </Suspense>
    </PersonalDocumentLayout>
  </PersonalDocumentPane>,
  { onError: () => undefined },
);

it("waits for a slow denial before the loading skeleton can flush a successful shell", async () => {
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ";
  state.getDocument.mockImplementation(async () => {
    await new Promise(resolve => setImmediate(resolve));
    throw new DomainError("WORKSPACE_ACCESS_DENIED", "denied");
  });
  await expect(openNote("AZLzpFtsfY6fASNFZ4mrzQ")).rejects.toThrow("notFound");
});

// Archived since its address was written down: only a lookup that shows archived documents finds it.
const archivedNote = (scope = { workspaceId: w, sourceId: s }) => state.getDocument.mockImplementation(async (_caller, _id, input: { includeArchived?: boolean }) => {
  if (!input.includeArchived) throw new DomainError("DOCUMENT_NOT_FOUND", "archived");
  return { ...scope, documentId: d };
});

it.each([
  ["", "?includeArchived=true"],
  ["?revision=2&graph=2&_rsc=1a2b", "?revision=2&graph=2&includeArchived=true"],
  ["?includeArchived=false&thread=" + d, "?includeArchived=true&thread=" + d],
  ["?includeArchived=true&includeArchived=true", "?includeArchived=true"],
])("opens an archived note's own address %j among archived ones, before the skeleton can flush", async (search, shown) => {
  archivedNote();
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ" + search;
  await expect(openNote("AZLzpFtsfY6fASNFZ4mrzQ")).rejects.toThrow(new RegExp("^redirect:/d/AZLzpFtsfY6fASNFZ4mrzQ" + shown.replace("?", "\\?") + "$"));
});

it("does so from the page too, when only the query changed and the layout is not rendered anew", async () => {
  archivedNote();
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ?_rsc=1a2b";
  await expect(PersonalDocumentPage({ params: Promise.resolve({ code: "AZLzpFtsfY6fASNFZ4mrzQ" }), searchParams: Promise.resolve({}) }).props.params)
    .rejects.toThrow(/^redirect:\/d\/AZLzpFtsfY6fASNFZ4mrzQ\?includeArchived=true$/);
});

it("hands the page over before it has settled the address, which the page then says is refused", async () => {
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    const page = PersonalDocumentPage({ params: Promise.resolve({ code: "AZLzpFtsfY6fASNFZ4mrzR" }), searchParams: Promise.resolve({}) });
    expect(page.type).toBe(KnowledgeDocumentPage);
    // React may draw the page in a later turn than this, and nobody has asked for the address until then.
    await new Promise(resolve => setImmediate(resolve));
    await expect(page.props.params).rejects.toThrow("notFound");
  } finally {
    process.off("unhandledRejection", unhandled);
  }
  expect(unhandled).not.toHaveBeenCalled();
});

it.each([
  ["the app itself, on a click or ahead of one", "*/*", true],
  ["the browser, whose page has its own order", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", false],
])("has the page's scripts here before its loading screen when it is asked for by %s", async (_who, accept, first) => {
  state.accept = accept;
  expect((await ScriptsFirst())?.type).toBe(first ? PageScripts : undefined);
});

it("puts them above the loading screen, where the page stays when only they come or go", async () => {
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ";
  const [first, page] = (await PersonalDocumentLayout({ params: Promise.resolve({ code: "AZLzpFtsfY6fASNFZ4mrzQ" }), children: "the page" })).props.children;
  expect(first.type).toBe(ScriptsFirst);
  expect(page).toBe("the page");
});

it("says nothing about an archived note of another workspace", async () => {
  archivedNote({ workspaceId: s, sourceId: s });
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ";
  await expect(openNote("AZLzpFtsfY6fASNFZ4mrzQ")).rejects.toThrow("notFound");
});

it("keeps a broken archived lookup distinct from denial", async () => {
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ";
  state.getDocument.mockImplementation(async (_caller, _id, input: { includeArchived?: boolean }) => {
    throw input.includeArchived ? new Error("connection error") : new DomainError("DOCUMENT_NOT_FOUND", "archived");
  });
  await expect(openNote("AZLzpFtsfY6fASNFZ4mrzQ")).rejects.toThrow("connection error");
});

it("sends an archived note's old bookmark on among archived ones, its scope still checked", async () => {
  archivedNote();
  state.path = `/w/${w}/knowledge/${s}/${d}?revision=2`;
  await expect(open()).rejects.toThrow(`redirect:/w/${w}/knowledge/${s}/${d}?revision=2&includeArchived=true`);
  archivedNote({ workspaceId: w, sourceId: w });
  await expect(open()).rejects.toThrow("notFound");
});

it.each([
  ["", false],
  ["?includeArchived=true", true],
  ["?revision=2&includeArchived=true", true],
  ["?includeArchived=false", false],
  ["?includeArchived=true&includeArchived=true", false],
])("checks access for the archive view the address %j asks for", async (search, includeArchived) => {
  state.path = "/d/AZLzpFtsfY6fASNFZ4mrzQ" + search;
  await PersonalDocumentLayout({ params: Promise.resolve({ code: "AZLzpFtsfY6fASNFZ4mrzQ" }), children: null });
  expect(state.getDocument).toHaveBeenCalledExactlyOnceWith({ personalWorkspaceOnly: w }, d, { includeArchived, imageSizes: true });
});
