// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 2026-12-24-page-merges-design.md §1: under the Agents tabs, Task results has one navigation. Active / Archived is a
 * filter on the list, a FilterToggle, in both the plain list and the search results; each state keeps its address.
 */
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/w/ws/tasks" }));

import { TaskList } from "@/components/task-knowledge/task-list";
import { TaskSearchResults } from "@/components/task-knowledge/task-search-results";
import { parseTaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  router.push.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const toggle = () => container.querySelector<HTMLInputElement>('label input[type="checkbox"]');
const label = () => toggle()?.closest("label")?.textContent?.trim();

describe("the plain Task results list", () => {
  it("has no second tab strip, only an Archived filter, off on the active list", async () => {
    await act(async () => root.render(<TaskList workspaceId="ws" archived={false} items={[]} nextCursor={null} />));
    expect(container.querySelector('nav[aria-label="Task lifecycle"]')).toBeNull();
    expect(container.querySelector(".kh-tab-list")).toBeNull();
    expect(label()).toBe("Archived");
    expect(toggle()?.checked).toBe(false);
  });

  it("goes to the archived list when turned on, and back when turned off", async () => {
    await act(async () => root.render(<TaskList workspaceId="ws" archived={false} items={[]} nextCursor={null} />));
    await act(async () => toggle()!.click());
    expect(toggle()?.checked).toBe(true);
    expect(router.push).toHaveBeenLastCalledWith("/w/ws/tasks?archived=1");

    await act(async () => root.render(<TaskList workspaceId="ws" archived items={[]} nextCursor={null} />));
    expect(toggle()?.checked).toBe(true);
    await act(async () => toggle()!.click());
    expect(router.push).toHaveBeenLastCalledWith("/w/ws/tasks");
  });

  it("follows the page it was rendered for, as after Back", async () => {
    await act(async () => root.render(<TaskList workspaceId="ws" archived items={[]} nextCursor={null} />));
    expect(toggle()?.checked).toBe(true);
    await act(async () => root.render(<TaskList workspaceId="ws" archived={false} items={[]} nextCursor={null} />));
    expect(toggle()?.checked).toBe(false);
  });
});

describe("the search results", () => {
  it("keep the query when the filter changes, and have no second tab strip", async () => {
    const query = parseTaskSearchQuery({ q: "payroll", agent: "claude-code" });
    await act(async () => root.render(<TaskSearchResults workspaceId="ws" query={query} items={[]} nextCursor={null} hasTasksInLifecycle error={null} />));
    expect(container.querySelector('nav[aria-label="Task lifecycle"]')).toBeNull();
    expect(toggle()?.checked).toBe(false);
    await act(async () => toggle()!.click());
    const href = router.push.mock.calls.at(-1)![0] as string;
    expect(href).toContain("archived=1");
    expect(href).toContain("q=payroll");
    expect(href).toContain("agent=claude-code");
  });
});
