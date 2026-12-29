import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";
import { AGENT_SKILLS, TERMINAL_ONLY } from "@/components/task-knowledge/agent-skills";

// The Agents page's Terminal list must not name a command or flag the CLI does not have, and the CLI must not grow a
// command the page never mentions (2026-12-09-agents-terminal-usage-design.md).
const help = spawnSync(process.execPath, [path.join(process.cwd(), "tools/knowledge-hub/bin/knowledge-hub.mjs"), "--help"], { encoding: "utf8" });
const helpLines = (help.stdout ?? "").split("\n").slice(1).map((line) => line.trim()).filter(Boolean);

/** `doc pull <id> --out <path>` is the command `doc pull`. */
const words = (line: string) => line.split(/ (?=<|\[|--)/)[0];
const shown = [...AGENT_SKILLS.flatMap((skill) => skill.cli), ...TERMINAL_ONLY];
/** `doc` takes a subcommand; every other command is its first word. */
const commandOf = (line: string) => (line.startsWith("doc ") ? line.split(" ").slice(0, 2).join(" ") : line.split(" ")[0]);

it("prints its commands with --help and exits 0", () => {
  expect(help.error).toBeUndefined();
  expect(help.status).toBe(0);
  expect(helpLines.length).toBeGreaterThan(5);
});

it.each(shown)("`knowledge-hub %s` is a command and flags the CLI has", (entry) => {
  const flags = entry.match(/--[a-z-]+/g) ?? [];
  const lines = helpLines.filter((candidate) => candidate === words(entry) || candidate.startsWith(`${words(entry)} `));
  expect(lines.some(line => flags.every(flag => line.includes(flag))), `no help line covers "${entry}"`).toBe(true);
});

it("leaves off the page only the commands the setup line covers", () => {
  const covered = new Set(shown.map((entry) => commandOf(words(entry))));
  const left = [...new Set(helpLines.map(commandOf))].filter((command) => !covered.has(command));
  expect(left.sort()).toEqual(["configure", "install-agent"]);
});
