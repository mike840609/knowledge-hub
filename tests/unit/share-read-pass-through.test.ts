import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ readShared: vi.fn(), readSharedTarget: vi.fn() }));
vi.mock("@/server/composition", () => ({ shareReadService: () => ({ readShared: mocks.readShared, readSharedTarget: mocks.readSharedTarget }) }));

import { getShared, getSharedForViewer, isSharedAvailable, sharedOpenTarget } from "@/server/share-read";
import { generateMetadata } from "@/app/s/[token]/page";
import { DatabaseBusyError } from "@/shared/domain/errors";
import { ShareLinkNotFoundError } from "@/modules/knowledge/domain/document-share-link";

const token = "6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f";
const documentId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
afterEach(() => vi.clearAllMocks());

describe("the shared page counts a view, the pass-through to the Hub does not", () => {
  it("the page's read counts a view", async () => {
    mocks.readShared.mockResolvedValue({ kind: "DOCUMENT", title: "T" });
    await getShared(token);
    expect(mocks.readShared).toHaveBeenCalledWith(token, { documentId: undefined, recordView: true, viewerId: null });
  });

  it("a folder page's read passes the document it navigates to, and counts a view", async () => {
    mocks.readShared.mockResolvedValue({ kind: "FOLDER" });
    await getShared(token, documentId);
    expect(mocks.readShared).toHaveBeenCalledWith(token, { documentId, recordView: true, viewerId: null });
  });

  it("every unusable link or document reads as null", async () => {
    mocks.readShared.mockRejectedValue(new ShareLinkNotFoundError());
    await expect(getShared(token, documentId)).resolves.toBeNull();
  });

  it("the pass-through judges the link without counting, and says whether it opens", async () => {
    mocks.readShared.mockResolvedValueOnce({ kind: "DOCUMENT", title: "T" }).mockRejectedValueOnce(new ShareLinkNotFoundError());
    await expect(isSharedAvailable(token)).resolves.toBe(true);
    await expect(isSharedAvailable(token, documentId)).resolves.toBe(false);
    expect(mocks.readShared.mock.calls).toEqual([[token, { documentId: undefined, recordView: false, viewerId: null }], [token, { documentId, recordView: false, viewerId: null }]]);
  });

  it("/s/:token/open judges the link once and returns the destination", async () => {
    mocks.readSharedTarget.mockResolvedValue({ kind: "FOLDER", documentId });
    await expect(sharedOpenTarget(token, documentId)).resolves.toEqual({ kind: "FOLDER", documentId });
    expect(mocks.readSharedTarget).toHaveBeenCalledTimes(1);
    expect(mocks.readSharedTarget).toHaveBeenCalledWith(token, { documentId, viewerId: null });
  });

  it("a signed-in reader's read carries their id, for a NAMED link to judge, and counts a view", async () => {
    const viewerId = "0192f3a4-5b6c-7d8e-9f01-23456789abce";
    mocks.readShared.mockResolvedValue({ kind: "DOCUMENT", title: "T", audience: "NAMED" });
    await getSharedForViewer(token, viewerId, documentId);
    expect(mocks.readShared).toHaveBeenCalledWith(token, { documentId, recordView: true, viewerId });
    mocks.readShared.mockRejectedValue(new ShareLinkNotFoundError());
    await expect(getSharedForViewer(token, viewerId)).resolves.toBeNull();
  });

  it("/s/:token/open carries a signed-in reader's id when it has one", async () => {
    const viewerId = "0192f3a4-5b6c-7d8e-9f01-23456789abce";
    mocks.readSharedTarget.mockResolvedValue({ kind: "DOCUMENT", documentId, audience: "NAMED" });
    await expect(sharedOpenTarget(token, undefined, viewerId)).resolves.toEqual({ kind: "DOCUMENT", documentId, audience: "NAMED" });
    expect(mocks.readSharedTarget).toHaveBeenCalledWith(token, { documentId: undefined, viewerId });
    mocks.readSharedTarget.mockRejectedValue(new ShareLinkNotFoundError());
    await expect(sharedOpenTarget(token, undefined, viewerId)).resolves.toBeNull();
  });

  it("a document link's open target is its own document", async () => {
    mocks.readSharedTarget.mockResolvedValue({ kind: "DOCUMENT", documentId });
    await expect(sharedOpenTarget(token)).resolves.toEqual({ kind: "DOCUMENT", documentId });
    expect(mocks.readSharedTarget).toHaveBeenCalledTimes(1);
  });

  it("/s/:token/open passes through, never reading the page's counted projection", () => {
    const page = readFileSync("src/app/s/[token]/open/page.tsx", "utf8");
    expect(page).toMatch(/sharedOpenTarget\(token, requested\)/);
    expect(page).not.toMatch(/getShared\b/);
    expect(page).not.toMatch(/isSharedAvailable\b/);
  });
});

