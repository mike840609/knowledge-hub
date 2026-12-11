// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NeedsYouQueue, type HomeNotice } from "@/components/knowledge/home-attention";

const governance = vi.hoisted(() => ({
  request: vi.fn(async () => {}),
  failure: (cause: unknown) => ({ message: cause instanceof Error ? cause.message : "Something went wrong." }),
}));
vi.mock("@/components/workspaces/governance-error", () => ({ governanceRequest: governance.request, governanceFailure: governance.failure }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const proposal = {
  id: "p1", workspaceId: "", sourceId: "", documentId: "", threadId: "", commentId: "",
  documentTitle: "Team guide", authorName: "Dana", excerpt: "", createdAt: "2026-10-18T00:00:00.000Z", readAt: null,
  threadStatus: "OPEN", kind: "PROPOSAL_REQUEST", proposalStatus: "PENDING", linkAvailable: true,
  shareLinkId: "link-1", proposalId: "pr1", personName: "Priya", targetKind: "DOCUMENT",
} as unknown as HomeNotice;
const notice = {
  id: "n1", workspaceId: "ws", sourceId: "s", documentId: "d", threadId: "t1", commentId: "c1",
  documentTitle: "Plan", authorName: "Ana", excerpt: "Looks good", createdAt: "2026-10-18T00:00:00.000Z", readAt: null, threadStatus: "OPEN",
} as unknown as HomeNotice;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  governance.request.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const buttons = (name: string) => [...host.querySelectorAll("button")].filter(b => b.textContent === name);
const mount = async (props: Partial<React.ComponentProps<typeof NeedsYouQueue>> = {}) => {
  await act(async () => root.render(<NeedsYouQueue workspaceId="ws" notices={[proposal]} noticesTotal={1} reminders={[]} {...props} />));
};

describe("NeedsYouQueue decisions", () => {
  it("decides a proposal once: same endpoint as the Inbox, decision stays in place, total drops, badge told", async () => {
    const changed = vi.fn();
    window.addEventListener("kh:notification-changed", changed);
    await mount();
    await act(async () => { buttons("Approve")[0].click(); });
    expect(governance.request).toHaveBeenCalledWith("/api/share-links/link-1/proposals/pr1/approve", "POST");
    expect(buttons("Approve")).toHaveLength(0);
    expect(buttons("Decline")).toHaveLength(0);
    expect(host.textContent).toContain("Approved");
    expect(host.querySelector("h2")?.textContent).toContain("Needs you");
    expect(host.querySelector("h2")?.textContent).not.toContain("1");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    window.removeEventListener("kh:notification-changed", changed);
  });

  it("a refused decision keeps the row undecided, shows the server message, and does not touch the badge", async () => {
    const changed = vi.fn();
    window.addEventListener("kh:notification-changed", changed);
    governance.request.mockRejectedValue(new Error("That proposal is gone."));
    await mount();
    await act(async () => { buttons("Decline")[0].click(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("That proposal is gone.");
    expect(buttons("Approve")).toHaveLength(1);
    expect(buttons("Approve")[0].disabled).toBe(false);
    expect(host.querySelector("h2")?.textContent).toContain("1");
    expect(changed).not.toHaveBeenCalled();
    window.removeEventListener("kh:notification-changed", changed);
  });

  it("Show more fetches the unread list once, replaces the rows, and removes itself", async () => {
    const extra = { ...notice, id: "n2", documentTitle: "Second plan" } as HomeNotice;
    const fetchSpy = vi.fn(async () => ({ ok: true, json: async () => ({ notifications: [proposal, extra] }) }));
    vi.stubGlobal("fetch", fetchSpy);
    await mount({ noticesTotal: 42 });
    await act(async () => { buttons("Show more")[0].click(); });
    expect(fetchSpy).toHaveBeenCalledWith("/api/review-notifications/unread", { cache: "no-store" });
    expect(host.textContent).toContain("Second plan");
    expect(buttons("Show more")).toHaveLength(0);
  });

  it("a failed Show more shows the recovery line and keeps the button", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await mount({ noticesTotal: 42 });
    await act(async () => { buttons("Show more")[0].click(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not load every unread item");
    expect(buttons("Show more")).toHaveLength(1);
  });
});
