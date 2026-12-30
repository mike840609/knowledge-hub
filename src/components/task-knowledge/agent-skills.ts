/**
 * The skills `knowledge-hub install-agent` adds to Claude Code, OpenCode and Codex, as the Agents page lists them.
 * `tests/unit/agent-skills-list.test.ts` fails when this differs from `tools/knowledge-hub/agent/`.
 * `cli` is what a person types for the skill, without the `knowledge-hub ` prefix and `--profile`; empty when no command does
 * it. `tests/unit/agent-skills-cli.test.ts` checks each line against `knowledge-hub --help`.
 */
export const AGENT_SKILLS = [
  { name: "hub-search", access: "Read", summary: "Searches the active documents or past task results in My Space.", cli: ["search <words> [--tasks] [--json]"] },
  { name: "hub-read", access: "Read", summary: "Reads up to 20 selected documents together or one task result.", cli: ["read <path-or-id>", "read --batch <ref> <ref> ...", "read --task <taskResultId>"] },
  { name: "hub-feedback", access: "Read", summary: "Reads the visible discussions on one document.", cli: ["feedback <documentId> [--all]"] },
  { name: "hub-revise", access: "Local edit", summary: "Revises a local Markdown file from open discussions and shows the diff.", cli: [] },
  { name: "hub-export", access: "Write", summary: "Saves the task you just finished as a task result in My Space.", cli: ["export --new < task.json", "export --task <taskId> < task.json"] },
  { name: "hub-push", access: "Write", summary: "Creates or updates a document in Agent Documents.", cli: ["doc new --file <path>", "doc update --file <path>"] },
] as const;

export type SkillName = (typeof AGENT_SKILLS)[number]["name"];

/**
 * How the skills are used together, as the Agents page's Skills list groups them: the one place each skill's summary
 * and access are shown. The document cycle's order is drawn by `SkillCycleDiagram`, not listed again.
 * `tests/unit/agent-skills-list.test.ts` fails unless every skill sits in exactly one flow.
 */
export const SKILL_FLOWS: readonly { title: string; steps: readonly SkillName[] }[] = [
  { title: "Look things up", steps: ["hub-search", "hub-read"] },
  { title: "Save a finished task", steps: ["hub-export"] },
  { title: "Work on a document", steps: ["hub-push", "hub-feedback", "hub-revise"] },
];

/** Commands no skill wraps, shown under the Terminal list. `configure`, `install-agent` and the setup line cover the rest. */
export const TERMINAL_ONLY = ["status", "doc list", "doc pull <documentId> --out <path>", "doc attach --doc <documentId> --base <revisionId> --file <path>"] as const;
