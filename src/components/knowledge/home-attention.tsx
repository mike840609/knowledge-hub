"use client";

import Link from "next/link";
import { useState } from "react";
import { canDecideProposal, isLinkEntry, isProposalEntry, notificationHref, notificationLabel, notificationLine, notificationTitle } from "./notification-href";
import type { ShareCommentNotificationView } from "@/modules/knowledge/domain/share-comment-event";
import type { FreshnessReminder } from "@/modules/personal/application/knowledge-freshness";
import { Timestamp } from "@/components/ui/timestamp";
import { Button } from "@/components/ui/button";
import { navigateListRows } from "@/lib/list-row-navigation";
import { governanceFailure, governanceRequest } from "@/components/workspaces/governance-error";

/** An unread notice as it crosses to the client: dates are ISO strings. */
export type HomeNotice = Omit<ShareCommentNotificationView, "createdAt" | "readAt"> & { createdAt: string; readAt: string | null };

const ORDER = ["failed", "pending", "never", "old"];

/** One summarized source-reminder row for a group (failed imports, or the rest). The queue renders at most two. */
function SourceReminder({ workspaceId, reminders }: { workspaceId: string; reminders: readonly FreshnessReminder[] }) {
  const first = [...reminders].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))[0];
  const failed = reminders.some(item => item.status === "failed");
  const href = reminders.length > 1 ? `/w/${workspaceId}/sources` : first.previewId ? `/w/${workspaceId}/sources/imports/${first.previewId}` : `/w/${workspaceId}/sources/${first.sourceId}/update`;
  const message = reminders.length > 1 ? `${reminders.length} sources need attention${failed ? " · Import failed" : ""} · Review sources` : first.status === "failed" ? "Import failed · Retry import" : first.status === "pending" ? "Awaiting Apply · Review preview" : "Check for folder updates";
  return <Link className={`kh-interactive-row kh-focus-ring flex min-h-11 flex-col justify-center rounded-md px-3 py-1.5 text-body-sm ${failed ? "text-kh-warning" : "text-kh-text"}`} href={href}>
    <span className="block font-medium">{message}</span>
    {reminders.length === 1 ? <span className="mt-0.5 block truncate text-caption text-kh-text-muted">{first.sourceName}</span> : null}
  </Link>;
}

const QUEUE_LINK = "kh-focus-ring inline-flex min-h-8 items-center rounded-md text-caption text-kh-link";

/**
 * Everything waiting on the reader, in one counted block: failed imports first, then unread notices
 * (proposals the owner can decide carry Approve/Decline here, as they do in the Inbox), then the
 * remaining source reminders. The header number is the badge-equal server total; the rows are the
 * first five until "Show more" fetches the rest. Renders nothing when nothing waits.
 */
