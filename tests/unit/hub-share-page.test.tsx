import { urlCode } from "../fixtures/url";
import { isValidElement, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The Hub's share reader, `/w/<ws>/shares/<token>` (named-recipient share spec, "Where a NAMED share
 * is read"): the caller's own shell only, judged as `/s/<token>` is, one counted read per visit, and
 * the recipient's Inbox entry cleared.
 */
const fixture = vi.hoisted(() => ({ read: vi.fn(), markEventRead: vi.fn(), mine: "mine", path: "" }));
vi.mock("@/server/share-read", () => ({ getSharedForViewer: fixture.read }));
vi.mock("@/server/composition", () => ({
  applicationServices: () => ({
    establishTrustedCaller: async () => ({ caller: { identity: { id: "reader" } }, personalWorkspace: { id: fixture.mine } }),
    reviews: { markEventRead: fixture.markEventRead },
  }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-hub-path": fixture.path }) }));
vi.mock("next/navigation", () => ({
  redirect: (destination: string) => { throw new Error(`redirect:${destination}`); },
  notFound: () => { throw new Error("notFound"); },
}));
import HubSharePage, { generateMetadata } from "@/app/w/[workspaceId]/shares/[token]/page";
import { SharedFolderPage } from "@/app/s/[token]/shared-folder-page";
import { SharedReading } from "@/components/knowledge/shared-reading";
import { SharedDownloadButton } from "@/components/knowledge/shared-download-button";
import { SaveShareButton } from "@/components/knowledge/save-share-button";

const inFolder = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const props = (workspaceId = "mine", d?: string) => ({ params: Promise.resolve({ workspaceId, token: "tok" }), searchParams: Promise.resolve(d === undefined ? {} : { d }) });
const documentView = { kind: "DOCUMENT", revisionId: "rev", title: "Named title", markdown: "Body", metadata: {}, pageIcon: null, sharedByName: "Owner", updatedAt: new Date(0), expiresAt: null, audience: "NAMED", linkId: "link-1" };
const folderView = { kind: "FOLDER", rootName: "Folder", tree: [], sharedByName: "Owner", expiresAt: null, audience: "NAMED", linkId: "link-2",
  document: { ...documentView, documentId: inFolder, path: [], links: [] } };

/** Every element in a rendered tree, so a test can find the one it asks about. */
function elements(node: unknown): ReactElement[] {
  if (!isValidElement(node)) return [];
  const { children, actions } = node.props as { children?: unknown; actions?: unknown };
  return [node, ...(Array.isArray(children) ? children : [children]).flatMap(elements), ...elements(actions)];
}

beforeEach(() => {
  fixture.read.mockReset().mockResolvedValue(documentView);
  fixture.markEventRead.mockReset().mockResolvedValue(undefined);
});

describe("/w/:ws/shares/:token", () => {
  it("reads the share as the signed-in reader and draws it with its review panel", async () => {
    const page = await HubSharePage(props());
    expect(fixture.read).toHaveBeenCalledWith("tok", "reader", undefined);
    const panel = elements(page).find((element) => (element.props as { token?: string }).token === "tok");
    expect(panel?.props).toMatchObject({ token: "tok", revisionId: "rev", markdown: "Body", signInHref: "/w/mine/shares/tok" });
  });

  it("clears the reader's Inbox entry for the link", async () => {
    await HubSharePage(props());
    expect(fixture.markEventRead).toHaveBeenCalledWith({ identity: { id: "reader" } }, "shared:link-1");
  });

  it("still opens when the Inbox entry cannot be cleared", async () => {
    fixture.markEventRead.mockRejectedValue(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(HubSharePage(props())).resolves.toBeTruthy();
    warn.mockRestore();
  });

  it("marks nothing for a read that names no link", async () => {
    fixture.read.mockResolvedValue({ ...documentView, audience: "LINK", linkId: undefined });
    await HubSharePage(props());
    expect(fixture.markEventRead).not.toHaveBeenCalled();
  });

  it("is not available when the share does not open for this reader", async () => {
    fixture.read.mockResolvedValue(null);
    await expect(HubSharePage(props())).rejects.toThrow("notFound");
    expect(fixture.markEventRead).not.toHaveBeenCalled();
    expect(await generateMetadata(props())).toMatchObject({ title: "Link not available" });
  });

  it("titles the page only from a read that opened", async () => {
    expect(await generateMetadata(props())).toMatchObject({ title: "Named title", robots: { index: false, follow: false } });
  });

  it("sends a reader on another Workspace's path to their own, reading nothing", async () => {
    await expect(HubSharePage(props("someone-else"))).rejects.toThrow("redirect:/w/mine/shares/tok");
    await expect(HubSharePage(props("someone-else", inFolder))).rejects.toThrow(`redirect:/w/mine/shares/tok?d=${inFolder}`);
    expect(fixture.read).not.toHaveBeenCalled();
    expect(await generateMetadata(props("someone-else"))).toMatchObject({ title: "Link not available" });
  });

  it("refuses a malformed `?d=` before reading", async () => {
    await expect(HubSharePage(props("mine", "x"))).rejects.toThrow("notFound");
    expect(fixture.read).not.toHaveBeenCalled();
  });

  it("draws a folder through the folder page, its links kept inside the Hub reader", async () => {
    fixture.read.mockResolvedValue(folderView);
    const page = await HubSharePage(props("mine", inFolder));
    expect(fixture.read).toHaveBeenCalledWith("tok", "reader", inFolder);
    expect(isValidElement(page) && page.type).toBe(SharedFolderPage);
    expect((page as ReactElement).props).toMatchObject({ token: "tok", platformEntry: null, pagePath: "/w/mine/shares/tok", signInHref: `/w/mine/shares/tok?d=${urlCode(inFolder)}` });
    expect(fixture.markEventRead).toHaveBeenCalledWith({ identity: { id: "reader" } }, "shared:link-2");
  });

  it("keeps the named folder discussion when a reply requires reauthentication", async () => {
    fixture.read.mockResolvedValue(folderView);
    const thread = "0192f3a4-5b6c-7d8e-9f01-abcdef012345";
    const page = await HubSharePage({ ...props(), searchParams: Promise.resolve({ d: inFolder, thread }) });
    expect((page as ReactElement).props).toMatchObject({ signInHref: `/w/mine/shares/tok?d=${urlCode(inFolder)}&thread=${thread}` });
  });

  it.each(["NAMED", "LINK"] as const)("scopes %s images to the grant and the document actually shown", async audience => {
    fixture.read.mockResolvedValue({ ...documentView, audience });
    const document = await HubSharePage(props());
    const images = { token: "tok", named: audience === "NAMED" };
    expect(elements(document).find(element => element.type === SharedReading)?.props).toMatchObject({ sharedImages: images });
    for (const kind of ["FOLDER", "SOURCE"] as const) {
      const tree = SharedFolderPage({ token: "tok", shared: { ...folderView, kind, audience }, platformEntry: null, signInHref: "/" });
      expect(elements(tree).find(element => element.type === SharedReading)?.props).toMatchObject({
        sharedImages: { ...images, documentId: inFolder },
      });
    }
  });

  it("offers Download Markdown, and no Save, on a named document", async () => {
    const page = await HubSharePage(props());
    const buttons = elements(page).filter((element) => element.type === SharedDownloadButton);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props).toEqual({ title: "Named title", markdown: "Body", metadata: {} });
    expect(elements(page).some((element) => element.type === SaveShareButton)).toBe(false);
  });

  it("offers Download Markdown, and no Save, on a Hub folder page's document", () => {
    const page = SharedFolderPage({ token: "tok", shared: folderView as never, platformEntry: null, signInHref: "/" });
    const buttons = elements(page).filter((element) => element.type === SharedDownloadButton);
    expect(buttons).toHaveLength(1);
    expect(buttons[0].props).toEqual({ title: "Named title", markdown: "Body", metadata: {} });
    expect(elements(page).some((element) => element.type === SaveShareButton)).toBe(false);
  });

  it("offers Save on a link anyone may open, which its reader has nowhere else in the Hub", async () => {
    fixture.read.mockResolvedValue({ ...documentView, audience: "LINK", linkId: undefined });
    const save = elements(await HubSharePage(props())).filter((element) => element.type === SaveShareButton);
    expect(save.map((element) => element.props)).toEqual([{ token: "tok", signInHref: "/w/mine/shares/tok" }]);
    for (const document of [folderView.document, null]) {
      const page = SharedFolderPage({ token: "tok", shared: { ...folderView, document, audience: "LINK" } as never, platformEntry: null, signInHref: "/back" });
      expect(elements(page).filter((element) => element.type === SaveShareButton).map((element) => element.props)).toEqual([{ token: "tok", signInHref: "/back" }]);
      // Already in the Hub: nothing opens it there again.
      expect(elements(page).some((element) => element.type === "a")).toBe(false);
    }
  });

  it("offers no Download Markdown on an empty folder", () => {
    const page = SharedFolderPage({ token: "tok", shared: { ...folderView, document: null } as never, platformEntry: null, signInHref: "/" });
    expect(elements(page).some((element) => element.type === SharedDownloadButton)).toBe(false);
  });
});

it("does not count or mark a shared note read during an old personal URL redirect", async () => {
  const w = "0199f100-0000-7000-8000-000000000001";
  const token = "6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f";
  fixture.mine = w;
  fixture.path = `/w/${w}/shares/${token}`;
  try {
    const page = { params: Promise.resolve({ workspaceId: w, token }) };
    await generateMetadata(page);
    await expect(HubSharePage(page)).rejects.toThrow(`redirect:/shares/${urlCode(token)}`);
    expect(fixture.read).not.toHaveBeenCalled();
    expect(fixture.markEventRead).not.toHaveBeenCalled();
  } finally {
    fixture.path = "";
    fixture.mine = "mine";
  }
});