describe("an outage is not a dead link (2026-12-28-ui-review-third-round-design.md, part 1)", () => {
  // A minute passes between cases: what one learned of the database is not what the next one finds.
  let now = Date.now();
  const later = () => vi.setSystemTime(now += 60_000);
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); later(); });
  afterEach(() => { later(); vi.useRealTimers(); vi.restoreAllMocks(); });
  const noConnection = () => Object.assign(new Error(`pool failed to retrieve a connection, parameters:['${token}']`), { code: "ER_GET_CONNECTION_TIMEOUT", errno: 45028 });
  const outages = [noConnection(), new DatabaseBusyError(), Object.assign(new Error("refused"), { code: "ECONNREFUSED" })];

  it("is thrown, without the driver's words, when no connection could be had", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [index, outage] of outages.entries()) {
      mocks.readShared.mockRejectedValue(outage);
      mocks.readSharedTarget.mockRejectedValue(outage);
      const thrown = await getShared(`${token}-${index}`).then(() => null, (error: Error) => error);
      expect(thrown?.name).toBe("SharedUnavailableError");
      expect(`${thrown?.message}${thrown?.stack}`).not.toContain("parameters");
      expect(thrown?.cause).toBeUndefined();
      later();
      await expect(sharedOpenTarget(token)).rejects.toThrow("temporarily unavailable");
      later();
    }
  });

  it("is waited for once: Next renders the page again to show the error, and finding no connection takes 35 s", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.readShared.mockRejectedValue(noConnection());
    await expect(getShared(token)).rejects.toThrow("temporarily unavailable");
    await expect(getShared(token)).rejects.toThrow("temporarily unavailable");
    await expect(sharedOpenTarget(token)).rejects.toThrow("temporarily unavailable");
    expect(mocks.readShared).toHaveBeenCalledTimes(1);
    expect(mocks.readSharedTarget).not.toHaveBeenCalled();
    later();
    mocks.readShared.mockResolvedValue({ kind: "DOCUMENT", title: "T" });
    await expect(getShared(token)).resolves.toMatchObject({ title: "T" });
  });

  it("leaves every failure behind a link that exists as the one not-available state", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const failure of [new Error("Document current revision is missing."), Object.assign(new Error("lost"), { code: "ECONNRESET" })]) {
      mocks.readShared.mockRejectedValue(failure);
      mocks.readSharedTarget.mockRejectedValue(failure);
      await expect(getShared(token)).resolves.toBeNull();
      await expect(sharedOpenTarget(token)).resolves.toBeNull();
    }
  });

  it("is named in the tab as what it is", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.readShared.mockRejectedValue(noConnection());
    expect((await generateMetadata({ params: Promise.resolve({ token }) })).title).toBe("Temporarily unavailable");
    later();
    mocks.readShared.mockRejectedValue(new ShareLinkNotFoundError());
    expect((await generateMetadata({ params: Promise.resolve({ token }) })).title).toBe("Link not available");
  });
});
