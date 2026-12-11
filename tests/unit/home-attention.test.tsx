import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NeedsYouQueue, type HomeNotice } from "@/components/knowledge/home-attention";
import type { FreshnessReminder } from "@/modules/personal/application/knowledge-freshness";

const reminder = (status: FreshnessReminder["status"], sourceId = "s1"): FreshnessReminder => ({ sourceId, sourceName: `Folder ${sourceId}`, status, previewId: status === "pending" ? "p1" : null, lastImportedAt: null });
const notice = { id: "n1", workspaceId: "ws", sourceId: "s", documentId: "d", threadId: "t1", commentId: "c1", documentTitle: "Plan", authorName: "Ana", excerpt: "Looks good", createdAt: "2026-10-18T00:00:00.000Z", readAt: null, threadStatus: "OPEN" } as unknown as HomeNotice;
const proposal = { ...notice, id: "p1", kind: "PROPOSAL_REQUEST", proposalStatus: "PENDING", linkAvailable: true, shareLinkId: "l1", proposalId: "pr1", personName: "Priya", targetKind: "DOCUMENT", threadId: "", excerpt: "" } as unknown as HomeNotice;

const render = (over: Partial<React.ComponentProps<typeof NeedsYouQueue>> = {}) =>
  renderToStaticMarkup(<NeedsYouQueue workspaceId="ws" notices={[notice]} noticesTotal={1} reminders={[]} {...over} />);

describe("NeedsYouQueue", () => {
  it("renders nothing when nothing needs the user", () => {
    expect(render({ notices: [], noticesTotal: 0 })).toBe("");
  });

  it("names the queue, counts badge-equal, and links the reminder group to all updates", () => {
    const html = render({ reminders: [reminder("old")] });
    expect(html).toContain('aria-labelledby="home-needs-you"');
    expect(html).toContain('href="/w/ws/updates"');
    expect(html).toContain("View all updates");
    expect(html).toContain("Open Inbox");
  });

  it("puts a failed import above the notice rows", () => {
    const html = render({ reminders: [reminder("failed"), reminder("old", "s2")] });
    expect(html.indexOf("Import failed")).toBeGreaterThan(-1);
    expect(html.indexOf("Import failed")).toBeLessThan(html.indexOf("Plan"));
  });

  it("shows the server total and a numberless Show more", () => {
    const html = render({ noticesTotal: 42 });
    expect(html).toContain("> 42<");
    expect(html).toContain("Show more");
    expect(html).not.toMatch(/Show \d+ more/);
  });

  it("renders a decidable proposal with Approve and Decline naming the person", () => {
    const html = render({ notices: [proposal] });
    expect(html).toContain('aria-label="Approve adding Priya"');
    expect(html).toContain('aria-label="Decline adding Priya"');
    expect(html).toContain("wants to add Priya");
  });

  it("links a proposal the owner cannot decide here to the Inbox", () => {
    const pending = { ...proposal, kind: "PROPOSAL_PENDING", proposalStatus: undefined, shareLinkId: undefined, proposalId: undefined } as unknown as HomeNotice;
    const html = render({ notices: [pending] });
    // The row itself is the link (the header's Open Inbox alone does not count).
    expect(html).toMatch(/<a[^>]*href="\/w\/ws\/inbox"[^>]*>[\s\S]*?Ana mentioned you/);
    expect(html).not.toContain('aria-label="Approve adding');
  });

  it("keeps a failed import in warning tokens, not the accent", () => {
    const html = render({ reminders: [reminder("failed")] });
    expect(html).toContain("Import failed · Retry import");
    expect(html).toContain("text-kh-warning");
  });

  it("sends several reminders to the sources list", () => {
    const html = render({ reminders: [reminder("old", "a"), reminder("never", "b")] });
    expect(html).toContain("2 sources need attention");
    expect(html).toContain('href="/w/ws/sources"');
  });

  it("lists a discussion row linking to its thread at the two-line tier", () => {
    const html = render();
    expect(html).toContain('href="/w/ws/knowledge/s/d?thread=t1"');
    expect(html).toContain("Ana: Looks good");
    expect(html).toContain("min-h-11");
  });
});

// Launcher audit (WCAG 2.5.8, target size): section links use the shared control contract.
describe("the queue footer link's target", () => {
  it("is at least 32px tall", () => {
    expect(render({ reminders: [reminder("old")] })).toMatch(/<a[^>]*class="[^"]*min-h-8[^"]*"[^>]*>View all updates</);
  });
});
