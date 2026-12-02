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
 * How the skills are used together, as the Agents page groups them. A string step is a skill; an object step is
 * something the person does in the Hub. A `cycle` returns to its first step.
 * `tests/unit/agent-skills-list.test.ts` fails unless every skill sits in exactly one flow.
 */
export const SKILL_FLOWS: readonly { title: string; cycle?: string; steps: readonly (SkillName | { hub: string; summary: string })[] }[] = [
  { title: "Look things up", steps: ["hub-search", "hub-read"] },
  { title: "Save a finished task", steps: ["hub-export"] },
  {
    title: "Work on a document",
    cycle: "Then /hub-push again to save the revision, and repeat.",
    steps: [
      "hub-push",
      { hub: "Share it in the Hub", summary: "Share the document with reviewers; they comment on passages." },
      "hub-feedback",
      "hub-revise",
    ],
  },
];
