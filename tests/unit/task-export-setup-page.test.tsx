// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentDiagram } from "@/components/task-knowledge/agent-diagram";
import { SkillCycleDiagram } from "@/components/task-knowledge/skill-cycle-diagram";
import { SkillsWithTerminal } from "@/components/task-knowledge/skills-list";
import { TaskExportSetup } from "@/components/task-knowledge/task-export-setup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
// The tooltip's popup mounts only when open; a test that reads its copy turns `tip.show` on to render the label.
const tip = vi.hoisted(() => ({ show: false }));
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ label, children }: { label: unknown; children: unknown }) => (tip.show ? createElement("span", null, children as never, createElement("span", { "data-tooltip": "" }, label as never)) : (children as never)) }));

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  tip.show = false;
});

const binding = { bindingId: "b1", label: "work laptop", status: "ACTIVE" as const, hasActiveCredential: true, createdAt: "2026-11-05T00:00:00Z" };

const slots = { diagram: createElement("figure", { "data-slot": "diagram" }), skills: createElement("ul", { "data-slot": "skills" }), documentFlow: createElement("section", { "data-slot": "document-flow" }), recent: createElement("section", { "data-slot": "recent" }) };
const render = (bindings: typeof binding[]) => act(() => root.render(createElement(TaskExportSetup, { workspaceId: "w1", bindings, ...slots })));

async function issueToken() {
  render([]);
  await submitBinding(binding);
}

async function submitBinding({ bindingId, label }: typeof binding) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ bindingId, token: "khx_secret" }), { status: 201 })));
  const input = container.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, label);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}

