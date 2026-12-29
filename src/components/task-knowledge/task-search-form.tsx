import { workspacePath } from "@/lib/hub-paths";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { LiveSearchSubmit } from "@/components/search/live-search-submit";
import { filterChipClasses } from "@/components/ui/filter-chip";
import { FilterPanel } from "@/components/ui/filter-panel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { TaskSearchDateZone } from "./task-search-date-zone";
import { verificationLabel } from "./task-verification";
import type { TaskSearchQuery } from "@/modules/task-knowledge/domain/task-search-query";
import { TASK_AGENTS } from "@/modules/task-knowledge/domain/task-agents";
import { agentName } from "./agent-name";
import { taskSearchHref } from "./task-search-url";

/** The fields as the address gives them: what was typed, before the search tidies or refuses it. */
export type TaskSearchFields = Record<"q" | "agent" | "verification" | "from" | "to" | "offset", string>;

export function TaskSearchForm({
  workspaceId, query, entered, error,
}: { workspaceId: string; query: TaskSearchQuery; entered?: TaskSearchFields; error?: string | null }) {
  const base = workspacePath(workspaceId, "/tasks");
  const chips = [
    ...(query.q ? [{ key: "q" as const, label: `Search: ${query.q}` }] : []),
    ...(query.agent ? [{ key: "agent" as const, label: `Agent: ${agentName(query.agent)}` }] : []),
    ...(query.verification ? [{ key: "verification" as const, label: `Verification: ${verificationLabel(query.verification)}` }] : []),
    ...(query.from || query.to ? [{ key: "completed" as const, label: `Completed date: ${query.from || "Any"} – ${query.to || "Any"}` }] : []),
  ];
  const fields = entered ?? {
    q: query.q, agent: query.agent ?? "", verification: query.verification ?? "",
    from: query.from ?? "", to: query.to ?? "", offset: String(query.offsetMinutes),
  };
  const applied = { q: fields.q, agent: fields.agent, verification: fields.verification, from: fields.from, to: fields.to };
  const hasDate = Boolean(fields.from || fields.to);
  return (
    <section aria-label="Task search and filters" className="mb-4 space-y-3">
      <form method="get" action={base} role="search" className="space-y-3">
        {query.lifecycle === "ARCHIVED" ? <Input type="hidden" name="archived" value="1" /> : null}
        <div className="relative">
          <label htmlFor="task-search-q" className="sr-only">Search tasks</label>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-kh-text-muted" />
          <Input id="task-search-q" name="q" size="lg" type="search" defaultValue={fields.q} placeholder="Search tasks…" className="kh-search-field" />
        </div>
        <div className="relative flex flex-wrap items-center gap-2">
          <label htmlFor="task-search-agent" className="flex items-center gap-2 text-caption text-kh-text-muted">
            <span>Agent</span>
            <Select id="task-search-agent" name="agent" defaultValue={fields.agent} className="min-w-32">
              <option value="">All agents</option>
              {TASK_AGENTS.map((agent) => <option key={agent} value={agent}>{agentName(agent)}</option>)}
            </Select>
          </label>
          <label htmlFor="task-search-verification" className="flex items-center gap-2 text-caption text-kh-text-muted">
            <span>Verification</span>
            <Select id="task-search-verification" name="verification" defaultValue={fields.verification} className="min-w-36">
              <option value="">Any verification</option>
              <option value="passed">Passed</option>
              <option value="failed">Failed</option>
              <option value="not_run">Not run</option>
              <option value="not_applicable">Not applicable</option>
            </Select>
          </label>
          <FilterPanel label="Completed date" group="task-filters" state={hasDate ? "applied" : undefined}>
            <Label htmlFor="task-search-from">From
              <Input id="task-search-from" name="from" type="date" defaultValue={fields.from} className="mt-1 w-full" />
            </Label>
            <Label htmlFor="task-search-to">To
              <Input id="task-search-to" name="to" type="date" defaultValue={fields.to} className="mt-1 w-full" />
            </Label>
            <TaskSearchDateZone offsetMinutes={/^-?\d{1,3}$/.test(fields.offset) ? Number(fields.offset) : query.offsetMinutes} hasDate={hasDate} />
          </FilterPanel>
          <LiveSearchSubmit applied={applied} />
        </div>
      </form>
      {error ? <p role="alert" className="text-body text-kh-danger">{error}</p> : null}
      {chips.length ? (
        <div className="flex flex-wrap items-center gap-2" aria-label="Applied filters">
          {chips.map(({ key, label }) => (
            <Link key={key} href={taskSearchHref(base, query, { remove: key })}
              className={filterChipClasses}
              aria-label={`Remove ${label} filter`}><span className="truncate">{label}</span><X aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /></Link>
          ))}
          <Link className="kh-focus-ring rounded-md px-2 py-1 text-caption text-kh-link hover:underline" href={taskSearchHref(base, query, { clear: true })}>Clear all</Link>
        </div>
      ) : null}
    </section>
  );
}
