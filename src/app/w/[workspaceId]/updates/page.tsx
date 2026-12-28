import { workspacePath } from "@/lib/hub-paths";
import { Select } from "@/components/ui/select";
import { FilterToggle } from "@/components/ui/filter-toggle";
import { Button } from "@/components/ui/button";
import { applicationServices } from "@/server/composition";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFolderUpdates } from "@/server/sync-reading";
import { MarkUpdatesRead } from "@/components/knowledge/mark-updates-read";
import { UpdatesList } from "@/components/knowledge/updates-list";
import { SourcesHeader } from "@/components/sources/sources-header";
import { LiveSearch } from "@/components/search/live-search-submit";
export const metadata = { title: "Updates" };

export default async function UpdatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{
    source?: string;
    unread?: string;
    time?: string;
    run?: string;
  }>;
}) {
  const { workspaceId } = await params,
    q = await searchParams;
  const page = await getFolderUpdates(workspaceId, {
    sourceId: q.source,
    unreadOnly: q.unread === "true",
    limit: 20,
    cursor: q.time && q.run ? { completedAt: q.time, runId: q.run } : undefined,
  });
  if (!page) notFound();
  const services = applicationServices();
  const { caller } = await services.establishTrustedCaller();
  const sources = await services.queries.listSources(caller, workspaceId, {
    includeArchived: true,
  });
  // It clears every folder, so it is not offered beside one folder's updates.
  const newest = !q.source && page.runs.some((group) => group.changes.some((change) => change.unread)) ? page.runs[0].run.completedAt : null;
  const next = new URLSearchParams();
  if (q.source) next.set("source", q.source);
  if (q.unread) next.set("unread", q.unread);
  if (page.nextCursor) {
    next.set("time", page.nextCursor.completedAt);
    next.set("run", page.nextCursor.runId);
  }
  return (
    <div className="kh-page flex flex-col gap-5 pb-6">
      <div><SourcesHeader workspaceId={workspaceId} /></div>
      {/* Keyed by the query: a client navigation (Show all updates) must reset fields the reader changed,
          or the next live change would send their stale values again. */}
      <form key={`${q.source ?? ""}|${q.unread ?? ""}`} action={workspacePath(workspaceId, "/updates")} aria-label="Filter updates" className="flex flex-wrap items-center gap-2 border-b border-kh-border pb-2">
        <Select aria-label="Folder" name="source" defaultValue={q.source ?? ""} className="max-w-full sm:max-w-panel">
          <option value="">All folders</option>
          {sources
            .filter((source) => source.sourceType === "FOLDER_SYNC")
            .map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
        </Select>
        <FilterToggle name="unread" value="true" defaultChecked={q.unread === "true"}>Unread only</FilterToggle>
        <LiveSearch />
        <noscript>
          <Button type="submit" variant="secondary">Filter</Button>
        </noscript>
        {newest ? <div className="ml-auto flex items-center gap-2"><MarkUpdatesRead workspaceId={workspaceId} through={newest.toISOString()} /></div> : null}
      </form>
      <UpdatesList workspaceId={workspaceId} page={page} filters={{ sourceId: q.source, unreadOnly: q.unread === "true", paginated: Boolean(q.time && q.run) }} />
      {page.nextCursor ? (
        <Link
          className="text-kh-link"
          href={workspacePath(workspaceId, `/updates?${next}`)}
        >
          Older updates
        </Link>
      ) : null}
    </div>
  );
}
