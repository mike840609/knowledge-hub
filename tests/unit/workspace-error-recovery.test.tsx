// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import WorkspaceError from "@/app/w/[workspaceId]/error";
const refresh = vi.hoisted(() => vi.fn());
const at = vi.hoisted(() => ({ pathname: "/w/team-workspace/sources" }));
vi.mock("next/navigation", () => ({ useParams: () => ({ workspaceId: "team-workspace" }), useRouter: () => ({ refresh }), usePathname: () => at.pathname }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
it("lets the reader retry or leave a failed page within the current workspace", async () => {
  const reset = vi.fn(), host = document.createElement("div");
  document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<WorkspaceError error={new Error("private server details")} reset={reset} />));
    expect(host.textContent).toContain("Check your connection");
    expect(host.textContent).not.toContain("private server details");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/w/team-workspace/home");
    await act(async () => host.querySelector("button")!.click());
    expect(refresh).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
    // Home failed: a link to Home would lead back here.
    at.pathname = "/w/team-workspace/home";
    await act(async () => root.render(<WorkspaceError error={new Error("again")} reset={reset} />));
    expect(host.querySelector("a")).toBeNull();
    expect(host.querySelector("button")).not.toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
