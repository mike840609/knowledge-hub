import { Repeat } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { AgentDiagram } from "@/components/task-knowledge/agent-diagram";
import { SkillCycleDiagram } from "@/components/task-knowledge/skill-cycle-diagram";
import { RecentTaskResults } from "@/components/task-knowledge/recent-task-results";
import { AGENT_SKILLS, SKILL_FLOWS, type SkillName } from "@/components/task-knowledge/agent-skills";
import { TaskExportSetup } from "@/components/task-knowledge/task-export-setup";
import { buttonClasses } from "@/components/ui/button";
import { applicationServices } from "@/server/composition";
import { DomainError } from "@/shared/domain/errors";

function SkillStep({ step }: { step: (typeof SKILL_FLOWS)[number]["steps"][number] }) {
  const row = typeof step === "string"
    ? { label: <code className="rounded-md border border-kh-border px-2 font-mono text-body-sm text-kh-text">/{step}</code>, ...pick(step) }
    : { label: <span className="text-body-sm text-kh-text">{step.hub}</span>, access: "You", summary: step.summary };
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-3">{row.label}<span className="text-caption text-kh-text-muted">{row.access}</span></div>
      <p className="mt-1 text-caption text-kh-text-secondary">{row.summary}</p>
    </div>
  );
}

function pick(name: SkillName) {
  const skill = AGENT_SKILLS.find((candidate) => candidate.name === name);
  if (!skill) throw new Error(`unknown skill: ${name}`);
  return skill;
}

/** The skills grouped by how they are used together; the document flow is a numbered cycle back to `/hub-push`. */
function Skills() {
  return (
    <div className="space-y-4">
      {SKILL_FLOWS.map((flow, index) => {
        // Only the cycle has an order; /hub-read needs no search first.
        const List = flow.cycle ? "ol" : "ul";
        return (
        <div key={flow.title} className="space-y-1">
          <h3 id={`skill-flow-${index}`} className="text-caption font-medium text-kh-text-secondary">{flow.title}</h3>
          {flow.cycle && <div className="py-1.5"><SkillCycleDiagram /></div>}
          <List aria-labelledby={`skill-flow-${index}`} className="divide-y divide-kh-border">
            {flow.steps.map((step, at) => (
              <li key={typeof step === "string" ? step : step.hub} className="flex gap-2.5 py-2">
                {flow.cycle && <span aria-hidden="true" className="mt-0.5 w-4 shrink-0 text-right font-mono text-caption text-kh-text-muted">{at + 1}.</span>}
                <SkillStep step={step} />
              </li>
            ))}
          </List>
          {flow.cycle && <p className="flex items-start gap-1.5 text-caption text-kh-text-muted"><Repeat size={14} aria-hidden="true" className="mt-0.5 shrink-0" />{flow.cycle}</p>}
        </div>
        );
      })}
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
