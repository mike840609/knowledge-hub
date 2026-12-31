// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { CodeCorner, codeColour } from "@/components/knowledge/editor/inline-code-preview";
import { RECOLOUR_AFTER_MS, type CodeColour } from "@/components/knowledge/editor/code-colour";
import { RenderedEditor } from "@/components/knowledge/editor/rendered-editor";
import type { RenderedLinks } from "@/components/knowledge/rendered-links";
import { tableActions } from "@/components/knowledge/editor/table-actions";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { calloutKind } from "@/shared/markdown/remark-callouts";

// Editor Notion-parity spec, decisions 17-20, through the rendered editor.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const rect = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect;
const opened: MarkdownEditor[] = [];
const mounted: Root[] = [];
afterEach(async () => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
  localStorage.clear();
});

async function open(markdown: string) {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, onUserEdit() {}, onMarkdown() {}, allowImage: () => false, extraPlugins: [tableActions()] });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.focus();
  return { root, editor, view };
}
const CODES: Record<string, number> = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 };
function press(view: EditorView, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, "keyCode", { value: CODES[key] ?? 0 });
  view.dom.dispatchEvent(event);
  return event;
}
const caretAfter = (view: EditorView, text: string, nth = 0) => {
  let found = -1;
  let seen = 0;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes(text) && seen++ === nth) found = pos + node.text!.indexOf(text) + text.length;
  });
  expect(found).toBeGreaterThanOrEqual(0);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found)));
};
const links = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target, fragment, display }) => ({ kind, target, fragment, display }));

describe("toggle (17)", () => {
  const closed = "<details>\n<summary>Title</summary>\n\nBody [[Target]]\n\n</details>\n";
  it("Enter at the end of the summary opens a collapsed toggle and lands in the body's first line", async () => {
    const { editor, view } = await open(closed);
    caretAfter(view, "Title");
    expect(press(view, "Enter").defaultPrevented).toBe(true);
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(view.state.selection.$from.parent.textContent).toContain("Body");
    expect(view.state.selection.$from.parentOffset).toBe(0);
    expect(editor.getMarkdown().startsWith("<details open>")).toBe(true);
    expect(links(editor.getMarkdown())).toEqual(links(closed));
  });
  it("leaves an open toggle open and moves into the body", async () => {
    const { editor, view } = await open(closed.replace("<details>", "<details open>"));
    caretAfter(view, "Title");
    press(view, "Enter");
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(editor.getMarkdown().startsWith("<details open>")).toBe(true);
  });
  it("an empty summary keeps its placeholder and an existing toggle's Markdown is untouched", async () => {
    const { root, editor } = await open("<details>\n<summary></summary>\n\nBody\n\n</details>\n");
    expect(root.querySelector("summary")?.getAttribute("data-placeholder")).toBe("Details");
    const markdown = editor.getMarkdown();
    expect((await open(markdown)).editor.getMarkdown()).toBe(markdown);
  });
});

describe("table Tab (18)", () => {
  const table = "| A | B |\n| - | - |\n| one | two |\n| three | four |\n\nAfter [[Target]]\n";
  it("Tab in the last cell adds a row of the same width and enters its first cell, in one undo step", async () => {
    const { root, editor, view } = await open(table);
    caretAfter(view, "four");
    expect(press(view, "Tab").defaultPrevented).toBe(true);
    expect(root.querySelectorAll("tr")).toHaveLength(4);
    expect(root.querySelectorAll("tr")[3].children).toHaveLength(2);
    expect(view.state.selection.$from.parent.textContent).toBe("");
    expect(view.state.selection.$from.node(view.state.selection.$from.depth - 1).type.name).toBe("table_cell");
    expect(view.state.selection.$from.index(view.state.selection.$from.depth - 2)).toBe(0);
    view.dispatch(view.state.tr.insertText("five"));
    expect(editor.getMarkdown()).toContain("| five");
    expect(links(editor.getMarkdown())).toEqual(links(table));
    undo(view.state, view.dispatch);
    undo(view.state, view.dispatch);
    expect(root.querySelectorAll("tr")).toHaveLength(3);
  });
  it("Tab elsewhere only moves; Shift-Tab is unchanged and adds nothing", async () => {
    const { root, view } = await open(table);
    caretAfter(view, "one");
    press(view, "Tab");
    expect(root.querySelectorAll("tr")).toHaveLength(3);
    expect(view.state.selection.$from.parent.textContent).toBe("two");
    caretAfter(view, "one");
    press(view, "Tab", { shiftKey: true });
    expect(root.querySelectorAll("tr")).toHaveLength(3);
  });
});

