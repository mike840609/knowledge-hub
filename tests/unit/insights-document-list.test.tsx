import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const state = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock("@/server/personal-profile", () => ({ personalProfileRequest: async () => ({ items: state.items, total: state.items.length, nextCursor: null }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); } }));

import ProfileArticlesPage from "@/app/w/[workspaceId]/profile/articles/page";

const document = (overrides = {}) => ({ documentId: "doc", sourceId: "src", title: "Launch plan", sourceName: "Notes", sourcePath: "plans/launch.md", archived: false, updatedAt: "2026-12-01T00:00:00.000Z", ...overrides });
const render = async () => renderToStaticMarkup(await ProfileArticlesPage({ params: Promise.resolve({ workspaceId: "ws" }), searchParams: Promise.resolve({}) }));

describe("an Insights document list", () => {
  beforeEach(() => { state.items = [document()]; });

  it("has Home's row: an icon, the title, where it is and when it was updated", async () => {
    const html = await render();
    const row = html.slice(html.indexOf("<li"), html.indexOf("</li>"));
    expect(row).toContain('href="/w/ws/knowledge/src/doc"');
    expect(row).toContain("<svg");
    expect(row).toContain("Launch plan");
    expect(row).toContain("Notes · plans/launch.md");
    expect(row).toContain('dateTime="2026-12-01T00:00:00.000Z"');
    expect(row).toContain('title="Updated ');
  });

  it("still marks an archived document and opens it as one", async () => {
    state.items = [document({ archived: true })];
    const html = await render();
    expect(html).toContain("Archived");
    expect(html).toContain('href="/w/ws/knowledge/src/doc?includeArchived=true"');
  });
});
