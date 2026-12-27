import { expect, it, vi } from "vitest";
import { sharePlatformDestination } from "@/server/share-platform-destination";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import { DomainError } from "@/shared/domain/errors";
const caller = {} as CallerContext;
/** The Hub's own reader of the link, on the document and the discussion the page showed. */
const reader = "/w/personal/shares/tok?d=doc";
it("opens the original document only after normal access checks", async () => {
  const getDocument = vi.fn().mockResolvedValue({ workspaceId: "team", sourceId: "source", documentId: "doc" });
  expect(await sharePlatformDestination(caller, "doc", reader, { getDocument })).toBe("/w/team/knowledge/source/doc");
  expect(getDocument).toHaveBeenCalledWith(caller, "doc");
});
it.each(["WORKSPACE_ACCESS_DENIED", "DOCUMENT_NOT_FOUND", "SOURCE_NOT_FOUND", "INSUFFICIENT_WORKSPACE_CAPABILITY"])("keeps a reader without access to the document on what they were reading, in the Hub's share reader, on %s", async code => {
  expect(await sharePlatformDestination(caller, "doc", reader, { getDocument: vi.fn().mockRejectedValue(new DomainError(code, "Denied")) })).toBe(reader);
});
it("does not hide database failures as missing access", async () => {
  await expect(sharePlatformDestination(caller, "doc", reader, { getDocument: vi.fn().mockRejectedValue(new Error("database unavailable")) })).rejects.toThrow("database unavailable");
});

it("opens the thread on the document itself; the share reader's address already carries it", async () => {
  const thread = "0192f3a4-5b6c-7d8e-9f01-abcdef012345";
  const getDocument = vi.fn()
    .mockResolvedValueOnce({ workspaceId: "ws", sourceId: "source", documentId: "doc" })
    .mockRejectedValueOnce(new DomainError("WORKSPACE_ACCESS_DENIED", "Denied"));
  expect(await sharePlatformDestination(caller, "doc", `${reader}&thread=${thread}`, { getDocument }, thread))
    .toBe(`/w/ws/knowledge/source/doc?thread=${thread}`);
  expect(await sharePlatformDestination(caller, "doc", `${reader}&thread=${thread}`, { getDocument }, thread))
    .toBe(`${reader}&thread=${thread}`);
});