export function NeedsYouQueue({ workspaceId, notices: initialNotices, noticesTotal: initialTotal, reminders }: {
  workspaceId: string;
  notices: readonly HomeNotice[];
  noticesTotal: number;
  reminders: readonly FreshnessReminder[];
}) {
  const [notices, setNotices] = useState<readonly HomeNotice[]>(initialNotices);
  const [total, setTotal] = useState(initialTotal);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!notices.length && !reminders.length && total === 0) return null;

  const failed = reminders.filter(item => item.status === "failed");
  const rest = reminders.filter(item => item.status !== "failed");

  // The owner decides a proposal from its notice, exactly as in the Inbox: the entry keeps the
  // decision in place (now read, so it leaves the badge count) until the next load.
  const decide = async (entry: HomeNotice, decision: "approve" | "decline") => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await governanceRequest(`/api/share-links/${entry.shareLinkId}/proposals/${entry.proposalId}/${decision}`, "POST");
      setNotices(previous => previous.map(item => item.id === entry.id
        ? { ...item, proposalStatus: decision === "approve" ? "APPROVED" : "DECLINED", readAt: item.readAt ?? new Date().toISOString() }
        : item));
      setTotal(previous => Math.max(0, previous - 1));
      window.dispatchEvent(new Event("kh:notification-changed"));
    } catch (cause) {
      setError(governanceFailure(cause).message);
    } finally {
      setBusy(false);
    }
  };

  const showMore = async () => {
    setError(null);
    try {
      const response = await fetch("/api/review-notifications/unread", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json() as { notifications: HomeNotice[] };
      setNotices(data.notifications);
      setExpanded(true);
    } catch {
      setError("Could not load every unread item. Open Inbox to see them all.");
    }
  };

  const noticeRow = (notice: HomeNotice) => {
    if (isProposalEntry(notice.kind)) {
      const label = notificationLabel(notice);
      const decidable = canDecideProposal(notice);
      const body = (
        <>
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-kh-primary" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium text-kh-text">{notificationTitle(notice)}</span>
            <span className="mt-0.5 block truncate text-caption text-kh-text-muted">{notificationLine(notice)}{label ? ` · ${label}` : ""}</span>
          </span>
          {decidable ? (
            <span className="flex shrink-0 items-center gap-2">
              <Button variant="secondary" size="sm" type="button" disabled={busy} aria-label={`Approve adding ${notice.personName ?? "someone"}`} onClick={() => void decide(notice, "approve")}>Approve</Button>
              <Button variant="ghost" size="sm" type="button" disabled={busy} aria-label={`Decline adding ${notice.personName ?? "someone"}`} onClick={() => void decide(notice, "decline")}>Decline</Button>
            </span>
          ) : (
            <span className="shrink-0 text-caption text-kh-text-muted"><Timestamp value={notice.createdAt} variant="relative" /></span>
          )}
        </>
      );
      // A proposal only the Inbox can settle still navigates there; the owner-decided row keeps its buttons.
      return decidable
        ? <li key={notice.id} className="flex min-h-11 items-center gap-3 rounded-md px-3 py-1.5">{body}</li>
        : <li key={notice.id}><Link data-list-row className="kh-interactive-row kh-focus-ring flex min-h-11 items-center gap-3 rounded-md px-3 py-1.5" href={`/w/${workspaceId}/inbox`}>{body}</Link></li>;
    }
    return (
      <li key={notice.id}>
        <Link data-list-row className="kh-interactive-row kh-focus-ring flex min-h-11 items-center gap-3 rounded-md px-3 py-1.5" href={notificationHref(notice) ?? `/w/${notice.workspaceId}/home`} prefetch={isLinkEntry(notice.kind) ? false : undefined}>
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-kh-primary" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium text-kh-text">{notificationTitle(notice)}</span>
            <span className="mt-0.5 block truncate text-caption text-kh-text-muted">{notificationLine(notice)}</span>
          </span>
          <span className="shrink-0 text-caption text-kh-text-muted"><Timestamp value={notice.createdAt} variant="relative" /></span>
        </Link>
      </li>
    );
  };

  return (
    <section aria-labelledby="home-needs-you" className="min-w-0 rounded-md border border-kh-border py-1">
      <div className="flex items-baseline justify-between gap-3 px-3 pb-1 pt-2">
        <h2 id="home-needs-you" className="text-caption font-medium text-kh-text-muted">
          Needs you{total ? <span className="ml-1.5 text-kh-selected-text"> {total}</span> : null}
        </h2>
        {total > 0 ? <Link className={QUEUE_LINK} href={`/w/${workspaceId}/inbox`}>Open Inbox</Link> : null}
      </div>
      {error ? <p role="alert" className="px-3 pb-1 text-caption text-kh-danger">{error}</p> : null}
      <ul aria-label="Items needing you" onKeyDown={navigateListRows} className="space-y-0.5">
        {failed.length ? <li><SourceReminder workspaceId={workspaceId} reminders={failed} /></li> : null}
        {notices.map(noticeRow)}
        {rest.length ? <li><SourceReminder workspaceId={workspaceId} reminders={rest} /></li> : null}
      </ul>
      {!expanded && total > notices.length ? (
        <Button variant="ghost" size="sm" className="mx-3 mt-1 text-kh-text-muted" aria-expanded={expanded} onClick={() => void showMore()}>Show more</Button>
      ) : null}
      {reminders.length ? (
        <div className="flex justify-end px-3 pb-1 pt-1">
          <Link className={QUEUE_LINK} href={`/w/${workspaceId}/updates`}>View all updates</Link>
        </div>
      ) : null}
    </section>
  );
}
