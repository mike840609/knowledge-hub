/**
 * The skills `knowledge-hub install-agent` adds to Claude Code and OpenCode, as the Agents page lists them.
 * `tests/unit/agent-skills-list.test.ts` fails when this differs from `tools/knowledge-hub/agent/`.
 */
export const AGENT_SKILLS = [
  { name: "hub-search", access: "Read", summary: "Searches the active documents or past task results in My Space." },
  { name: "hub-read", access: "Read", summary: "Reads one document's current Markdown or one task result." },
  { name: "hub-feedback", access: "Read", summary: "Reads the visible discussions on one document." },
  { name: "hub-revise", access: "Local edit", summary: "Revises a local Markdown file from open discussions and shows the diff." },
  { name: "hub-export", access: "Write", summary: "Saves the task you just finished as a task result in My Space." },
  { name: "hub-push", access: "Write", summary: "Creates or updates a document in Agent Documents." },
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
