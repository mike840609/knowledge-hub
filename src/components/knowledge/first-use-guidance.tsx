"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { BookOpen, Circle, CircleCheck, FolderInput, Plus } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useHydrated } from "@/components/shell/use-hydrated";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { workspacePath } from "@/lib/hub-paths";
import type { OnboardingPreference } from "@/modules/personal/domain/onboarding";
import type { OnboardingProgress } from "@/server/onboarding-progress";
import { DocumentRowLink } from "./document-row-link";
import { Illustration } from "./illustration";
import { startActions } from "./sidebar-get-started";
import { bufferTyping, plainClick } from "./typing-ahead";

export type OnboardingState = { value: OnboardingPreference; version: number };
export type ResumeTarget = { kind: "write" | "recover"; href: string };
export type HomeGuidance = {
  initial: OnboardingState;
  firstDocumentHref?: string;
  imported: boolean;
  progress: OnboardingProgress;
};

/** Home has one Create document action. It moves beside search after the first document or draft. */
export function CreateDocumentLink({ href, descriptionId }: { href: string; descriptionId?: string }) {
  return (
    <Tooltip label="Create document" shortcut="C">
      <Link
        className={buttonClasses({ variant: descriptionId ? "primary" : "secondary" })}
        aria-keyshortcuts="C"
        aria-describedby={descriptionId}
        href={href}
        prefetch={false}
        onClick={event => { if (plainClick(event)) bufferTyping(); }}
      >
        <Plus size={16} aria-hidden="true" />Create document
      </Link>
    </Tooltip>
  );
}

function StartChoices({ workspaceId }: { workspaceId: string }) {
  const { access, confirmed } = useWorkspaceAuthorization();
  const id = useId();
  if (!confirmed || access.workspace.id !== workspaceId) return null;
  const actions = startActions({ workspaceId, confirmed, isPersonalOwner: access.isPersonalOwner, can: access.actions });
  const write = actions.find(action => action.id === "create.document")?.effect;
  const folder = actions.find(action => action.id === "create.import")?.effect;
  return (
    <div className="my-3 grid gap-4 text-body-sm text-kh-text-secondary pane-md:grid-cols-3">
      {write?.kind === "navigate" && (
        <div>
          <CreateDocumentLink href={write.href} descriptionId={id + "-write"} />
          <p id={id + "-write"} className="mt-1.5">Write a new note you can edit here.</p>
        </div>
      )}
      {folder?.kind === "navigate" && <>
        <div>
          <Link className={buttonClasses({ variant: "secondary" })} aria-describedby={id + "-import"} href={folder.href} prefetch={false}>
            <FolderInput size={16} aria-hidden="true" />Import a folder
          </Link>
          <p id={id + "-import"} className="mt-1.5">Read-only here. Edit the Markdown files locally and import again to update them.</p>
        </div>
        <div>
          <Link className={buttonClasses({ variant: "secondary" })} aria-describedby={id + "-sample"} href={folder.href + "#sample-wiki"} prefetch={false}>
            <BookOpen size={16} aria-hidden="true" />Try a sample wiki
          </Link>
          <p id={id + "-sample"} className="mt-1.5">Preview a read-only handbook in English or Traditional Chinese.</p>
        </div>
      </>}
    </div>
  );
}

type Step = {
  kind: "start" | "reading" | "search" | "context";
  complete: boolean;
  label: string;
  detail: string;
  href?: string;
};

function StepLabel({ step, documentHref }: { step: Step; documentHref?: string }) {
  if (!step.href) return <span>{step.label}</span>;
  const className = "kh-control kh-focus-ring inline-flex min-h-6 items-center rounded-md text-kh-link hover:underline";
  return step.href === documentHref
    ? <DocumentRowLink href={step.href} className={className}>{step.label}</DocumentRowLink>
    : <Link href={step.href} className={className} prefetch={false}>{step.label}</Link>;
}

