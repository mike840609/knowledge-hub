import Link from "next/link";
import { AGENT_SKILLS, SKILL_FLOWS, TERMINAL_ONLY, type SkillName } from "./agent-skills";
import { SkillsTabs } from "./skills-tabs";

export type View = "agent" | "terminal";

function SkillStep({ name, view }: { name: SkillName; view: View }) {
  const skill = pick(name);
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-start justify-between gap-3"><SkillCommand name={name} view={view} /><span className="shrink-0 text-caption text-kh-text-muted">{skill.access}</span></div>
      <p className="mt-1 text-caption text-kh-text-secondary">{skill.summary}</p>
    </div>
  );
}

const commandPill = "rounded-md border border-kh-border px-2 font-mono text-body-sm text-kh-text";

/** What to type for a skill: the slash command, or the shell commands it wraps (one that no command does says so). */
function SkillCommand({ name, view }: { name: SkillName; view: View }) {
  const slash = <code className={commandPill}>/{name}</code>;
  if (view === "agent") return slash;
  const { cli } = pick(name);
  if (cli.length === 0) return <span className="flex flex-wrap items-center gap-2">{slash}<span className="text-caption text-kh-text-muted">Agent only</span></span>;
  return <span className="flex min-w-0 flex-col items-start gap-1">{cli.map((line) => <code key={line} className={`max-w-full break-words ${commandPill}`}>linkwell {line}</code>)}</span>;
}

/** One line a skill once it is familiar: command and access, the summary a disclosure away (native, so keys and screen readers work). */
function CompactSkill({ name, view }: { name: SkillName; view: View }) {
  const skill = pick(name);
  return (
    <details className="min-w-0 flex-1">
      <summary className="kh-focus-ring flex items-start gap-1 rounded-md"><SkillCommand name={name} view={view} /><span className="ml-auto shrink-0 text-caption text-kh-text-muted">{skill.access}</span></summary>
      <p className="mt-1 pl-5 text-caption text-kh-text-secondary">{skill.summary}</p>
    </details>
  );
}

/**
 * A compact row in the Terminal view: command and access, and no disclosure. The commands are what a person selects
 * and copies, and inside a disclosure's summary a double-click would fold the row instead; the summary is in the Agent skills view.
 * The empty span is the room the Agent skills row's disclosure marker takes (`summary::before`: 14px and a 4px
 * margin, then this row's gap), so a command does not move sideways when the tab changes.
 */
function CompactTerminalSkill({ name }: { name: SkillName }) {
  return (
    <div className="flex min-w-0 flex-1 items-start gap-1">
      <span aria-hidden="true" className="mr-1 h-3.5 w-3.5 shrink-0" />
      <SkillCommand name={name} view="terminal" /><span className="ml-auto shrink-0 text-caption text-kh-text-muted">{pick(name).access}</span>
    </div>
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
 * outgrow the activity beside it. `view` only changes what each row's command slot shows.
 */
export function Skills({ compact, view }: { compact: boolean; view: View }) {
  return (
    <div className="space-y-4">
      {SKILL_FLOWS.map((flow, index) => (
        <div key={flow.title} className="space-y-1">
          <h3 id={`skill-flow-${view}-${index}`} className="text-caption font-medium text-kh-text-secondary">{flow.title}</h3>
          <ul aria-labelledby={`skill-flow-${view}-${index}`} className="divide-y divide-kh-border">
            {flow.steps.map((step) => (
              <li key={step} className="flex py-2">{!compact ? <SkillStep name={step} view={view} /> : view === "terminal" ? <CompactTerminalSkill name={step} /> : <CompactSkill name={step} view={view} />}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** The command's own words, without its arguments: `doc pull <documentId> --out <path>` is `doc pull`. */
const commandName = (line: string) => line.split(/ (?=<|--)/)[0];

/** Every Terminal row starts with `linkwell`; this says `kh` and `knowledge-hub`, the older names, run the same command. */
function TerminalLead() {
  return <p className="text-body-sm text-kh-text-secondary">Each command starts with <code className={`${commandPill} bg-kh-bg-subtle font-semibold`}>linkwell</code>. <code className="font-mono">kh</code> and <code className="font-mono">knowledge-hub</code> work too.</p>;
}

/** What the Terminal list leaves out: the commands no skill wraps, and where the rest are written down. */
function TerminalMore() {
  return (
    <p className="text-caption text-kh-text-muted">
      Also in a terminal: {TERMINAL_ONLY.map((line, index) => <span key={line}>{index > 0 ? ", " : ""}<code className="font-mono">{commandName(line)}</code></span>)}.
      {" "}<code className="font-mono">linkwell --help</code> lists every command and flag.{" "}
      <Link href="/help#tasks" className="kh-focus-ring rounded-md text-kh-link hover:underline">Terminal guide</Link>
    </p>
  );
}

export function SkillsWithTerminal({ compact }: { compact: boolean }) {
  return (
    <SkillsTabs
      agent={<Skills compact={compact} view="agent" />}
      terminal={<div className="space-y-4"><TerminalLead /><Skills compact={compact} view="terminal" /><TerminalMore /></div>}
    />
  );
}