describe("the Task export setup page", () => {
  for (const compact of [false, true]) {
    it(`keeps the document steps and their accessible name in sync with the ${compact ? "compact" : "full"} skills list`, async () => {
      await act(async () => root.render(
        <TaskExportSetup {...slots} workspaceId="w1" bindings={compact ? [binding] : []}
          skills={<SkillsWithTerminal compact={compact} />} documentFlow={<SkillCycleDiagram />} />,
      ));
      const diagram = () => container.querySelector('svg[role="img"][aria-label^="The document cycle"]')!;
      for (const [agent, prefix] of [["Codex", "$"], ["Claude Code / OpenCode", "/"]]) {
        const tab = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(el => el.textContent === agent)!;
        await act(async () => tab.click());
        for (const skill of ["hub-push", "hub-feedback", "hub-revise"]) {
          expect(diagram().textContent).toContain(prefix + skill);
          expect(diagram().getAttribute("aria-label")).toContain(prefix + skill);
        }
        expect(container.textContent).toContain(`Repeat ${prefix}hub-push to save the revision.`);
      }
    });
  }

  it("says another machine takes another binding, and that rotating stops the machine using the token", () => {
    render([]);
    expect(container.textContent).toContain("One binding per machine");
    expect(container.textContent).toContain("rotating a token stops the machine that uses it");
  });

  it("shows one setup line with the token masked, and no separate token field", async () => {
    await issueToken();
    const line = container.querySelector("pre")!.textContent!;
    expect(line.startsWith("npm install -g ")).toBe(true);
    expect(line).toContain("knowledge-hub configure --hub-url");
    expect(line).toContain("--binding-id b1 --token khx_••••••••cret");
    expect(container.textContent).not.toContain("khx_secret");
    expect(container.querySelector('input[aria-label="Export token"]')).toBeNull();
    expect(container.textContent).toContain("The token is a secret");
  });

  it("says what the line does, that it is shown once, and that a lost line comes back by rotating", async () => {
    await issueToken();
    expect(container.textContent).toContain("Copy the setup line now. It is shown only once.");
    expect(container.textContent).toContain("It installs the knowledge-hub command and the skills, and saves the token there.");
    expect(container.textContent).toContain("If you lose it, or it was pasted anywhere else, use Rotate token under Bindings for a new line.");
  });

  it("reveals and hides the token with a pressed Show token toggle", async () => {
    await issueToken();
    const toggle = container.querySelector<HTMLButtonElement>('button[aria-pressed]')!;
    expect(toggle.textContent).toBe("Show token");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)!.tagName).toBe("PRE");
    await act(async () => { toggle.click(); });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("pre")!.textContent).toContain("--token khx_secret");
    await act(async () => { toggle.click(); });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(container.textContent).not.toContain("khx_secret");
  });

  it("masks each newly issued token again, even after the last one was shown", async () => {
    await issueToken();
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click(); });
    expect(container.querySelector("pre")!.textContent).toContain("khx_secret");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ bindingId: "b2", token: "khx_another" }), { status: 201 })));
    const input = container.querySelector("input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "home desktop"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(container.querySelector("pre")!.textContent).toContain("--binding-id b2 --token khx_••••••••ther");
    expect(container.querySelector('button[aria-pressed]')!.getAttribute("aria-pressed")).toBe("false");
  });

  it("offers the hidden prompt as the way to keep the token out of shell history", async () => {
    await issueToken();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const alternative = [...container.querySelectorAll("details")].find((d) => d.querySelector("summary")!.textContent === "Keep the token out of shell history")!;
    const [bare, token] = [...alternative.querySelectorAll("pre")].map((pre) => pre.textContent!);
    expect(bare).toMatch(/--binding-id b1( --allow-insecure-localhost)?$/);
    expect(bare).not.toContain("--token");
    expect(token).toBe("khx_••••••••cret");
    const [copyLine, copyToken] = [...alternative.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.getAttribute("aria-label")?.startsWith("Copy"));
    await act(async () => { copyLine.click(); });
    expect(writeText).toHaveBeenLastCalledWith(bare);
    expect(copyToken.getAttribute("aria-label")).toBe("Copy token");
    await act(async () => { copyToken.click(); });
    expect(writeText).toHaveBeenLastCalledWith("khx_secret");
  });

  it("writes the token to neither localStorage nor sessionStorage", async () => {
    const local = vi.spyOn(Storage.prototype, "setItem");
    await issueToken();
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click(); });
    expect(local).not.toHaveBeenCalled();
    for (const store of [localStorage, sessionStorage]) {
      for (let i = 0; i < store.length; i++) expect(store.getItem(store.key(i)!)).not.toContain("khx_secret");
    }
    local.mockRestore();
  });

  it("says the token also reads every document and task result in My Space", async () => {
    await issueToken();
    expect(container.textContent).toContain("The token can read every document and task result in your My Space, add task results, and create and update documents in Agent Documents; it cannot change any other document.");
  });

  it("says in the tooltip that any agent can write documents, and names the agents that can export tasks", () => {
    tip.show = true;
    render([binding]);
    const tooltip = container.querySelector("[data-tooltip]")!.textContent!;
    expect(tooltip).toContain("Any other agent that can run shell commands can search and read My Space, and write documents in Agent Documents, with the knowledge-hub command.");
    expect(tooltip).toContain("Claude Code, OpenCode and Codex");
    expect(tooltip).toContain("save task results");
  });

  it("draws Documents as writable in Agent Documents only, and says it in the caption", () => {
    act(() => root.render(createElement(AgentDiagram)));
    expect(container.querySelector("svg")!.textContent).toContain("Write (Agent Documents)");
    expect(container.querySelector("figcaption")!.textContent).toBe("Runs only when you type a skill. Agents write documents only in Agent Documents, and reach only this My Space.");
  });

  it("never says an agent cannot change or edit documents outright", () => {
    tip.show = true;
    act(() => root.render(createElement("div", null, createElement(TaskExportSetup, { workspaceId: "w1", bindings: [binding], ...slots }), createElement(AgentDiagram))));
    expect(container.textContent).not.toContain("cannot change a document");
    expect(container.textContent).not.toContain("cannot edit documents");
  });

  it("copies the whole setup line, token included, while the page shows it masked", async () => {
    await issueToken();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const shown = container.querySelector("pre")!.textContent!;
    const copy = container.querySelector<HTMLButtonElement>('button[aria-label="Copy setup line"]')!;
    await act(async () => { copy.click(); });
    expect(writeText).toHaveBeenCalledWith(shown.replace("khx_••••••••cret", "khx_secret"));
    expect(container.textContent).toContain("Copied");
  });

  it("says so when the clipboard refuses, leaving the line on the page to copy by hand", async () => {
    await issueToken();
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    const copy = container.querySelector<HTMLButtonElement>('button[aria-label="Copy setup line"]')!;
    await act(async () => { copy.click(); });
    expect(container.textContent).toContain("Could not copy");
    expect(container.textContent).toContain("Press Show token, then select the line");
    expect(container.querySelector("pre")!.textContent).not.toContain("khx_secret");
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click(); });
    expect(container.querySelector("pre")!.textContent).toContain("--token khx_secret");
  });

  it("does not tell a reader who has the token showing to press Show token", async () => {
    await issueToken();
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click(); });
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="Copy setup line"]')!.click(); });
    expect(container.textContent).toContain("Could not copy. Select the line and copy it by hand.");
    expect(container.textContent).not.toContain("Press Show token");
  });

  it("is the three steps in order while there is no binding, with the skills inside the last", () => {
    render([]);
    const titles = [...container.querySelectorAll("ol > li h2")].map((h) => h.textContent);
    expect(titles).toEqual(["Create a binding", "Run the setup line on that machine", "Type a skill in your agent"]);
    expect(container.querySelector('li [data-slot="skills"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="diagram"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Add a machine");
    expect(container.textContent).toContain("Once per machine");
    const steps = container.querySelectorAll("ol > li");
    expect(steps[1].textContent).toContain("No need to run it again");
    expect(steps[2].textContent).toContain("Start a new agent session");
    expect(container.querySelector('button[aria-label="About skills and supported agents"]')).not.toBeNull();
    expect(container.textContent).not.toContain("installed for Claude Code and OpenCode"); // only on hover
  });

  it("is a management page once there is a binding: the list first, the form behind Add a machine", async () => {
    render([binding]);
    expect(container.querySelector("ol > li h2")).toBeNull();
    expect(container.querySelector("form")).toBeNull();
    expect([...container.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Bindings", "How your agent connects", "Skills"]);
    // Two grids on the same columns: what happened above, how it works below.
    const [grid, reference] = [...container.querySelectorAll(".kh-agents-grid")];
    expect(grid.children[0].querySelector('[data-slot="recent"]')).not.toBeNull();
    expect(grid.children[1].querySelector('ul[aria-label="Bindings"]')).not.toBeNull();
    expect(grid.querySelector('[data-slot="skills"]')).toBeNull();
    expect(grid.querySelector('[data-slot="document-flow"]')).toBeNull();
    expect(reference.children[0].querySelector('[data-slot="document-flow"]')).not.toBeNull();
    expect(reference.children[0].querySelector('[data-slot="diagram"]')).not.toBeNull();
    expect(reference.children[1].querySelector('[data-slot="skills"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Actions for work laptop"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Rotate token");
    expect(reference.children[1].querySelector('button[aria-label="About skills and supported agents"]')).not.toBeNull();
    expect(container.textContent).toContain("Bind each machine once");
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "Add a machine")!;
    await act(async () => { add.click(); });
    expect(container.querySelector("form")).not.toBeNull();
  });

  describe("Add a machine and the keyboard (2026-12-28-ui-review-third-round-design.md, part 4)", () => {
    const named = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
    const open = async () => { render([binding]); named("Add a machine").focus(); await act(async () => { named("Add a machine").click(); }); };
    const escape = (init: KeyboardEventInit = {}) => act(async () => { container.querySelector("#task-export-label")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init })); });

    it("takes the focus into the field, and gives it back on Cancel", async () => {
      await open();
      expect(document.activeElement?.id).toBe("task-export-label");
      await act(async () => { named("Cancel").click(); });
      expect(container.querySelector("form")).toBeNull();
      expect(document.activeElement).toBe(named("Add a machine"));
    });
    it("closes on Escape, but not on the one that ends a composition", async () => {
      await open();
      await escape({ isComposing: true });
      expect(container.querySelector("form")).not.toBeNull();
      await escape();
      expect(container.querySelector("form")).toBeNull();
      expect(document.activeElement).toBe(named("Add a machine"));
    });
    it("keeps the second machine's copy result when the refreshed binding list arrives", async () => {
      const second = { ...binding, bindingId: "b2", label: "second machine" };
      vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => {}) } });
      await open();
      await submitBinding(second);
      const copy = container.querySelector<HTMLButtonElement>('button[aria-label="Copy setup line"]')!;
      await act(async () => { copy.click(); });
      expect(container.textContent).toContain("Copied");
      render([binding, second]);
      expect(container.textContent).toContain("Copied");
      expect(copy.isConnected).toBe(true);
    });

    it("does not take the focus, or offer Cancel, where the form is the first step of the page", () => {
      render([]);
      expect(document.activeElement).toBe(document.body);
      expect(named("Cancel")).toBeUndefined();
    });
  });

  it("keeps the first binding's setup line in its step after the page refreshes with that binding", async () => {
    await issueToken();
    render([binding]);
    expect(container.querySelector("ol > li pre")!.textContent).toContain("--token khx_••••••••cret");
  });
});
