// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SkillsWithTerminal } from "@/components/task-knowledge/skills-list";
import { AGENT_SKILLS, SKILL_FLOWS, TERMINAL_ONLY } from "@/components/task-knowledge/agent-skills";

let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const tab = (name: string) => [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((element) => element.textContent === name)!;
const panel = () => container.querySelector<HTMLElement>('[role="tabpanel"]')!;
const codes = () => [...panel().querySelectorAll("ul code")].map((element) => element.textContent);

it("keeps the commands out of a disclosure, so a double-click selects them", async () => {
  await act(async () => root.render(<SkillsWithTerminal compact />));
  await act(async () => tab("Terminal").click());
  expect(panel().querySelector("summary")).toBeNull();
  expect(panel().querySelector("details")).toBeNull();
});

for (const compact of [false, true]) {
  it(`${compact ? "compact" : "full"}: Agent skills first, then the same rows as terminal commands`, async () => {
    await act(async () => root.render(<SkillsWithTerminal compact={compact} />));
    expect(tab("Claude Code / OpenCode").getAttribute("aria-selected")).toBe("true");
    const order = SKILL_FLOWS.flatMap((flow) => flow.steps);
    expect(codes().slice(0, order.length)).toEqual(order.map((name) => `/${name}`));

    await act(async () => tab("Codex").click());
    expect(tab("Codex").getAttribute("aria-selected")).toBe("true");
    expect(codes()).toEqual(order.map((name) => `$${name}`));
    expect(panel().textContent).not.toMatch(/khx_|--token/);

    await act(async () => tab("Terminal").click());
    expect(tab("Terminal").getAttribute("aria-selected")).toBe("true");
    const text = codes();
    // Every row still leads in the same place: groups in order, its commands (or the slash name, for a skill with none).
    const expected = order.flatMap((name) => {
      const { cli } = AGENT_SKILLS.find((skill) => skill.name === name)!;
      return cli.length ? cli.map((line) => `kh ${line}`) : [`/${name}`];
    });
    expect(text.slice(0, expected.length)).toEqual(expected);
    // A terminal flag is a unit even when a long command wraps onto a second line.
    const flags = [...panel().querySelectorAll("ul code .whitespace-nowrap")].map(el => el.textContent);
    expect(flags).toEqual(expected.flatMap(command => command.split(" ").filter(word => word.includes("--"))));
    expect(panel().textContent).toContain("Each command starts with kh, short for knowledge-hub.");
    expect(panel().textContent).toContain("Agent only");
    for (const line of TERMINAL_ONLY) expect(panel().textContent).toContain(line.split(" <")[0].split(" --")[0]);
    expect(panel().textContent).toContain("kh --help");
    expect(panel().querySelector<HTMLAnchorElement>('a[href="/help#tasks"]')?.textContent).toBe("Terminal guide");
  });
}

it("moves focus between the tabs with the arrow keys", async () => {
  await act(async () => root.render(<SkillsWithTerminal compact={false} />));
  await act(async () => { tab("Claude Code / OpenCode").focus(); });
  await act(async () => { tab("Claude Code / OpenCode").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
  expect(document.activeElement).toBe(tab("Codex"));
  await act(async () => { tab("Codex").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
  // Base UI moves focus on an arrow and selects on Enter or Space, as the other tab lists in the app do.
  expect(document.activeElement).toBe(tab("Terminal"));
});

it("shows no token or example secret in either view", async () => {
  await act(async () => root.render(<SkillsWithTerminal compact={false} />));
  await act(async () => tab("Terminal").click());
  expect(container.textContent).not.toMatch(/khx_|--token/);
});

it("the CLI ships the `kh` name every Terminal row starts with, as the same file as `knowledge-hub`", async () => {
  const { bin } = JSON.parse((await import("node:fs")).readFileSync("tools/knowledge-hub/package.json", "utf8"));
  expect(bin.kh).toBe(bin["knowledge-hub"]);
});
