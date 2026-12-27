import { urlCode } from "../fixtures/url";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "Open in Knowledge Hub" from a shared page (folder share spec §4): the page asks the one read
 * projection where to go. A folder page passes the document being read as `?d=`; the service opens
 * it when it is still reachable, else the landing document, and hands that id to
 * `sharePlatformDestination`, which grants nothing, with where a reader without access to it goes
 * instead: the Hub's own reader of the link, on the same document (2026-12-27 UI review fixes §5).
 */
const fixture = vi.hoisted(() => ({
  target: vi.fn(),
  destination: vi.fn(),
}));
vi.mock("@/server/share-read", () => ({ sharedOpenTarget: fixture.target }));
vi.mock("@/server/share-platform-destination", () => ({ sharePlatformDestination: fixture.destination }));
vi.mock("@/server/composition", () => ({
  applicationServices: () => ({
    establishTrustedCaller: async () => ({ caller: { identity: { id: "reader" } }, personalWorkspace: { id: "personal" } }),
    unitOfWork: { run: async () => undefined },
    queries: {},
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (destination: string) => { throw new Error(`redirect:${destination}`); },
  notFound: () => { throw new Error("notFound"); },
}));
import OpenSharedDocument from "@/app/s/[token]/open/page";

const inFolder = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const landing = "0192f3a4-5b6c-7d8e-9f01-000000000001";
const open = (d?: string | string[]) => OpenSharedDocument({ params: Promise.resolve({ token: "tok" }), searchParams: Promise.resolve(d === undefined ? {} : { d }) });

beforeEach(() => {
  fixture.target.mockReset().mockResolvedValue({ kind: "FOLDER", documentId: landing });
  fixture.destination.mockReset().mockImplementation(async (_caller: unknown, documentId: string) => `/w/ws/knowledge/src/${documentId}`);
});

describe("/s/:token/open for a folder link", () => {
  it("opens the document being read when it is reachable through the link", async () => {
    fixture.target.mockResolvedValue({ kind: "FOLDER", documentId: inFolder });
    await expect(open(inFolder)).rejects.toThrow(`redirect:/w/ws/knowledge/src/${inFolder}`);
    expect(fixture.target).toHaveBeenCalledWith("tok", inFolder);
    expect(fixture.destination).toHaveBeenCalledWith({ identity: { id: "reader" } }, inFolder, `/w/personal/shares/tok?d=${urlCode(inFolder)}`, {}, undefined);
  });

  it("opens the landing document the one read chose when the requested one is no longer reachable", async () => {
    await expect(open(inFolder)).rejects.toThrow(`redirect:/w/ws/knowledge/src/${landing}`);
    expect(fixture.target).toHaveBeenCalledWith("tok", inFolder);
    expect(fixture.destination).toHaveBeenCalledWith({ identity: { id: "reader" } }, landing, `/w/personal/shares/tok?d=${urlCode(landing)}`, {}, undefined);
  });

  it("opens the landing document without `?d=`", async () => {
    await expect(open()).rejects.toThrow(`redirect:/w/ws/knowledge/src/${landing}`);
    expect(fixture.target).toHaveBeenCalledWith("tok", undefined);
  });

  it("opens a folder that holds no document in the Hub's share reader, which says so", async () => {
    fixture.target.mockResolvedValue({ kind: "FOLDER", documentId: null });
    await expect(open()).rejects.toThrow(/redirect:\/w\/personal\/shares\/tok$/);
    expect(fixture.destination).not.toHaveBeenCalled();
  });

  it.each(["x", "", inFolder.toUpperCase(), [inFolder, inFolder]])("refuses a malformed `?d=` %j as not available, before reading anything", async (d) => {
    await expect(open(d)).rejects.toThrow("notFound");
    expect(fixture.target).not.toHaveBeenCalled();
  });

  it("is not available when the link itself does not open", async () => {
    fixture.target.mockResolvedValue(null);
    await expect(open(inFolder)).rejects.toThrow("notFound");
    expect(fixture.destination).not.toHaveBeenCalled();
  });
});

describe("/s/:token/open for a document link", () => {
  it("opens its document exactly as before when there is no `?d=`", async () => {
    fixture.target.mockResolvedValue({ kind: "DOCUMENT", documentId: "linked-doc" });
    await expect(open()).rejects.toThrow("redirect:/w/ws/knowledge/src/linked-doc");
    expect(fixture.target.mock.calls).toEqual([["tok", undefined]]);
    // A document link's reader takes no `?d=`: it would be refused there.
    expect(fixture.destination).toHaveBeenCalledWith({ identity: { id: "reader" } }, "linked-doc", "/w/personal/shares/tok", {}, undefined);
  });

  it("refuses any `?d=`, even a well-formed one", async () => {
    fixture.target.mockResolvedValue(null);
    await expect(open(inFolder)).rejects.toThrow("notFound");
    expect(fixture.destination).not.toHaveBeenCalled();
  });
});

describe("/s/:token/open for a NAMED link", () => {
  it("judges a LINK once, without a viewer, as before", async () => {
    fixture.target.mockResolvedValue({ kind: "DOCUMENT", documentId: "linked-doc", audience: "LINK" });
    await expect(open()).rejects.toThrow("redirect:/w/ws/knowledge/src/linked-doc");
    expect(fixture.target.mock.calls).toEqual([["tok", undefined]]);
  });

  it("judges again with the signed-in reader, and opens a document in the Hub's share reader", async () => {
    fixture.target.mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: "DOCUMENT", documentId: "named-doc", audience: "NAMED" });
    await expect(open()).rejects.toThrow("redirect:/w/personal/shares/tok");
    expect(fixture.target.mock.calls).toEqual([["tok", undefined], ["tok", undefined, "reader"]]);
    expect(fixture.destination).not.toHaveBeenCalled();
  });

  it("carries a folder's document as `?d=`", async () => {
    fixture.target.mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: "FOLDER", documentId: inFolder, audience: "NAMED" });
    await expect(open(inFolder)).rejects.toThrow(`redirect:/w/personal/shares/tok?d=${urlCode(inFolder)}`);
    expect(fixture.target).toHaveBeenLastCalledWith("tok", inFolder, "reader");
  });

  it("carries a discussion to open as `?thread=`, after a folder's `?d=`", async () => {
    const thread = "0192f3a4-5b6c-7d8e-9f01-0000000000aa";
    fixture.target.mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: "FOLDER", documentId: inFolder, audience: "NAMED" });
    await expect(OpenSharedDocument({ params: Promise.resolve({ token: "tok" }), searchParams: Promise.resolve({ d: inFolder, thread }) })).rejects.toThrow(`redirect:/w/personal/shares/tok?d=${urlCode(inFolder)}&thread=${thread}`);
    fixture.target.mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: "DOCUMENT", documentId: "named-doc", audience: "NAMED" });
    await expect(OpenSharedDocument({ params: Promise.resolve({ token: "tok" }), searchParams: Promise.resolve({ thread }) })).rejects.toThrow(`redirect:/w/personal/shares/tok?thread=${thread}`);
    // A malformed one is dropped, not an error.
    fixture.target.mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: "DOCUMENT", documentId: "named-doc", audience: "NAMED" });
    await expect(OpenSharedDocument({ params: Promise.resolve({ token: "tok" }), searchParams: Promise.resolve({ thread: "<x>" }) })).rejects.toThrow(/redirect:\/w\/personal\/shares\/tok$/);
  });

  it("opens an empty named folder without `?d=`", async () => {
    fixture.target.mockResolvedValueOnce(null).mockResolvedValueOnce({ kind: "FOLDER", documentId: null, audience: "NAMED" });
    await expect(open()).rejects.toThrow("redirect:/w/personal/shares/tok");
  });

  it("is not available to a reader the link does not name", async () => {
    fixture.target.mockResolvedValue(null);
    await expect(open()).rejects.toThrow("notFound");
    expect(fixture.target.mock.calls).toEqual([["tok", undefined], ["tok", undefined, "reader"]]);
    expect(fixture.destination).not.toHaveBeenCalled();
  });
});

