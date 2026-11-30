import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { AgentDiagram } from "@/components/task-knowledge/agent-diagram";
import { RecentTaskResults } from "@/components/task-knowledge/recent-task-results";
import { AGENT_SKILLS } from "@/components/task-knowledge/agent-skills";
import { TaskExportSetup } from "@/components/task-knowledge/task-export-setup";
import { buttonClasses } from "@/components/ui/button";
import { applicationServices } from "@/server/composition";
import { DomainError } from "@/shared/domain/errors";

function Skills() {
  return (
    <div className="space-y-1.5">
      <ul className="divide-y divide-kh-border">
        {AGENT_SKILLS.map((skill) => (
          <li key={skill.name} className="py-2">
            <div className="flex items-center justify-between gap-3">
              <code className="rounded-md border border-kh-border px-2 font-mono text-body-sm text-kh-text">/{skill.name}</code>
              <span className="text-caption text-kh-text-muted">{skill.access}</span>
            </div>
            <p className="mt-1 text-caption text-kh-text-secondary">{skill.summary}</p>
          </li>
        ))}
      </ul>
      <p className="text-caption text-kh-text-muted">
        Skills are installed for Claude Code and OpenCode, and saving task results is supported for those two. Any other agent that can run shell commands can search and read My Space with the <code className="font-mono">knowledge-hub</code> command.
      </p>
    </div>
  );
}

export default async function AgentsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const services = applicationServices();
  const { caller } = await services.establishTrustedCaller();
  let bindings;
  try {
    bindings = await services.taskExportBindings.list(caller, workspaceId);
  } catch (error) {
    // Bindings exist only in the caller's own My Space; anything else reads as not found.
    if (error instanceof DomainError && error.code === "WORKSPACE_NOT_FOUND") notFound();
    throw error;
  }
  // Results are only worth a column once something can have produced them.
  let recent: Awaited<ReturnType<typeof services.taskResults.list>>["items"] = [];
  if (bindings.length > 0) {
    recent = (await services.taskResults.list(caller, workspaceId, { lifecycle: "ACTIVE", cursor: null })).items.slice(0, 5);
  }
  return (
    <main className="kh-page kh-agents pb-6">
      <PageHeader
        location="My Space"
        locationHref={`/w/${workspaceId}/home`}
        title="Agents"
        description="Let your AI agent search and read My Space, and save finished tasks to it."
        actions={bindings.length === 0 ? <Link className={buttonClasses({ variant: "secondary" })} href={`/w/${workspaceId}/tasks`}>Task results</Link> : undefined}
      />
      <div className="mt-6">
        <TaskExportSetup
          workspaceId={workspaceId}
          bindings={bindings.map((binding) => ({ ...binding, createdAt: binding.createdAt.toISOString(), revokedAt: binding.revokedAt?.toISOString() ?? null }))}
          diagram={<AgentDiagram />}
          skills={<Skills />}
          recent={<RecentTaskResults workspaceId={workspaceId} items={recent} />}
        />
      </div>
    </main>
  );
}