describe("code block keys (19)", () => {
  const code = "```js\nconst a = 1;\nconst b = 2;\n```\n\nSee [[Target]]\n";
  it("Tab inserts two spaces at the caret; Shift-Tab removes them", async () => {
    const { editor, view } = await open(code);
    caretAfter(view, "const a");
    expect(press(view, "Tab").defaultPrevented).toBe(true);
    expect(editor.getMarkdown()).toContain("const a   = 1;");
    // Shift-Tab takes leading spaces only: the caret is mid-line, and the line has none.
    expect(press(view, "Tab", { shiftKey: true }).defaultPrevented).toBe(true);
    expect(editor.getMarkdown()).toContain("const a   = 1;");
    expect(editor.getMarkdown()).toContain("const b = 2;");
    expect(links(editor.getMarkdown())).toEqual(links(code));
  });
  it("Shift-Tab at the very start, before a leading empty line, leaves the next line alone", async () => {
    const { editor, view } = await open("```\n\n  two\n```\n");
    let at = 0;
    view.state.doc.descendants((node, pos) => { if (node.type.name === "code_block") at = pos + 1; });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
    press(view, "Tab", { shiftKey: true });
    expect(editor.getMarkdown()).toContain("\n  two\n");
  });
  it("indents every selected line and outdents up to two spaces of each", async () => {
    const { editor, view } = await open("```\none\n   two\nthree\n```\n");
    let from = 0;
    let to = 0;
    view.state.doc.descendants((node, pos) => { if (node.type.name === "code_block") { from = pos + 2; to = pos + node.nodeSize - 2; } });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    press(view, "Tab");
    expect(editor.getMarkdown()).toContain("```\n  one\n     two\n  three\n```");
    press(view, "Tab", { shiftKey: true });
    expect(editor.getMarkdown()).toContain("```\none\n   two\nthree\n```");
    press(view, "Tab", { shiftKey: true });
    expect(editor.getMarkdown()).toContain("```\none\n two\nthree\n```");
  });
  it("does not bind Tab outside a code block", async () => {
    const { view } = await open("plain\n");
    caretAfter(view, "plain");
    expect(press(view, "Tab").defaultPrevented).toBe(false);
    expect(view.state.doc.textContent).toBe("plain");
  });
  it("ignores Tab while the field it goes to is not editable", async () => {
    const { editor, view } = await open(code);
    editor.action(ctx => ctx.get(editorViewCtx).setProps({ editable: () => false }));
    caretAfter(view, "const a");
    expect(press(view, "Tab").defaultPrevented).toBe(false);
  });
});

