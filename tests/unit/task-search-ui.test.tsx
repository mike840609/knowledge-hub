import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { parseTaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";
import { TaskSearchForm } from "@/components/task-knowledge/task-search-form";
import { TaskSearchResults } from "@/components/task-knowledge/task-search-results";

// The Archived filter navigates, so the results read the router (page-merges design §1).
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), usePathname: () => "/w/ws/tasks" }));

describe("Tasks-only compact search UI", () => {
  it("labels Codex in the agent filter and its active chip", () => {
    const query = parseTaskSearchQuery({ agent: "codex" });
    const html = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={query} />);
    expect(html).toContain('value="codex" selected="">Codex</option>');
    expect(html).toContain("Agent: Codex");
  });
  it("keeps a native accessible GET form and selected filter chips", () => {
    const query = parseTaskSearchQuery({ q: "安全", agent: "opencode", verification: "passed", archived: "1" });
    const html = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={query} />);
    expect(html).toContain('method="get"');
    expect(html).toContain('type="search"');
    expect(html).toContain('name="agent"');
    expect(html).toContain('name="verification"');
    expect(html).toContain('name="from"');
    expect(html).toContain('name="to"');
    expect(html).toContain("Clear all");
    expect(html).toContain("Search tasks");
    expect(html).toContain("kh-search-field");
    expect(html).toContain("kh-select"); // native form controls work without JS
    expect(html).toContain("border-kh-border-strong");
    expect(html).toContain("bg-kh-bg-selected"); // shared lavender chip
    expect(html).not.toContain("⌘K");
  });
  it("applies by itself, and marks a completed date in force without covering the results", () => {
    const html = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={parseTaskSearchQuery({ from: "2026-11-01", offset: "480" })} />);
    expect(html).not.toContain("Apply filters");
    expect(html).toContain("<noscript>");
    expect(html).toContain('Completed date<span class="sr-only">, applied</span>');
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    expect(html).toContain("UTC+08:00");
    const none = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={parseTaskSearchQuery({})} />);
    expect(none).toContain("<span>Completed date</span>");
  });

  it("keeps what was typed in the fields, as typed", () => {
    const typed = { q: "payroll ", agent: "", verification: "", from: "", to: "", offset: "" };
    const html = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={parseTaskSearchQuery({ q: "payroll " })} entered={typed} />);
    expect(html).toContain('value="payroll "');
    expect(html).toContain("Search: payroll<");
    const refused = "x".repeat(201);
    const error = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={parseTaskSearchQuery({})} entered={{ ...typed, q: refused }} error="Too long" />);
    expect(error).toContain(`value="${refused}"`);
  });

  it("safely ignores empty and whitespace terms when highlighting", () => {
    const query = { ...parseTaskSearchQuery({ q: "安全" }), terms: ["", "   ", "安全"] };
    const html = renderToStaticMarkup(
      <TaskSearchResults workspaceId="ws" query={query}
        items={[{
          taskResultId: "task-1", title: "安全 update", summary: "安全 review summary",
          agent: "opencode", completedAt: "2026-11-06T08:00:00Z",
          verificationStatus: "passed", latestRevisionNo: 1, bindingLabel: "laptop", bindingStatus: "ACTIVE",
        }]} nextCursor={null} hasTasksInLifecycle={true} />,
    );
    expect(html).toContain("<mark");
    expect(html).toContain("安全");
    expect(html).toContain("review summary");
    expect(html).not.toContain("<mark></mark>");
  });

  it("shows no chips when no criteria are selected", () => {
    const html = renderToStaticMarkup(<TaskSearchForm workspaceId="ws" query={parseTaskSearchQuery({})} />);
    expect(html).not.toContain("Clear all");
  });
  it("renders a compact two-line summary and truthful page count", () => {
    const html = renderToStaticMarkup(
      <TaskSearchResults workspaceId="ws" query={parseTaskSearchQuery({})}
        items={[{
          taskResultId: "task-1", title: "Fix Task Index", summary: "Safety and indexing details",
          agent: "opencode", completedAt: "2026-11-06T08:00:00Z",
          verificationStatus: "passed", latestRevisionNo: 2, bindingLabel: "laptop", bindingStatus: "ACTIVE",
        }]} nextCursor={null} hasTasksInLifecycle={true} />,
    );
    expect(html).toContain("Showing 1 task");
    // Archived is a filter beside the count, not a second tab strip under the Agents tabs.
    expect(html).not.toContain("kh-tab-list");
    expect(html).toMatch(/<label[^>]*><input type="checkbox"[^>]*\/>Archived<\/label>/);
    expect(html).toContain("data-list-row");
    expect(html).toContain('data-status-kind="success"');
    expect(html).toContain("Fix Task Index");
    expect(html).toContain("Safety and indexing details");
    expect(html).toContain("Agent-reported");
    expect(html).toContain("revision 2");
  });
  it("renders the server's preview without trimming its leading context again", () => {
    const html = renderToStaticMarkup(
      <TaskSearchResults workspaceId="ws" query={parseTaskSearchQuery({ q: "security" })}
        items={[{
          taskResultId: "task-1", title: "Security review", summary: "…Checked the security audit",
          agent: "opencode", completedAt: "2026-11-06T08:00:00Z",
          verificationStatus: "passed", latestRevisionNo: 1, bindingLabel: "laptop", bindingStatus: "ACTIVE",
        }]} nextCursor={null} hasTasksInLifecycle={true} />,
    );
    expect(html).toContain("Checked the");
    expect(html).toContain("<mark");
  });
  it("shows a retryable timeout instead of an incorrect empty-state claim", () => {
    const html = renderToStaticMarkup(
      <TaskSearchResults workspaceId="ws" query={parseTaskSearchQuery({q: "安全"})}
        items={[]} nextCursor={null} hasTasksInLifecycle={true}
        error="Task search timed out. Try again or narrow the filters." />,
    );
    expect(html).toContain("Task search timed out");
    expect(html).toContain("Retry");
    expect(html).not.toContain("No matching tasks");
  });

  it("distinguishes no matches from a genuinely empty My Space", () => {
    const query = parseTaskSearchQuery({ q: "none" });
    const props = { workspaceId: "ws", query, items: [], nextCursor: null };
    const noMatches = renderToStaticMarkup(<TaskSearchResults {...props} hasTasksInLifecycle={true} />);
    const neverExported = renderToStaticMarkup(<TaskSearchResults {...props} hasTasksInLifecycle={false} />);
    expect(noMatches).toContain("No matching tasks");
    expect(noMatches).toContain("Clear filters");
    expect(neverExported).toContain("No tasks yet");
    expect(neverExported).toContain("Set up task export");
  });
});


it.each([false, true])("keeps the search in the native lifecycle link, archived=%s", archived => {
  const query = parseTaskSearchQuery({ q: "payroll", ...(archived ? { archived: "1" } : {}) });
  const html = renderToStaticMarkup(<TaskSearchResults workspaceId="ws" query={query}
    items={[]} nextCursor={null} hasTasksInLifecycle={true} />);
  const fallback = html.match(/<noscript>.*?href="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&");
  expect(fallback).toContain("q=payroll");
  expect(fallback?.includes("archived=1")).toBe(!archived);
});
