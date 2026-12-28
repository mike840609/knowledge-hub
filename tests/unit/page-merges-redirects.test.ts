import { beforeEach, describe, expect, it, vi } from "vitest";

/** 2026-12-24-page-merges-design.md §2, §3: the merged pages' old addresses land on the rows they used to show. */
const redirected = vi.hoisted(() => ({ to: "" }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { redirected.to = to; throw new Error("NEXT_REDIRECT"); } }));

import ProfileSyncRedirect from "@/app/w/[workspaceId]/profile/sync/page";
import SourceHealthRedirect from "@/app/w/[workspaceId]/sources/health/page";
import SourceHealthSectionRedirect from "@/app/w/[workspaceId]/sources/[sourceId]/health/page";
import LinkCheckPage from "@/app/w/[workspaceId]/link-check/page";
import KnowledgePage from "@/app/w/[workspaceId]/knowledge/page";

const params = Promise.resolve({ workspaceId: "ws" });
async function landing(run: () => Promise<unknown>) {
  await expect(run()).rejects.toThrow("NEXT_REDIRECT");
  return redirected.to;
}
beforeEach(() => { redirected.to = ""; });

describe("Insights' folder lists", () => {
  it("send each of the four filters to the same Sources filter", async () => {
    for (const filter of ["folders", "successful", "failed", "pending"]) {
      expect(await landing(() => ProfileSyncRedirect({ params, searchParams: Promise.resolve({ filter }) }))).toBe(`/w/ws/sources?sync=${filter}`);
    }
  });

  it("treat a missing filter as the list it used to open, Synced folders", async () => {
    expect(await landing(() => ProfileSyncRedirect({ params, searchParams: Promise.resolve({}) }))).toBe("/w/ws/sources?sync=folders");
  });

  it("send an unknown or repeated filter to Sources unfiltered, never echoing it", async () => {
    for (const filter of ["archived", "pending&x=1", ["failed", "pending"]]) {
      expect(await landing(() => ProfileSyncRedirect({ params, searchParams: Promise.resolve({ filter }) }))).toBe("/w/ws/sources");
    }
  });
});

// 2026-12-27-page-homes-design.md §3
it("Knowledge leads Home, not to the first document by name", async () => {
  expect(await landing(() => KnowledgePage({ params }))).toBe("/w/ws/home");
});

describe("Source health and Link check", () => {
  it("land on Sources' synced folders, each a click from its own health page", async () => {
    expect(await landing(() => SourceHealthRedirect({ params }))).toBe("/w/ws/sources?sync=folders");
  });

  it("go straight there from /link-check, not through /sources/health", async () => {
    expect(await landing(() => LinkCheckPage({ params }))).toBe("/w/ws/sources?sync=folders");
  });
});

describe("A Source's own health page", () => {
  const source = Promise.resolve({ workspaceId: "ws", sourceId: "s1" });
  const open = (after?: string | string[]) => landing(() => SourceHealthSectionRedirect({ params: source, searchParams: Promise.resolve({ after }) }));
  it("lands on the section, at the same place in the list", async () => {
    expect(await open()).toBe("/w/ws/sources/s1#source-health");
    expect(await open("link:doc:00000003")).toBe("/w/ws/sources/s1?after=link%3Adoc%3A00000003#source-health");
    expect(await open(["a", "b"])).toBe("/w/ws/sources/s1#source-health");
  });
});