describe("code language field (19), a block edited where it stands (live code block spec)", () => {
  function mount(markdown: string, colourCode?: CodeColour, { editable = true, corner = true, links }: { editable?: boolean; corner?: boolean; links?: RenderedLinks } = {}) {
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    mounted.push(root);
    let ready!: (editor: MarkdownEditor) => void;
    const built = new Promise<MarkdownEditor>(resolve => { ready = resolve; });
    const props = (colour?: CodeColour) => createElement(RenderedEditor, {
      workspaceId: "00000000-0000-4000-8000-000000000001", markdown, editable, links, renderCode: code => createElement("div", { "data-fake-preview": "" }, code),
      renderCorner: corner ? (code, language, onLanguage, extra) => createElement(CodeCorner, { code, language, onLanguage }, extra) : undefined, colourCode: colour,
      onReady: editor => ready(editor), onFail() {}, onUserEdit() {}, onMarkdown() {},
    });
    act(() => root.render(props(colourCode)));
    return { container, built, colour: (colour: CodeColour) => act(() => root.render(props(colour))) };
  }
  const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const field = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[aria-label="Language"]');
  // As the browser sets it, so React sees the change; `inputType` says whether it was typed or picked from the list.
  const enter = (input: HTMLInputElement, value: string, inputType?: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(inputType ? new InputEvent("input", { bubbles: true, inputType }) : new Event("input", { bubbles: true }));
  });
  const key = (input: HTMLInputElement, name: string) => act(() => { input.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); });
  const buttons = (container: HTMLElement) => [...container.querySelectorAll("button")].map(button => button.textContent || button.getAttribute("aria-label"));
  it("a code block is its code: editable, with the language and Copy in its corner and no Edit code (decisions 1, 4)", async () => {
    const { container, built } = mount("```js\nconst a = 1;\n```\n");
    await built;
    await flush();
    const pre = container.querySelector<HTMLElement>("pre")!;
    expect(pre.hidden).toBe(false);
    expect(pre.textContent).toBe("const a = 1;");
    expect(container.querySelector("[data-fake-preview]")).toBeNull();
    expect(field(container)).not.toBeNull();
    expect(buttons(container)).toContain("Copy code");
    expect(buttons(container)).not.toContain("Edit code");
    expect(buttons(container)).not.toContain("Done editing code");
  });
  it("a code block and a link that go leave what stands in the later ones as it is, a drawn diagram included", async () => {
    const { container, built } = mount("```js\nconst a = 1;\n```\n\nSee [[One]].\n\n```mermaid\nflowchart LR\nA --> B\n```\n\nThen [[Two]].\n", undefined, { links: {} });
    const view = (await built).action(ctx => ctx.get(editorViewCtx));
    await flush();
    const diagram = container.querySelector("[data-fake-preview]")!, links = () => [...container.querySelectorAll("[data-kh-wiki-raw]")].map(link => link.firstElementChild!);
    expect(diagram.textContent).toContain("flowchart");
    const [, two] = links();
    expect(two.textContent).toContain("Two");
    act(() => view.dispatch(view.state.tr.delete(0, view.state.doc.child(0).nodeSize + view.state.doc.child(1).nodeSize)));
    await flush();
    expect(field(container)).toBeNull();
    expect(container.querySelector("[data-fake-preview]")).toBe(diagram);
    expect(links()).toHaveLength(1);
    expect(links()[0]).toBe(two);
  });
  it("takes a picked language at once, a typed one on Enter, and writes none for Plain text (decision 8)", async () => {
    const markdown = "```js\nconst a = 1;\n```\n\nSee [[Target]]\n";
    const { container, built } = mount(markdown);
    const editor = await built;
    await flush();
    const input = field(container)!;
    expect(input.value).toBe("js");
    const suggestions = [...container.querySelectorAll(`datalist[id="${input.getAttribute("list")}"] option`)].map(option => option.getAttribute("value"));
    expect(suggestions[0]).toBe("Plain text");
    expect(suggestions).toContain("python");
    expect(suggestions).toContain("dockerfile");
    // Picked from the list: written at once.
    enter(input, "python");
    await flush();
    expect(editor.getMarkdown()).toContain("```python\nconst a = 1;\n```");
    expect(links(editor.getMarkdown())).toEqual(links(markdown));
    // Typed: only a draft until Enter; a language the highlighter lacks is a fence word all the same.
    enter(input, "my-lang", "insertText");
    expect(editor.getMarkdown()).toContain("```python\n");
    key(input, "Enter");
    await flush();
    expect(editor.getMarkdown()).toContain("```my-lang\nconst a = 1;\n```");
    // A word a fence cannot hold is not written, and the field shows the language again.
    enter(input, "c sharp", "insertText");
    key(input, "Enter");
    await flush();
    expect(editor.getMarkdown()).toContain("```my-lang\n");
    expect(input.value).toBe("my-lang");
    // Escape puts the language back.
    enter(input, "ruby", "insertText");
    key(input, "Escape");
    expect(input.value).toBe("my-lang");
    expect(editor.getMarkdown()).toContain("```my-lang\n");
    // Plain text, picked or emptied, writes a fence with none.
    enter(input, "Plain text");
    await flush();
    expect(editor.getMarkdown()).toContain("```\nconst a = 1;\n```");
    expect(input.value).toBe("Plain text");
    expect(links(editor.getMarkdown())).toEqual(links(markdown));
  });
  it("a language taken in the field is the one a new block starts with (decision 14)", async () => {
    const { container, built } = mount("```js\nconst a = 1;\n```\n\nAfter\n");
    const editor = await built;
    await flush();
    const input = field(container)!;
    act(() => input.focus());
    enter(input, "go", "insertText");
    key(input, "Enter");
    await flush();
    expect(localStorage.getItem("kh:code-language")).toBe("go");
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    act(() => { view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))); press(view, "Enter"); view.dispatch(view.state.tr.insertText("```")); press(view, "Enter"); });
    expect(editor.getMarkdown()).toBe("```go\nconst a = 1;\n```\n\nAfter\n\n```go\n```\n");
  });
  it("takes a typed language when the field is left, and nothing after Escape", async () => {
    const { container, built } = mount("```js\nconst a = 1;\n```\n");
    const editor = await built;
    await flush();
    const input = field(container)!;
    act(() => input.focus());
    enter(input, "ts", "insertText");
    act(() => input.blur());
    expect(editor.getMarkdown()).toContain("```ts\n");
    act(() => input.focus());
    enter(input, "go", "insertText");
    key(input, "Escape");
    act(() => input.blur());
    expect(editor.getMarkdown()).toContain("```ts\n");
  });
  it("colours the code as the reader nests it, and leaves the Markdown as it was (decision 2)", async () => {
    const markdown = "```js\nconst a = `x${b}`;\n```\n";
    const { container, built } = mount(markdown, codeColour);
    const editor = await built;
    await flush();
    const code = container.querySelector("pre code")!;
    expect(code.querySelector(".hljs-keyword")?.textContent).toBe("const");
    // The reader's nesting: the substitution inside the string, as `rehypeCodeHighlight` draws it.
    expect(code.querySelector(".hljs-string .hljs-subst")?.textContent).toBe("${b}");
    expect(code.textContent).toBe("const a = `x${b}`;");
    expect(editor.getMarkdown()).toBe(markdown);
  });
  it("is plain until the highlighter arrives, and coloured once it does (decision 3)", async () => {
    const { container, built, colour } = mount("```python\ndef f(): pass\n```\n");
    await built;
    await flush();
    expect(container.querySelector("pre code span")).toBeNull();
    colour(codeColour);
    await flush();
    expect(container.querySelector("pre code .hljs-keyword")?.textContent).toBe("def");
  });
  it("colours large documents one nearby fence at a time, leaving all text available", async () => {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal("IntersectionObserver", class {
      elements = new Set<Element>();
      constructor(private notify: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
      observe(target: Element) {
        this.elements.add(target);
        observers.set(target, () => this.notify([{ target, isIntersecting: true }]));
      }
      disconnect() { this.elements.forEach(element => observers.delete(element)); }
    });
    try {
      const text = "x".repeat(12_000) + "\n\n```js\nlet a = 1;\n```\n\n```js\nconst b = 2;\n```\n";
      const { container, built } = mount(text, codeColour);
      const editor = await built;
      await flush();
      const blocks = container.querySelectorAll("pre code");
      expect(blocks).toHaveLength(2);
      expect(container.querySelector("pre code span")).toBeNull();
      const reveal = (block: Element) => act(() => {
        const target = [...observers.keys()].find(element => element.contains(block))!;
        observers.get(target)!();
      });
      reveal(blocks[1]);
      expect(blocks[1].querySelector(".hljs-keyword")?.textContent).toBe("const");
      expect(blocks[0].querySelector("span")).toBeNull();
      reveal(blocks[0]);
      expect(blocks[0].querySelector(".hljs-keyword")?.textContent).toBe("let");
      expect(editor.getMarkdown()).toBe(text);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("leaves a block plain past the reader's limits and in a language it does not have", async () => {
    const { container, built } = mount(`\`\`\`js\n${"x;\n".repeat(7000)}\`\`\`\n\n\`\`\`klingon\nqapla\n\`\`\`\n`, codeColour);
    await built;
    await flush();
    expect(container.querySelectorAll("pre code span")).toHaveLength(0);
  });
  it("spends the document's budget as the reader does: a block it passes by for its size costs nothing (decision 2)", async () => {
    // Over the block limit, so passed by; then a block that fits in what is left only if the first cost nothing.
    const tooBig = `[${"1,".repeat(45_000)}1]`;
    const fits = "const a = 1;\n".repeat(1_000);
    const { container, built } = mount(`\`\`\`json\n${tooBig}\n\`\`\`\n\n\`\`\`js\n${fits}\`\`\`\n`, codeColour);
    await built;
    await flush();
    const [json, js] = container.querySelectorAll("pre code");
    expect(json.querySelector("span")).toBeNull();
    expect(js.querySelector(".hljs-keyword")?.textContent).toBe("const");
  });
  it("keeps a block's colour while it is typed in, and colours it again once typing pauses (decisions 2, 3)", async () => {
    const { container, built } = mount("```js\nlet a = 1;\n```\n", codeColour);
    const editor = await built;
    await flush();
    const view = editor.action(ctx => ctx.get(editorViewCtx));
    act(() => view.dispatch(view.state.tr.insertText("const b = 2;\n", 1)));
    const code = () => container.querySelector("pre code")!;
    // The old colour, moved with the edit; the new keyword waits.
    expect([...code().querySelectorAll(".hljs-keyword")].map(node => node.textContent)).toEqual(["let"]);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, RECOLOUR_AFTER_MS + 50)); });
    expect([...code().querySelectorAll(".hljs-keyword")].map(node => node.textContent)).toEqual(["const", "let"]);
    expect(editor.getMarkdown()).toBe("```js\nconst b = 2;\nlet a = 1;\n```\n");
  });
  it("a locked document's language field only reads (decision 8)", async () => {
    const { container, built } = mount("```js\nconst a = 1;\n```\n", undefined, { editable: false });
    const editor = await built;
    await flush();
    const input = field(container)!;
    expect(input.readOnly).toBe(true);
    act(() => input.focus());
    key(input, "Enter");
    act(() => input.blur());
    expect(editor.getMarkdown()).toBe("```js\nconst a = 1;\n```\n");
  });
  it("an open diagram can be closed while the corner has not loaded (decision 5)", async () => {
    const { container, built } = mount("```mermaid\nflowchart LR\nA --> B\n```\n\nAfter\n", undefined, { corner: false });
    const editor = await built;
    await flush();
    act(() => { container.querySelector("[data-fake-preview]")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); });
    await flush();
    expect(field(container)).toBeNull();
    const v = editor.action(ctx => ctx.get(editorViewCtx));
    act(() => { v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc))); [...container.querySelectorAll("button")].find(b => b.textContent === "Done editing code")!.click(); });
    await flush();
    expect(container.querySelector<HTMLElement>("pre")!.hidden).toBe(true);
  });
  it("a diagram keeps its two states: drawn, then its code on a press, then drawn again on Done (decision 5)", async () => {
    const { container, built } = mount("```mermaid\nflowchart LR\nA --> B\n```\n\nAfter\n");
    const editor = await built;
    await flush();
    expect(container.querySelector<HTMLElement>("pre")!.hidden).toBe(true);
    expect(field(container)).toBeNull();
    const preview = container.querySelector<HTMLElement>("[data-fake-preview]")!;
    act(() => { preview.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); });
    await flush();
    expect(container.querySelector<HTMLElement>("pre")!.hidden).toBe(false);
    expect(field(container)).not.toBeNull();
    // With the caret out of the block, as a click on the button leaves it.
    const v = editor.action(ctx => ctx.get(editorViewCtx));
    act(() => { v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc))); [...container.querySelectorAll("button")].find(b => b.textContent === "Done editing code")!.click(); });
    await flush();
    expect(container.querySelector<HTMLElement>("pre")!.hidden).toBe(true);
    expect(buttons(container)).toContain("Edit code");
  });
  it("a block made a diagram stays open until it is closed, and one made code again is its code", async () => {
    const { container, built } = mount("```js\nflowchart LR\n```\n");
    const editor = await built;
    await flush();
    const change = (language: string) => act(() => { const v = editor.action(ctx => ctx.get(editorViewCtx)); v.dispatch(v.state.tr.setNodeMarkup(0, undefined, { ...v.state.doc.firstChild!.attrs, language })); });
    change("mermaid");
    await flush();
    expect(container.querySelector<HTMLElement>("pre")!.hidden).toBe(false);
    expect(buttons(container)).toContain("Done editing code");
    change("js");
    await flush();
    expect(container.querySelector<HTMLElement>("pre")!.hidden).toBe(false);
    expect(buttons(container)).not.toContain("Done editing code");
  });
});

