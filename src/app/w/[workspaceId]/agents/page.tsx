import { ArrowRight, Repeat } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { AgentDiagram } from "@/components/task-knowledge/agent-diagram";
import { SkillCycleDiagram } from "@/components/task-knowledge/skill-cycle-diagram";
import { RecentTaskResults } from "@/components/task-knowledge/recent-task-results";
import { AGENT_SKILLS, SKILL_FLOWS, type SkillName } from "@/components/task-knowledge/agent-skills";
import { TaskExportSetup } from "@/components/task-knowledge/task-export-setup";
import { buttonClasses } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { findAgentDocumentsSource } from "@/modules/sources/application/ensure-agent-documents-source";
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

/** The skills grouped by how they are used together: a reference list. The document cycle is taught in `DocumentFlow`. */
function Skills() {
  return (
    <div className="space-y-4">
      {SKILL_FLOWS.map((flow, index) => (
        <div key={flow.title} className="space-y-1">
          <h3 id={`skill-flow-${index}`} className="text-caption font-medium text-kh-text-secondary">{flow.title}</h3>
          <ul aria-labelledby={`skill-flow-${index}`} className="divide-y divide-kh-border">
            {flow.steps.filter((step): step is SkillName => typeof step === "string").map((step) => (
              <li key={step} className="flex py-2"><SkillStep step={step} /></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const CYCLE = SKILL_FLOWS.find((flow) => flow.cycle)!;

type AgentDocuments = { sourceId: string; documents: { documentId: string; title: string; revisionNo: number; updatedAt: Date }[] };

/**
 * The document cycle as its own section, apart from the skill reference: diagram, numbered steps, and the repeat line.
 * Once the Agent Documents Source exists it links there and lists the latest few; the documents live in the tree.
 */
function DocumentFlow({ workspaceId, agentDocuments }: { workspaceId: string; agentDocuments: AgentDocuments | null }) {
  return (
    <section className="max-w-panel space-y-2 border-t border-kh-border pt-5">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id="document-flow" className="text-body font-medium text-kh-text">How to work on a document</h2>
        {agentDocuments ? (
          <Link href={`/w/${workspaceId}/sources/${agentDocuments.sourceId}`} className="kh-focus-ring inline-flex min-h-6 items-center gap-1 rounded-md text-caption text-kh-link">
            Open Agent Documents <ArrowRight size={12} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <p className="text-caption text-kh-text-muted">Push a local file, collect reviewers&apos; comments in the Hub, and revise it with your agent.</p>
      <div className="py-1.5"><SkillCycleDiagram /></div>
      <ol aria-labelledby="document-flow" className="divide-y divide-kh-border">
        {CYCLE.steps.map((step, at) => (
          <li key={typeof step === "string" ? step : step.hub} className="flex gap-2.5 py-2">
            <span aria-hidden="true" className="mt-0.5 w-4 shrink-0 text-right font-mono text-caption text-kh-text-muted">{at + 1}.</span>
            <SkillStep step={step} />
          </li>
        ))}
      </ol>
      <p className="flex items-start gap-1.5 text-caption text-kh-text-muted"><Repeat size={14} aria-hidden="true" className="mt-0.5 shrink-0" />{CYCLE.cycle}</p>
      {agentDocuments && agentDocuments.documents.length > 0 ? (
        <div className="space-y-1 pt-3">
          <h3 id="recent-agent-documents" className="text-caption font-medium text-kh-text-secondary">Recent agent documents</h3>
          <ul aria-labelledby="recent-agent-documents" className="divide-y divide-kh-border border-y border-kh-border">
            {agentDocuments.documents.map((document) => (
              <li key={document.documentId}>
                <Link href={`/w/${workspaceId}/knowledge/${agentDocuments.sourceId}/${document.documentId}`} className="kh-focus-ring flex items-center justify-between gap-3 rounded-md py-2 transition-colors hover:bg-kh-bg-hover">
                  <span className="min-w-0 truncate text-body text-kh-text">{document.title}</span>
                  <span className="flex shrink-0 items-center gap-x-2 text-caption text-kh-text-muted">
                    <span>Revision {document.revisionNo}</span>
                    <span aria-hidden="true">·</span>
                    <Timestamp value={document.updatedAt} variant="short" label="Updated" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
  if (bindings.length > 0) {
    recent = (await services.taskResults.list(caller, workspaceId, { lifecycle: "ACTIVE", cursor: null })).items.slice(0, 5);
  }
  // The Source appears on the first /hub-push; an archived one is not linked.
  let agentDocuments: AgentDocuments | null = null;
  const agentSource = await findAgentDocumentsSource(services.unitOfWork, caller, workspaceId);
  if (agentSource?.status === "ACTIVE") {
    const { documents } = await services.agentDocuments.list(caller, agentSource.id);
    agentDocuments = { sourceId: agentSource.id, documents: documents.slice(0, 5) };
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
          skills={<Skills />} documentFlow={<DocumentFlow workspaceId={workspaceId} agentDocuments={agentDocuments} />}
          recent={<RecentTaskResults workspaceId={workspaceId} items={recent} />}
        />
      </div>
    </main>
  );
}
