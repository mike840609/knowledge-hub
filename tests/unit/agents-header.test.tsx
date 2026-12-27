// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsHeader } from "@/components/task-knowledge/agents-header";

/** 2026-12-24-page-merges-design.md §1: Agents and the pages it holds are one place, with tabs that are links (2026-12-27-page-homes-design.md §2). */
const nav = vi.hoisted(() => ({ pathname: "/w/ws/agents" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
vi.mock("next/link", async () => {
  const { createElement: h } = await import("react");
  return { default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => h("a", { href, ...rest }, children) };
});
let root: Root; let container: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const tabs = () => [...container.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Agents"] a')];

describe("the Agents header", () => {
  it("titles every page Agents, from My Space, with the page's description", async () => {
    await act(async () => root.render(<AgentsHeader workspaceId="ws" />));
    expect(container.querySelector("h1")?.textContent).toBe("Agents");
    expect(container.querySelector('nav[aria-label="Breadcrumb"] a')?.getAttribute("href")).toBe("/w/ws/home");
    expect(container.textContent).toContain("Let your AI agent search and read My Space");
  });

  it("offers Overview, Task results and Copy for Agent as links, never as role=tab", async () => {
    await act(async () => root.render(<AgentsHeader workspaceId="ws" />));
    expect(tabs().map(a => [a.textContent, a.getAttribute("href")])).toEqual([["Overview", "/w/ws/agents"], ["Task results", "/w/ws/tasks"], ["Copy for Agent", "/w/ws/agent-context"]]);
    expect(container.querySelector('[role="tab"]')).toBeNull();
  });

  it("marks the tab of the page showing, and only it", async () => {
    for (const [pathname, current] of [["/w/ws/agents", "Overview"], ["/w/ws/tasks", "Task results"], ["/w/ws/agent-context", "Copy for Agent"]]) {
      nav.pathname = pathname;
      await act(async () => root.render(<AgentsHeader workspaceId="ws" />));
      expect(tabs().filter(a => a.getAttribute("aria-current") === "page").map(a => a.textContent), pathname).toEqual([current]);
    }
  });

  it("carries the page's own actions", async () => {
    await act(async () => root.render(<AgentsHeader workspaceId="ws" actions={<button type="button">Set up export</button>} />));
    expect(container.textContent).toContain("Set up export");
  });
});
