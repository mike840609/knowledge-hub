"use client";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from "@/components/ui/menu";
import { CopyCodeButton } from "@/components/knowledge/copy-code-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Status } from "@/components/ui/status";
import { SkillsInfo } from "./skills-info";
import { SkillTabProvider } from "./skills-tabs";
import { Timestamp } from "@/components/ui/timestamp";

type BindingView = {
  bindingId: string;
  label: string;
  status: "ACTIVE" | "REVOKED";
  hasActiveCredential: boolean;
  createdAt: string;
};

/** Held in component state only: a token never reaches persistent browser storage. */
type Issued = { bindingId: string; token: string };

async function send(path: string, method: string, body?: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!response.ok) throw new Error(payload?.error?.message ?? "The request failed.");
  return payload;
}

/** `khx_` + eight bullets + the last four: says it is a token and tells two apart, and gives nothing away. */
export function maskToken(token: string): string {
  return `${token.slice(0, 4)}${"•".repeat(8)}${token.slice(-4)}`;
}

/**
 * Wrapped rather than scrolled, so the whole line, masked token included, is in view to check before copying.
 * The padding scale stops at 24px, too little for the copy button's corner, so an empty float keeps the first
 * lines (those beside the button) clear of it; it follows the button's size, 40px on a coarse pointer
 * (`.kh-copy-clearance`, globals.css), and holds no text, so what is copied is unchanged.
 */
function Code({ id, children }: { id?: string; children: ReactNode }) {
  return <pre id={id} className="whitespace-pre-wrap break-all rounded-md bg-kh-bg-subtle p-3 text-body-sm"><span aria-hidden="true" className="kh-copy-clearance" />{children}</pre>;
}

/**
 * The one-time setup line (2026-12-05-agents-setup-line-design.md). The token is shown masked unless Show token is
 * pressed, so a screenshot or screen share of the page does not carry it; Copy copies the working line from state.
 * Keyed by token where it is used, so every newly issued token starts masked.
 */
function Commands({ bindingId, token }: Issued) {
  const [shown, setShown] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const local = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin) ? " --allow-insecure-localhost" : "";
  const bare = `npm install -g ${origin}/cli/knowledge-hub.tgz && knowledge-hub install-agent && knowledge-hub configure --hub-url ${origin} --binding-id ${bindingId}`;
  const withToken = (value: string) => `${bare} --token ${value}${local}`;
  const visible = shown ? token : maskToken(token);
  return (
    <div className="space-y-3 rounded-md border border-kh-border p-4">
      <p className="text-body font-medium" role="status">Copy the setup line now. It is shown only once.</p>
      <p className="text-caption text-kh-text-muted">Run it on the machine you bound. It installs the knowledge-hub command and the skills, and saves the token there.</p>
      <div data-code-block className="relative">
        <Code id={`setup-line-${bindingId}`}>{withToken(visible)}</Code>
        <CopyCodeButton text={withToken(token)} label="Copy setup line" failureHint={shown ? "Select the line and copy it by hand." : "Press Show token, then select the line and copy it by hand."} />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-caption text-kh-text-muted">The token is a secret: paste the line only into that machine&apos;s terminal. If you lose it, or it was pasted anywhere else, use Rotate token under Bindings for a new line.</p>
        {/* One label, a pressed state: assistive technology hears "Show token, pressed" rather than a label that flips. */}
        <Button variant={shown ? "soft" : "ghost"} size="sm" aria-pressed={shown} aria-controls={`setup-line-${bindingId}`} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}Show token
        </Button>
      </div>
      <p className="text-caption text-kh-text-muted">The token can read every document and task result in your My Space, add task results, and create and update documents in Agent Documents; it cannot change any other document.</p>
      <details>
        <summary className="kh-focus-ring rounded-md text-caption text-kh-text-muted">Keep the token out of shell history</summary>
        <div className="mt-2 space-y-2">
          <p className="text-caption text-kh-text-muted">Run the line without the token instead.</p>
          <div data-code-block className="relative">
            <Code>{bare}{local}</Code>
            <CopyCodeButton label="Copy line without token" />
          </div>
          <p className="text-caption text-kh-text-muted">Paste the token when configure asks for it; it is not shown as you type.</p>
          <div data-code-block className="relative">
            <Code>{visible}</Code>
            <CopyCodeButton text={token} label="Copy token" failureHint={shown ? "Select the token and copy it by hand." : "Press Show token, then select the token and copy it by hand."} />
          </div>
        </div>
      </details>
    </div>
  );
}