export function FirstUseGuidance({
  workspaceId, initial, firstDocumentHref, imported, progress, resume, expanded, onToggle, onDismiss,
}: HomeGuidance & {
  workspaceId: string;
  resume?: ResumeTarget;
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  onDismiss: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hydrated = useHydrated();

  async function dismiss() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/onboarding`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value: { schemaVersion: 1, dismissed: true }, version: initial.version }),
      });
      if (!response.ok) throw new Error("Unable to hide guidance. Reload and try again.");
      onDismiss();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to hide guidance.");
    } finally {
      setSaving(false);
    }
  }

  const hasContent = imported || Boolean(firstDocumentHref);
  const starting = !hasContent && !resume;
  const steps: Step[] = [
    {
      kind: "start", complete: hasContent,
      label: resume?.kind === "recover" ? "Recover draft" : resume ? "Continue writing" : "Add your first document",
      href: resume?.href,
      detail: imported ? "Read-only here. Edit files in your local folder and import again."
        : resume?.kind === "recover" ? "Copy or download your draft to keep your changes."
        : resume ? "Save a document with text to finish this step." : "Create a document or import a Markdown folder.",
    },
    {
      kind: "reading", complete: progress.read,
      label: imported && !firstDocumentHref ? "Browse your imported folder" : "Read your first document",
      href: firstDocumentHref ?? (imported ? workspacePath(workspaceId, "/sources") : undefined),
      detail: "Open a document to see where it came from.",
    },
    {
      kind: "search", complete: progress.search, label: "Search My Space",
      href: hasContent ? workspacePath(workspaceId, "/search") : undefined,
      detail: "Find a phrase and open the match.",
    },
    {
      kind: "context", complete: progress.context, label: "Prepare AI context",
      href: hasContent ? workspacePath(workspaceId, "/agent-context") : undefined,
      detail: "Turn chosen documents into Markdown for your agent.",
    },
  ];
  const count = steps.filter(step => step.complete).length;
  const next = steps.find(step => !step.complete);
  // A server refresh can finish the last step while this checklist is open.
  // Collapse only on that transition so the reader can reopen a finished guide.
  const complete = !next;
  const wasComplete = useRef(complete);
  useEffect(() => {
    if (complete && !wasComplete.current) onToggle(false);
    wasComplete.current = complete;
  }, [complete, onToggle]);
  return (
    <section aria-label="Get started" className="kh-home-guide flow-root border-b border-kh-border pb-3">
      <div className={complete ? "float-right ml-2 flex" : "flex items-center justify-between gap-3"}>
        <h2 className={complete ? "sr-only" : "flex flex-wrap items-center gap-x-2 text-body font-medium text-kh-text"}>
          {starting ? "Add your first document"
            : !next ? "Your workspace is ready"
            : expanded ? "Getting started"
            : <><span className="text-kh-text-muted">Next</span>{" "}<StepLabel step={next} documentHref={firstDocumentHref} /></>}
        </h2>
        <Button variant="ghost" size="sm" disabled={!hydrated || saving} onClick={dismiss}>
          {saving ? "Saving…" : <span>Hide<span className="pane-compact:sr-only"> guidance</span></span>}
        </Button>
      </div>
      {starting && <StartChoices workspaceId={workspaceId} />}
      <details open={expanded} onToggle={event => onToggle(event.currentTarget.open)}>
        <summary className="kh-control kh-focus-ring inline-flex min-h-6 items-center rounded-md text-body-sm text-kh-text-muted hover:text-kh-text">
          {complete && <CircleCheck size={16} aria-hidden="true" className="mr-2 shrink-0 text-kh-success" />}
          <span>{count} of {steps.length} steps complete</span>
        </summary>
        <ol className="mt-3 grid clear-both gap-3 text-body text-kh-text pane-md:grid-cols-2">
          {steps.map(step => (
            <li key={step.kind} className="min-w-0 rounded-md border border-kh-border bg-kh-bg p-4">
              <div className="kh-step-art flex min-h-32 items-center justify-center rounded-md bg-kh-bg-subtle p-3">
                <Illustration kind={step.kind} />
              </div>
              <div className="mt-4 font-medium">
                <span className="kh-step-status mr-2 inline-flex align-[-2px] text-kh-text-muted">
                  {step.complete ? <CircleCheck size={14} aria-hidden="true" className="text-kh-success" /> : <Circle size={14} aria-hidden="true" />}
                  <span className="sr-only">{step.complete ? "Completed: " : "To do: "}</span>
                </span>
                <StepLabel step={step} documentHref={firstDocumentHref} />
              </div>
              <p className="mt-2 text-body-sm text-kh-text-muted">{step.detail}</p>
            </li>
          ))}
        </ol>
      </details>
      {error ? <p role="alert" className="mt-2 text-body text-kh-danger">{error}</p> : null}
    </section>
  );
}
