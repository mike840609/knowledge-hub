import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SourceSyncFilterView } from "@/server/source-sync-filter";

/**
 * 2026-12-24-page-merges-design.md §2, §3: Sources reads `?sync=` in My Space only, hands the service's rows to the
 * list, and no longer leads to the Source health overview from its header.
 */
const state = vi.hoisted(() => ({ type: "PERSONAL" as "PERSONAL" | "TEAM", asked: [] as unknown[][], listProps: null as null | Record<string, unknown> }));
const VIEW: SourceSyncFilterView = { filter: "failed", label: "Last sync failed", sourceIds: ["s1"], newFolders: [] };
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/server/source-read", () => ({ getSourceListModel: async () => ({ workspace: { id: "ws", name: "My Space", type: state.type }, items: [{ source: { id: "s1" }, pendingPreviewId: "blocked" }] }) }));
vi.mock("@/server/source-sync-filter", () => ({ sourceSyncFilter: async (...args: unknown[]) => { state.asked.push(args); return args[1] === "pending" ? { ...VIEW, filter: "pending", pendingBySource: { s1: "eligible" } } : VIEW; } }));
vi.mock("@/server/composition", () => ({ applicationServices: () => ({ establishTrustedCaller: async () => ({ caller: {} }), personalPreferences: { get: async () => ({ value: null, version: 0 }) } }) }));
vi.mock("@/server/import-config", () => ({ importRuntimeConfig: () => ({ limits: { maxMarkdownFileBytes: 1, maxAssetFileBytes: 1, maxAssetTotalBytes: 1 } }) }));
vi.mock("@/components/sources/source-list", () => ({ SourceList: (props: Record<string, unknown>) => { state.listProps = props; return null; } }));
vi.mock("@/components/shell/page-header", () => ({ PageHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => <header><h1>{title}</h1>{actions}</header> }));
vi.mock("@/components/shell/workspace-import-link", () => ({ WorkspaceImportLink: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import WorkspaceSourcesPage from "@/app/w/[workspaceId]/sources/page";

const render = async (sync?: string) => renderToStaticMarkup(await WorkspaceSourcesPage({ params: Promise.resolve({ workspaceId: "ws" }), searchParams: Promise.resolve(sync === undefined ? {} : { sync }) }));
beforeEach(() => { state.type = "PERSONAL"; state.asked = []; state.listProps = null; });

describe("Sources and the freshness preference", () => {
  it("in My Space, hands the list the threshold Home counts with", async () => {
    await render();
    // No stored value: the same 30-day default Home falls back to.
    expect(state.listProps?.freshness).toMatchObject({ preference: { thresholdDays: 30, version: 0 }, now: expect.any(String) });
  });

  it("in a team workspace, hands it none", async () => {
    state.type = "TEAM";
    await render();
    expect(state.listProps?.freshness).toBeNull();
  });
});

describe("Sources and the sync filter", () => {
  it("in My Space, asks the service for the filter's rows and hands them to the list", async () => {
    await render("failed");
    expect(state.asked).toEqual([["ws", "failed"]]);
    expect(state.listProps?.syncFilter).toEqual(VIEW);
  });

  it("in a team workspace, ignores the parameter: no service call and no filter", async () => {
    state.type = "TEAM";
    await render("failed");
    expect(state.asked).toEqual([]);
    expect(state.listProps?.syncFilter).toBeNull();
  });

  it("no longer offers the Source health overview from its header, and keeps Import folder", async () => {
    const html = await render();
    expect(html).not.toContain("Check source health");
    expect(html).not.toContain("/sources/health");
    expect(html).toContain('href="/w/ws/sources/import"');
  });
});

it("links to the eligible preview the filter counted", async () => {
  await render("pending");
  expect(state.listProps?.items).toEqual([{ source: { id: "s1" }, pendingPreviewId: "eligible" }]);
});