function Step({ n, title, aside, children }: { n: number; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-kh-border text-caption text-kh-text-secondary">{n}</span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-1"><h2 className="text-title font-medium text-kh-text">{title}</h2>{aside}</div>
        {children}
      </div>
    </li>
  );
}

/**
 * The Agents page body (2026-11-27-agents-destination-design.md). With no binding yet it is the three steps in order,
 * each holding its own control; once there is one it is a management page, with the binding form behind "Add a machine".
 * `diagram`, `skills`, `documentFlow` and `recent` are server-rendered and placed by this layout; with bindings, the page is two columns
 * (activity left; bindings right), and below them the same two columns hold what it teaches (the document cycle and the
 * connection diagram left; skills right), all following the page's own width.
 */
export function TaskExportSetup({ workspaceId, bindings, diagram, skills, documentFlow, recent }: { workspaceId: string; bindings: BindingView[]; diagram: ReactNode; skills: ReactNode; documentFlow: ReactNode; recent: ReactNode }) {
  const router = useRouter();
  const base = `/api/workspaces/${workspaceId}/task-export-bindings`;
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [revoking, setRevoking] = useState<BindingView | null>(null);
  const [rotating, setRotating] = useState<BindingView | null>(null);
  const [adding, setAdding] = useState(false);
  // The button and the form stand in for each other, so the focus follows: to the field (`autoFocus`), and back.
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (wasAdding.current && !adding) addButton.current?.focus({ preventScroll: true });
    wasAdding.current = adding;
  }, [adding]);
  function cancelAdding() {
    if (busy) return;
    setAdding(false);
    setLabel("");
    setError(null);
  }
  // While the second binding is being added, the server may still list only
  // the first. Keep the setup line and its copy feedback in the same layout.
  const stepped = bindings.length === 0 || (bindings.length === 1 && issued?.bindingId === bindings[0].bindingId);

  async function act(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The request failed.");
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form
      className="space-y-3"
      onKeyDown={adding ? (event) => {
        // An input method takes Escape for itself; Safari reports that press as 229 after the composition has ended.
        if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        event.preventDefault();
        cancelAdding();
      } : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        void act(async () => {
          const created = (await send(base, "POST", { label })) as Issued;
          setIssued(created);
          setLabel("");
          setAdding(false);
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="task-export-label">Label</Label>
        <Input id="task-export-label" autoFocus={adding} value={label} maxLength={200} required placeholder="work laptop" aria-describedby="task-export-label-hint" onChange={(event) => setLabel(event.target.value)} />
        <p id="task-export-label-hint" className="text-caption text-kh-text-muted">One binding per machine. For another machine, create another binding; rotating a token stops the machine that uses it.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>Create binding</Button>
        {adding ? <Button variant="ghost" disabled={busy} onClick={cancelAdding}>Cancel</Button> : null}
      </div>
    </form>
  );

  const sectionHead = "flex min-h-8 items-center justify-between gap-3";
  const bindingList = (
    <section className="space-y-2">
      <div className={sectionHead}>
        <h2 className="text-title font-medium text-kh-text">Bindings</h2>
        {!adding ? <Button ref={addButton} variant="secondary" size="sm" onClick={() => setAdding(true)}>Add a machine</Button> : null}
      </div>
      {adding ? <div className="rounded-md border border-kh-border p-4">{form}</div> : null}
      <ul aria-label="Bindings" className="divide-y divide-kh-border border-y border-kh-border">
        {bindings.map((binding) => (
          <li key={binding.bindingId} className="flex items-center justify-between gap-2 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-body text-kh-text">{binding.label}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-kh-text-muted">
                <Status kind={binding.status === "ACTIVE" ? "active" : "danger"}>{binding.status === "ACTIVE" ? "Active" : "Revoked"}</Status>
                <span aria-hidden="true">·</span>
                <span>Created <Timestamp value={binding.createdAt} variant="date" label="Created" /></span>
              </p>
            </div>
            {binding.status === "ACTIVE" ? (
              <MenuRoot>
                <MenuTrigger aria-label={`Actions for ${binding.label}`} disabled={busy} className={buttonClasses({ variant: "ghost", icon: true })}><MoreHorizontal size={16} aria-hidden="true" /></MenuTrigger>
                <MenuContent align="end" className="w-44">
                  <MenuItem onClick={() => setRotating(binding)}>Rotate token</MenuItem>
                  <MenuItem onClick={() => setRevoking(binding)}>Revoke</MenuItem>
                </MenuContent>
              </MenuRoot>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-caption text-kh-text-muted">Bind each machine once, then type a skill in any project. After rotating a token, run the new setup line on that machine; after revoking a binding, create a new one.</p>
      <details className="pt-1">
        <summary className="kh-focus-ring rounded-md text-caption text-kh-text-muted">Binding IDs</summary>
        <dl className="mt-2 space-y-1 text-caption">
          {bindings.map((binding) => (
            <div key={binding.bindingId} className="flex gap-3">
              <dt className="w-24 shrink-0 truncate text-kh-text-muted">{binding.label}</dt>
              <dd className="break-all font-mono text-kh-text-muted">{binding.bindingId}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );

  return (
    <div className={stepped ? "max-w-panel space-y-6" : "space-y-6"}>
      {error ? <p className="text-body text-kh-danger" role="alert">{error}</p> : null}
      <SkillTabProvider>{stepped ? (
        <>
          {diagram}
          <ol className="space-y-6">
            <Step n={1} title="Create a binding">
              <p className="text-caption text-kh-text-muted">Name the machine your agent uses to connect to this My Space.</p>
              {form}
            </Step>
            <Step n={2} title="Run the setup line on that machine">
              {issued ? <Commands key={issued.token} {...issued} /> : (
                <>
                  <p className="text-caption text-kh-text-muted">Once per machine, run the command shown when you create the binding. It installs the CLI and skills and saves your token.</p>
                  <div aria-hidden="true" className="rounded-md bg-kh-bg-subtle p-3 text-body-sm text-kh-text-muted">npm install -g …/cli/knowledge-hub.tgz && knowledge-hub install-agent && knowledge-hub configure …</div>
                </>
              )}
              <p className="text-caption text-kh-text-muted">No need to run it again for each project. If you rotate the token, run the new setup line.</p>
            </Step>
            <Step n={3} title="Type a skill in your agent" aside={<SkillsInfo />}>
              <p className="text-caption text-kh-text-muted">Start a new agent session after installation. Select your agent below to see what to type.</p>
              {skills}
            </Step>
          </ol>
          <div className="border-t border-kh-border pt-4">{documentFlow}</div>
          {bindings.length > 0 ? bindingList : null}
        </>
      ) : (
        <>
          {issued ? <Commands key={issued.token} {...issued} /> : null}
          <div className="kh-agents-grid grid items-start gap-6">
            <div className="min-w-0 space-y-6">{recent}</div>
            <div className="min-w-0">{bindingList}</div>
          </div>
          {/* What the page teaches sits under what it reports, on the same columns: a returning reader scans activity
              first, and the skills sit beside the document cycle that orders them. */}
          <div className="kh-agents-grid grid items-start gap-6 border-t border-kh-border pt-4">
            <div className="min-w-0 space-y-6">
              {documentFlow}
              <section aria-labelledby="agent-connection" className="space-y-2">
                <div className={sectionHead}><h2 id="agent-connection" className="text-title font-medium text-kh-text">How your agent connects</h2></div>
                {diagram}
              </section>
            </div>
            <section className="min-w-0 space-y-2"><div className={sectionHead}><h2 className="text-title font-medium text-kh-text">Skills</h2><SkillsInfo /></div>{skills}</section>
          </div>
          <details className="border-t border-kh-border pt-3">
            <summary className="kh-focus-ring rounded-md text-body text-kh-text-muted">How to connect another machine</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-body text-kh-text-secondary">
              <li>Choose Add a machine and create a binding.</li>
              <li>Copy the setup line it shows, once, and run it on that machine.</li>
              <li>Type a skill in your agent.</li>
            </ol>
          </details>
        </>
      )}</SkillTabProvider>
      {/* Rotating cuts off the machine on the old token as surely as revoking does, so it asks first too. */}
      <ConfirmDialog
        open={rotating !== null}
        onOpenChange={(open) => { if (!open) setRotating(null); }}
        title={`Rotate the token for ${rotating?.label ?? "this binding"}?`}
        description="That machine stops working until you run the new setup line on it. Task Results already saved stay in My Space."
        confirmLabel="Rotate token"
        onConfirm={() => {
          const target = rotating;
          setRotating(null);
          if (target) void act(async () => {
            const { token } = (await send(`${base}/${target.bindingId}/credentials`, "POST")) as { token: string };
            setIssued({ bindingId: target.bindingId, token });
          });
        }}
      />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => { if (!open) setRevoking(null); }}
        title="Revoke this binding?"
        description="Exports from projects using it stop at once. Task Results already saved stay in My Space."
        confirmLabel="Revoke"
        onConfirm={() => {
          const target = revoking;
          setRevoking(null);
          if (target) void act(async () => { await send(`${base}/${target.bindingId}`, "DELETE"); });
        }}
      />
    </div>
  );
}
