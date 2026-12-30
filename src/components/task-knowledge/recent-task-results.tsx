import { workspacePath } from "@/lib/hub-paths";
import Link from "next/link";
import { ArrowRight, ListChecks } from "lucide-react";
import { Timestamp } from "@/components/ui/timestamp";
import { agentName } from "./agent-name";
import type { TaskListItemView } from "./task-list";

/**
 * The Agents page's left column: the latest Task Results, and the way to the rest. `items` come most recently
 * completed first, as `taskResults.list` returns them with task search on or off, so the page takes the first five.
 */
export function RecentTaskResults({ workspaceId, items }: { workspaceId: string; items: TaskListItemView[] }) {
  const base = workspacePath(workspaceId, "/tasks");
  return (
    <section className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-title font-medium text-kh-text">Recent task results</h2>
        <Link prefetch={false} href={base} aria-label="View all task results" className="kh-focus-ring inline-flex min-h-6 items-center gap-1 rounded-md text-caption text-kh-link">
          View all <ArrowRight size={12} aria-hidden="true" />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="py-1 text-body text-kh-text-muted">
          After a task, type <code className="font-mono text-body-sm">$hub-export</code> in Codex or <code className="font-mono text-body-sm">/hub-export</code> in Claude Code or OpenCode.
        </p>
      ) : (
        // Home's row: one line on a wide column (icon, title, who, time), the who folded under the title on a phone.
        <ul aria-label="Recent task results" className="-mx-3 space-y-0.5">
          {items.map((item) => (
            <li key={item.taskResultId} className="kh-interactive-row">
              <Link prefetch={false} href={`${base}/${item.taskResultId}`} className="kh-focus-ring flex min-h-8 min-w-0 items-center gap-3 rounded-md px-3">
                <ListChecks size={14} aria-hidden="true" className="shrink-0 text-kh-text-muted" />
                <span className="min-w-0 flex-1 py-1 sm:flex sm:items-baseline sm:gap-2">
                  <span className="block min-w-0 truncate text-body text-kh-text">{item.title}</span>
                  <span className="block min-w-0 truncate text-caption text-kh-text-muted">{agentName(item.agent)} · {item.bindingLabel}</span>
                </span>
                <Timestamp value={item.completedAt} variant="short" label="Completed" className="shrink-0 text-caption tabular-nums text-kh-text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