describe("code block keys (live code block spec, part 3)", () => {
  const codeAt = (view: EditorView) => { let found: { pos: number; language: string; text: string } | null = null; view.state.doc.descendants((node, pos) => { if (!found && node.type.name === "code_block") found = { pos, language: String(node.attrs.language), text: node.textContent }; return !found; }); return found as { pos: number; language: string; text: string } | null; };
  /** A paragraph after `Intro` holding `line`, the caret at its end: written by a transaction, so no input rule runs. */
  async function lineAfterIntro(line: string) {
    const opened = await open("Intro\n\nSee [[Target]]\n");
    caretAfter(opened.view, "Intro");
    press(opened.view, "Enter");
    opened.view.dispatch(opened.view.state.tr.insertText(line));
    return opened;
  }
  it.each([["```py", "py"], ["```", ""], ["```c++", "c++"]])("Enter after %s alone makes a code block of that language, the caret in it (decision 10)", async (line, language) => {
    const { editor, view } = await lineAfterIntro(line);
    expect(press(view, "Enter").defaultPrevented).toBe(true);
    expect(codeAt(view)).toMatchObject({ language, text: "" });
    expect(view.state.selection.$from.parent.type.name).toBe("code_block");
    view.dispatch(view.state.tr.insertText("x = 1"));
    expect(editor.getMarkdown()).toContain(`\`\`\`${language}\nx = 1\n\`\`\``);
    expect(links(editor.getMarkdown())).toEqual(links("See [[Target]]"));
  });
  it.each(["```a b", "x```py", "```py`"])("Enter after %s is a plain Enter", async (line) => {
    const { view } = await lineAfterIntro(line);
    press(view, "Enter");
    expect(codeAt(view)).toBeNull();
  });
  it("Enter after ``` in a list item's first line is the list's own Enter: a code block cannot open an item", async () => {
    const { view } = await open("- x\n");
    caretAfter(view, "x");
    view.dispatch(view.state.tr.insertText("```js", view.state.selection.from - 1, view.state.selection.from));
    press(view, "Enter");
    expect(codeAt(view)).toBeNull();
  });
  it("Mod-a in a code block selects its code first, then the document (decision 11)", async () => {
    const { view } = await open("Intro\n\n```js\nconst a = 1;\nconst b = 2;\n```\n\nOutro\n");
    caretAfter(view, "const a");
    press(view, "a", { ctrlKey: true });
    const code = codeAt(view)!;
    expect(view.state.selection.from).toBe(code.pos + 1);
    expect(view.state.doc.textBetween(view.state.selection.from, view.state.selection.to)).toBe("const a = 1;\nconst b = 2;");
    press(view, "a", { ctrlKey: true });
    expect(view.state.selection.from).toBe(0);
    expect(view.state.selection.to).toBe(view.state.doc.content.size);
  });
  it("Backspace in an empty code block makes it an empty paragraph (decision 12)", async () => {
    const { editor, view } = await open("Intro\n\n```js\n```\n\nSee [[Target]]\n");
    const code = codeAt(view)!;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, code.pos + 1)));
    expect(press(view, "Backspace").defaultPrevented).toBe(true);
    expect(codeAt(view)).toBeNull();
    expect(view.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(view.state.selection.$from.parent.content.size).toBe(0);
    expect(editor.getMarkdown()).not.toContain("```");
    expect(links(editor.getMarkdown())).toEqual(links("See [[Target]]"));
  });
  it("Backspace at the start of a code block holding code does not pour it into the paragraph before", async () => {
    const markdown = "Intro\n\n```js\nconst a = 1;\n```\n";
    const { editor, view } = await open(markdown);
    const code = codeAt(view)!;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, code.pos + 1)));
    expect(press(view, "Backspace").defaultPrevented).toBe(true);
    expect(codeAt(view)).toMatchObject({ language: "js", text: "const a = 1;" });
    expect(editor.getMarkdown()).toBe(markdown);
  });
});

