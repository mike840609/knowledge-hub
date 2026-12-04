import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Timestamp } from "@/components/ui/timestamp";
import { agentName } from "./agent-name";
import type { TaskListItemView } from "./task-list";

/** The Agents page's left column: the latest Task Results, and the way to the rest. */
export function RecentTaskResults({ workspaceId, items }: { workspaceId: string; items: TaskListItemView[] }) {
  const base = `/w/${workspaceId}/tasks`;
  return (
    <section className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-title font-medium text-kh-text">Recent task results</h2>
        <Link href={base} aria-label="View all task results" className="kh-focus-ring inline-flex min-h-6 items-center gap-1 rounded-md text-caption text-kh-link">
          View all <ArrowRight size={12} aria-hidden="true" />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="border-t border-kh-border py-3 text-body text-kh-text-muted">
          No task results yet. Type <code className="font-mono text-body-sm">/hub-export</code> in your agent after it finishes a task.
        </p>
      ) : (
        <ul aria-label="Recent task results" className="divide-y divide-kh-border border-y border-kh-border">
          {items.map((item) => (
            <li key={item.taskResultId}>
              <Link href={`${base}/${item.taskResultId}`} className="kh-focus-ring block rounded-md py-2.5 transition-colors hover:bg-kh-bg-hover">
                <span className="block truncate text-body text-kh-text">{item.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-kh-text-muted">
                  <span>{agentName(item.agent)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="max-w-[12rem] truncate">via {item.bindingLabel}</span>
                  <span aria-hidden="true">·</span>
                  <Timestamp value={item.completedAt} variant="short" label="Completed" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
