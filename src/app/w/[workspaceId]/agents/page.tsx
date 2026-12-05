import { Repeat } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { AgentDiagram } from "@/components/task-knowledge/agent-diagram";
import { SkillCycleDiagram } from "@/components/task-knowledge/skill-cycle-diagram";
import { RecentTaskResults } from "@/components/task-knowledge/recent-task-results";
import { RecentAgentDocuments, type AgentDocumentsView } from "@/components/task-knowledge/recent-agent-documents";
import { AGENT_SKILLS, SKILL_FLOWS, type SkillName } from "@/components/task-knowledge/agent-skills";
import { TaskExportSetup } from "@/components/task-knowledge/task-export-setup";
import { buttonClasses } from "@/components/ui/button";
import { applicationServices } from "@/server/composition";
import { DomainError } from "@/shared/domain/errors";

function SkillStep({ name }: { name: SkillName }) {
  const skill = pick(name);
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-3"><SkillCommand name={name} /><span className="text-caption text-kh-text-muted">{skill.access}</span></div>
      <p className="mt-1 text-caption text-kh-text-secondary">{skill.summary}</p>
    </div>
  );
}

function SkillCommand({ name }: { name: SkillName }) {
  return <code className="rounded-md border border-kh-border px-2 font-mono text-body-sm text-kh-text">/{name}</code>;
}

/** One line a skill once it is familiar: command and access, the summary a disclosure away (native, so keys and screen readers work). */
function CompactSkill({ name }: { name: SkillName }) {
  const skill = pick(name);
  return (
    <details className="min-w-0 flex-1">
      <summary className="kh-focus-ring flex items-center gap-1 rounded-md"><SkillCommand name={name} /><span className="ml-auto text-caption text-kh-text-muted">{skill.access}</span></summary>
      <p className="mt-1 pl-5 text-caption text-kh-text-secondary">{skill.summary}</p>
    </details>
  );
}

function pick(name: SkillName) {
  const skill = AGENT_SKILLS.find((candidate) => candidate.name === name);
  if (!skill) throw new Error(`unknown skill: ${name}`);
  return skill;
}

/**
 * The skills grouped by how they are used together: a reference list. The document cycle is taught in `DocumentFlow`.
 * Before a machine is bound each row says what the skill does; after, rows are one line, so the reference does not
 * outgrow the activity beside it.
 */
function Skills({ compact }: { compact: boolean }) {
  return (
    <div className="space-y-4">
      {SKILL_FLOWS.map((flow, index) => (
        <div key={flow.title} className="space-y-1">
          <h3 id={`skill-flow-${index}`} className="text-caption font-medium text-kh-text-secondary">{flow.title}</h3>
          <ul aria-labelledby={`skill-flow-${index}`} className="divide-y divide-kh-border">
            {flow.steps.map((step) => (
              <li key={step} className="flex py-2">{compact ? <CompactSkill name={step} /> : <SkillStep name={step} />}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * The document cycle's order, apart from the Skills list: what each skill does and needs is said there, once. The
 * diagram carries the steps (its label reads them); the line above it names the one step no skill does.
 */
function DocumentFlow() {
  return (
    <section aria-labelledby="document-flow" className="max-w-panel space-y-2">
      <div className="flex min-h-8 items-center"><h2 id="document-flow" className="text-title font-medium text-kh-text">How to work on a document</h2></div>
      <p className="text-caption text-kh-text-muted">Push a local file with your agent, share it in the Hub so reviewers can comment on passages, then read their feedback and revise.</p>
      <div className="py-1.5"><SkillCycleDiagram /></div>
      <p className="flex items-start gap-1.5 text-caption text-kh-text-muted"><Repeat size={14} aria-hidden="true" className="mt-0.5 shrink-0" />Then /hub-push again to save the revision, and repeat.</p>
    </section>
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
  // Agent documents live in their Source in the tree; the page lists the latest and links there.
  let agentDocuments: AgentDocumentsView = null;
  if (bindings.length > 0) {
    // Most recently completed first, with task search on or off.
    recent = (await services.taskResults.list(caller, workspaceId, { lifecycle: "ACTIVE", cursor: null })).items.slice(0, 5);
    const found = await services.agentDocuments.listRecent(caller, workspaceId, 5);
    agentDocuments = found && { sourceId: found.sourceId, documents: found.documents.map((document) => ({ ...document, updatedAt: document.updatedAt.toISOString() })) };
  }
  return (
    <main className="kh-page kh-agents pb-6">
      <PageHeader
        location="My Space"
        locationHref={`/w/${workspaceId}/home`}
        title="Agents"
        description="Let your AI agent search and read My Space, save finished tasks to it, and push documents for review."
        actions={bindings.length === 0 ? <Link className={buttonClasses({ variant: "secondary" })} href={`/w/${workspaceId}/tasks`}>Task results</Link> : undefined}
      />
      <div className="mt-6">
        <TaskExportSetup
          workspaceId={workspaceId}
          bindings={bindings.map((binding) => ({ ...binding, createdAt: binding.createdAt.toISOString(), revokedAt: binding.revokedAt?.toISOString() ?? null }))}
          diagram={<AgentDiagram />}
          skills={<Skills compact={bindings.length > 0} />} documentFlow={<DocumentFlow />}
          recent={<><RecentTaskResults workspaceId={workspaceId} items={recent} /><RecentAgentDocuments workspaceId={workspaceId} view={agentDocuments} /></>}
        />
      </div>
    </main>
  );
}