describe("callout type menu (20)", () => {
  const callout = "> [!NOTE]\n> See [[Target]] and [site](https://example.com)\n";
  const label = (root: HTMLElement) => root.querySelector<HTMLButtonElement>(".kh-callout-title button")!;
  const menu = () => document.querySelector<HTMLElement>(".kh-callout-menu")!;
  it("the label is a button that opens a menu of the five kinds, the current one checked", async () => {
    const { root } = await open(callout);
    expect(label(root).getAttribute("aria-haspopup")).toBe("menu");
    expect(document.querySelector(".kh-callout-menu")).toBeNull();
    label(root).click();
    expect(menu().hidden).toBe(false);
    expect(label(root).getAttribute("aria-expanded")).toBe("true");
    const rows = [...menu().querySelectorAll("button")];
    expect(rows.map(row => row.textContent)).toEqual(["Note", "Tip", "Important", "Warning", "Caution"]);
    expect(rows.map(row => row.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false", "false"]);
    expect(document.activeElement).toBe(rows[0]);
  });
  it.each(["Tip", "Important", "Warning", "Caution"])("choosing %s rewrites only the marker, and keeps the links", async (kind) => {
    const { root, editor } = await open(callout);
    label(root).click();
    [...menu().querySelectorAll("button")].find(row => row.textContent === kind)!.click();
    const markdown = editor.getMarkdown();
    expect(markdown).toContain(`[!${kind.toUpperCase()}]`);
    expect(markdown).not.toContain("NOTE");
    expect(markdown).toContain("See [[Target]] and [site](https://example.com)");
    expect(links(markdown)).toEqual(links(callout));
    expect(menu().hidden).toBe(true);
    expect(label(root).textContent).toBe(kind);
    const reopened = await open(markdown);
    expect(reopened.root.querySelector("blockquote")?.getAttribute("data-callout")).toBe(kind.toLowerCase());
    expect(calloutKind(`[!${kind.toUpperCase()}]`)).toBe(kind.toLowerCase());
  });
  it("is keyboard navigable: arrows move, Enter chooses, Escape closes it first and returns to the label", async () => {
    const { root, editor, view } = await open(callout);
    label(root).focus();
    label(root).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(menu().hidden).toBe(false);
    const rows = [...menu().querySelectorAll("button")];
    const down = () => menu().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    // The row in force is the target of the key, as in the browser.
    rows[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(rows[1]);
    rows[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
    rows[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(rows[4]);
    void down;
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    rows[4].dispatchEvent(escape);
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(label(root));
    // The block stays as it was: Escape closed the menu and nothing else.
    expect(view.state.selection.constructor.name).not.toBe("NodeSelection");
    expect(editor.getMarkdown()).toContain("NOTE");
  });
  it("one undo step puts the old kind back", async () => {
    const { root, editor, view } = await open(callout);
    label(root).click();
    [...menu().querySelectorAll("button")].find(row => row.textContent === "Warning")!.click();
    undo(view.state, view.dispatch);
    expect(editor.getMarkdown()).toContain("NOTE");
  });
});

// The 2026-11-17 code press must not swallow a control the rendered block itself draws (the source
// disclosure of a diagram, a link). Those are what the reader/editor code block already offers.
it("leaves a control inside the rendered code block alone", async () => {
  const markdown = "```mermaid\nflowchart LR\nA --> B\n```\n";
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  mounted.push(root);
  let ready!: (editor: MarkdownEditor) => void;
  const built = new Promise<MarkdownEditor>(resolve => { ready = resolve; });
  act(() => root.render(createElement(RenderedEditor, {
    workspaceId: "00000000-0000-4000-8000-000000000001", markdown, editable: true,
    renderCode: code => createElement("details", null, createElement("summary", null, "Source"), createElement("pre", null, code)),
    renderCorner: (code, language, onLanguage, extra) => createElement(CodeCorner, { code, language, onLanguage }, extra),
    onReady: editor => ready(editor), onFail() {}, onUserEdit() {}, onMarkdown() {},
  })));
  await built;
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const summary = container.querySelector("summary")!;
  act(() => { summary.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(container.querySelector('input[aria-label="Language"]')).toBeNull();
});