it("resolves the compact grant before judging an authenticated open", async () => {
  await expect(OpenSharedDocument({
    params: Promise.resolve({ token: "bxwsnkxeS4qdLjobLD1OXw" }),
    searchParams: Promise.resolve({ d: "AZLzpFtsfY6fASNFZ4mrzQ" }),
  })).rejects.toThrow(`redirect:/w/ws/knowledge/src/${landing}`);
  expect(fixture.target).toHaveBeenCalledWith("6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f", inFolder);
});

it("takes a public folder discussion to the ordinary document access check", async () => {
  const thread = "0192f3a4-5b6c-7d8e-9f01-0000000000aa";
  fixture.target.mockResolvedValue({ kind: "FOLDER", audience: "LINK", documentId: inFolder });
  await expect(OpenSharedDocument({
    params: Promise.resolve({ token: "tok" }), searchParams: Promise.resolve({ d: urlCode(inFolder), thread }),
  })).rejects.toThrow("redirect:");
  expect(fixture.destination).toHaveBeenCalledWith({ identity: { id: "reader" } }, inFolder, `/w/personal/shares/tok?d=${urlCode(inFolder)}&thread=${thread}`, {}, thread);
});

it.each(["LINK", "NAMED"])("leaves a discussion behind with the %s folder document it was on, when that one is not reachable any more", async (audience) => {
  const thread = "0192f3a4-5b6c-7d8e-9f01-0000000000aa";
  const reader = `/w/personal/shares/tok?d=${urlCode(landing)}`;
  fixture.target.mockResolvedValue({ kind: "FOLDER", audience, documentId: landing });
  fixture.destination.mockImplementation(async (_caller: unknown, _documentId: string, fallback: string) => fallback);
  await expect(OpenSharedDocument({
    params: Promise.resolve({ token: "tok" }), searchParams: Promise.resolve({ d: urlCode(inFolder), thread }),
  })).rejects.toThrow(new Error(`redirect:${reader}`));
});
