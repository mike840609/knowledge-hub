// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { blockGutter, gutterFits } from "@/components/knowledge/editor/block-gutter";
import { slashCommands } from "@/components/knowledge/editor/slash-commands";

const rect = (top: number, bottom: number) => ({ x: 20, y: top, left: 20, right: 600, top, bottom, width: 580, height: bottom - top, toJSON: () => ({}) }) as DOMRect;
// jsdom has no layout or native scrolling; an unowned drop has no hit target.
document.elementFromPoint = () => null;
window.scrollBy = () => {};
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect(0, 0);
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });
async function open(reveal = true, mount?: HTMLElement) {
  return openWith('First\n\nSecond\n\nThird', reveal, undefined, undefined, mount);
}
async function openWith(markdown: string, reveal = true, comment?: Parameters<typeof blockGutter>[0], linkTo?: () => string, mount = document.body) {
  const root = mount.appendChild(document.createElement('div'));
  const editor = await createMarkdownEditor({ root, markdown, className: 'kh-editor', ariaLabel: 'Content', editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false, extraPlugins: [blockGutter(comment, linkTo)] });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.dom.getBoundingClientRect = () => rect(40, 300);
  [...view.dom.children].forEach((child, index) => { child.getBoundingClientRect = () => rect(40 + index * 60, 80 + index * 60); });
  view.focus();
  if (reveal) view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', altKey: true, bubbles: true, cancelable: true }));
  return { editor, view };
}
const caretAfter = (view: import("@milkdown/kit/prose/view").EditorView, text: string) => {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text) + text.length;
  });
  expect(found).toBeGreaterThanOrEqual(0);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found)));
};
const button = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
function drag(type: string, target: Element, y = 220, x = 150, altKey = false) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, altKey });
  Object.defineProperty(event, 'dataTransfer', { value: { setData() {}, getData() { return ""; }, files: [], types: ["application/x-kh-editor-block"], setDragImage() {}, effectAllowed: '', dropEffect: '' } });
  target.dispatchEvent(event);
  return (event as DragEvent).dataTransfer!;
}

it('offers + for the focused block, inserts below, and does not put controls into Markdown', async () => {
  const { editor, view } = await open();
  expect(document.querySelector<HTMLElement>('.kh-block-gutter')!.hidden).toBe(false);
  button('Add block below').click();
  expect(view.state.doc.child(1).textContent).toBe('');
  expect(view.state.selection.$from.index(0)).toBe(1);
  expect(editor.getMarkdown()).not.toMatch(/Add paragraph|Move block/);
});

it('offers bounded move actions and moves the selected block down', async () => {
  const { editor } = await open();
  button('Move block').click();
  const items = document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
  expect([...items].map((item) => item.textContent)).toEqual(['Turn into', 'Duplicate', 'Delete', 'Move up', 'Move down']);
  const up = [...items].find((item) => item.textContent === 'Move up')!;
  const down = [...items].find((item) => item.textContent === 'Move down')!;
  expect(up.disabled).toBe(true);
  expect(down.disabled).toBe(false);
  down.click();
  expect(editor.getMarkdown()).toMatch(/Second[\s\S]*First[\s\S]*Third/);
});

it('offers Comment for the current block without a text selection when review is available', async () => {
  let available = false;
  const run = vi.fn();
  const { view } = await openWith('First\n\nSecond', true, { available: () => available, run });
  button('Move block').click();
  expect(menuItem('Comment')).toBeUndefined();
  button('Move block').click();
  available = true;
  button('Move block').click();
  expect(view.state.selection.empty).toBe(true);
  menuItem('Comment')!.click();
  expect(run).toHaveBeenCalledWith(view, 0);
  expect(document.querySelector<HTMLElement>('.kh-block-move-menu')!.hidden).toBe(true);
});

it('turns a block into a heading from the gutter menu', async () => {
  const { editor } = await open();
  button('Move block').click();
  const turn = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Turn into')!;
  turn.click();
  expect(document.querySelector<HTMLElement>('[role="menu"]')!.getAttribute('aria-label')).toBe('Turn block into');
  const heading = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Heading 2')!;
  expect(heading.disabled).toBe(false);
  heading.click();
  expect(editor.getMarkdown()).toMatch(/^## First/m);
});

it('duplicates and deletes a block from the gutter menu', async () => {
  const { editor } = await open();
  button('Move block').click();
  const duplicate = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Duplicate')!;
  duplicate.click();
  expect(editor.getMarkdown()).toMatch(/First\n\nFirst\n\nSecond/);
  button('Move block').click();
  const remove = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Delete')!;
  remove.click();
  expect(editor.getMarkdown()).toMatch(/^First\n\nSecond/m);
});

it('moves only on an in-editor drop and cancels when the document changes during a drag', async () => {
  const { editor, view } = await open();
  const original = editor.getMarkdown();
  drag('dragstart', button('Move block'));
  expect(view.dom.querySelector('.kh-block-drag-source')).not.toBeNull();
  drag('dragover', view.dom);
  expect(document.querySelector<HTMLElement>('.kh-block-drop-line')!.hidden).toBe(false);
  drag('drop', view.dom);
  expect(view.dom.querySelector('.kh-block-drag-source')).toBeNull();
  expect(editor.getMarkdown()).toMatch(/Second[\s\S]*Third[\s\S]*First/);
  editor.replaceMarkdown(original);
  editor.focusStart();
  drag('dragstart', button('Move block'));
  drag('dragover', view.dom);
  drag('drop', document.body, 220, 1000);
  expect(view.dom.querySelector('.kh-block-drag-source')).toBeNull();
  expect(editor.getMarkdown()).toBe(original);
  drag('dragstart', button('Move block'));
  drag('dragover', view.dom);
  editor.replaceMarkdown('Replacement');
  drag('drop', view.dom);
  expect(editor.getMarkdown()).toBe('Replacement\n');
});

it('hides controls when made read-only and removes all overlays on destruction', async () => {
  const { editor } = await open();
  editor.setEditable(false);
  expect(document.querySelector<HTMLElement>('.kh-block-gutter')!.hidden).toBe(true);
  const original = editor.getMarkdown();
  button('Add block below').click();
  expect(editor.getMarkdown()).toBe(original);
  await editor.destroy(); opened.splice(opened.indexOf(editor), 1);
  expect(document.querySelector('.kh-block-gutter')).toBeNull();
  expect(document.querySelector('.kh-block-move-menu')).toBeNull();
  expect(document.querySelector('.kh-block-drop-line')).toBeNull();
});

it('opens block actions from the phone bar and leaves the gutter off the text on touch', async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(hover: none) and (pointer: coarse)" }));
  const { view } = await open(false);
  const toolbar = document.querySelector<HTMLElement>(".kh-block-gutter")!;
  expect(toolbar.hidden).toBe(true);
  view.dom.dispatchEvent(new CustomEvent("kh:block-actions"));
  const menu = document.querySelector<HTMLElement>(".kh-block-move-menu")!;
  expect(menu.hidden).toBe(false);
  expect(document.activeElement?.getAttribute("role")).toBe("menuitem");
});

it('reaches block actions directly by keyboard and returns to the editor with Escape', async () => {
  const { view } = await open();
  view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', altKey: true, bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(button('Add block below'));
  button('Move block').focus();
  button('Move block').click();
  const turn = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Turn into')!;
  expect(document.activeElement).toBe(turn);
  // Escape in the submenu comes back to the block menu, not all the way out.
  turn.click();
  const back = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => item.textContent === 'Back')!;
  expect(document.activeElement).toBe(back);
  back.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(document.activeElement?.textContent).toBe('Turn into');
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(button('Move block'));
  expect(document.querySelector<HTMLElement>('.kh-block-move-menu')!.hidden).toBe(true);
});

it('reveals controls only in the left gutter, not on focus, typing or prose hover', async () => {
  const { view } = await open(false);
  const toolbar = document.querySelector<HTMLElement>('.kh-block-gutter')!;
  expect(toolbar.hidden).toBe(true);
  const hover = async (x: number) => {
    view.dom.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: 60, bubbles: true }));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  };
  await hover(200);
  expect(toolbar.hidden).toBe(true);
  await hover(25);
  expect(toolbar.hidden).toBe(false);
  await hover(200);
  expect(toolbar.hidden).toBe(true);
  view.dispatch(view.state.tr.insertText('Text'));
  expect(toolbar.hidden).toBe(true);
});

it('keeps the controls inside the pane when the gutter hangs past its left edge', async () => {
  const pane = document.body.appendChild(document.createElement('div'));
  pane.className = 'kh-document-pane';
  pane.getBoundingClientRect = () => ({ ...rect(0, 900), left: 100, x: 100 });
  const root = pane.appendChild(document.createElement('div'));
  const editor = await createMarkdownEditor({ root, markdown: 'First', className: 'kh-editor', ariaLabel: 'Content', editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false, extraPlugins: [blockGutter()] });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  // The text starts 24px inside the pane; the 56px gutter begins 32px before the pane does.
  view.dom.getBoundingClientRect = () => ({ ...rect(40, 300), left: 68, x: 68 });
  (view.dom.firstElementChild as HTMLElement).getBoundingClientRect = () => rect(40, 80);
  view.focus();
  view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', altKey: true, bubbles: true, cancelable: true }));
  expect(document.querySelector<HTMLElement>('.kh-block-gutter')!.style.left).toBe('104px');
});

async function openWithList(markdown = 'First\n\nSecond', at?: string) {
  const root = document.body.appendChild(document.createElement('div'));
  const slash = slashCommands();
  const editor = await createMarkdownEditor({ root, markdown, className: 'kh-editor', ariaLabel: 'Content', editable: true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false, extraPlugins: [...slash.plugins, blockGutter()], configure: slash.configure });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.dom.getBoundingClientRect = () => rect(40, 300);
  [...view.dom.children].forEach((child, index) => { child.getBoundingClientRect = () => rect(40 + index * 60, 80 + index * 60); });
  view.focus();
  if (at) caretAfter(view, at);
  view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', altKey: true, bubbles: true, cancelable: true }));
  button('Add block below').click();
  const list = document.querySelector<HTMLElement>('.kh-slash-menu')!;
  const press = (name: string) => view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  return { editor, view, list, press };
}

// Decision 15 (deviation): + writes a visible "/" on the new line; the list it opens is a typed "/"'s.
it('+ opens the "/" list on a new line holding a "/", and Escape takes back the lone "/" leaving the caret there', async () => {
  const { editor, view, list, press } = await openWithList();
  expect(list.hidden).toBe(false);
  expect(view.state.doc.child(1).textContent).toBe('/');
  press('Escape');
  expect(list.hidden).toBe(true);
  expect(view.state.doc.childCount).toBe(3);
  expect(view.state.selection.$from.index(0)).toBe(1);
  expect(view.state.doc.child(1).textContent).toBe('');
  expect(editor.getMarkdown()).not.toMatch(/^\/|\n\/\n/);
});

it('+ then "Title" keeps "Title" in sight as the "/Title" query, and Escape keeps it as text', async () => {
  const { editor, view, list, press } = await openWithList();
  view.dispatch(view.state.tr.insertText('Title'));
  // The query is on the page, as a typed "/Title" is: what Enter would pick is in the list beside it.
  expect(view.dom.children[1].textContent).toBe('/Title');
  expect(list.hidden).toBe(false);
  expect([...list.querySelectorAll('[role="option"]')].map(row => row.textContent)).toEqual(['Heading 1Large heading#', 'Heading 2Section heading##', 'Heading 3Small heading###']);
  press('Escape');
  expect(list.hidden).toBe(true);
  expect(view.state.doc.child(1).textContent).toBe('/Title');
  expect(editor.getMarkdown()).toBe('First\n\n/Title\n\nSecond\n');
});

it('+ then "h2" and Enter makes a Heading 2', async () => {
  const { editor, view, list, press } = await openWithList();
  view.dispatch(view.state.tr.insertText('h2'));
  press('Enter');
  expect(list.hidden).toBe(true);
  expect(view.state.doc.child(1).type.name).toBe('heading');
  expect(view.state.doc.child(1).attrs.level).toBe(2);
  view.dispatch(view.state.tr.insertText('Picked'));
  expect(editor.getMarkdown()).toBe('First\n\n## Picked\n\nSecond\n');
});

// List commands spec, decision 4: + on an item adds an empty item below and opens the "/" list on it, as on a paragraph.
it("plus on an item writes a slash", async () => {
  const { view, list } = await openWithList("- a\n- b\n- c\n", "b");
  const items = view.state.doc.firstChild!;
  expect(items.childCount).toBe(4);
  expect(items.child(2).textContent).toBe("/");
  expect(view.state.selection.$from.node(-1)).toBe(items.child(2));
  expect(list.hidden).toBe(false);
});

it("dismissing takes the slash back", async () => {
  const { editor, view, list, press } = await openWithList("- a\n- b\n- c\n", "b");
  press("Escape");
  expect(list.hidden).toBe(true);
  expect(view.state.doc.firstChild!.child(2).textContent).toBe("");
  expect(view.state.selection.$from.node(-1)).toBe(view.state.doc.firstChild!.child(2));
  // This editor writes an empty item as `- <br />`, the brief's `- `.
  expect(editor.getMarkdown()).toBe("- a\n- b\n- <br />\n- c\n");
});

it("plus on a task item", async () => {
  const { editor, list, press } = await openWithList("- [ ] a\n", "a");
  expect(list.hidden).toBe(false);
  press("Escape");
  // An empty to-do is written `- [ ] <br />`, the brief's `- [ ] `.
  expect(editor.getMarkdown()).toBe("- [ ] a\n- [ ] <br />\n");
});

it("choosing from plus turns the new item", async () => {
  const { editor, view, list, press } = await openWithList("- a\n- b\n- c\n", "b");
  view.dispatch(view.state.tr.insertText("quo"));
  press("Enter");
  expect(list.hidden).toBe(true);
  view.dispatch(view.state.tr.insertText("Q"));
  expect(editor.getMarkdown()).toBe("- a\n- b\n\n> Q\n\n- c\n");
});

// Launcher audit: every block action went through `topLevelBlocks`, so on a list item the
// Duplicate/Delete/Turn into/Move actions and Cmd+D all acted on the whole list. Notion gives each
// item its own handle. These actions now resolve the nearest list item under the caret.
const menuItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === label)!;
const reveal = (view: import("@milkdown/kit/prose/view").EditorView) => view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", altKey: true, bubbles: true, cancelable: true }));

it("duplicates the list item under the caret, not the list around it", async () => {
  const { editor, view } = await openWith("- First\n- Second\n- Third\n", false);
  caretAfter(view, "Second");
  reveal(view);
  button("Move block").click();
  menuItem("Duplicate").click();
  const lines = editor.getMarkdown().trim().split("\n").filter(Boolean);
  expect(lines).toEqual(["- First", "- Second", "- Second", "- Third"]);
});

it("deletes the list item under the caret and keeps the rest of the list", async () => {
  const { editor, view } = await openWith("- First\n- Second\n- Third\n", false);
  caretAfter(view, "Second");
  reveal(view);
  button("Move block").click();
  menuItem("Delete").click();
  expect(editor.getMarkdown().trim()).toBe("- First\n- Third");
});

it("moves the list item up among its siblings", async () => {
  const { editor, view } = await openWith("- First\n- Second\n- Third\n", false);
  caretAfter(view, "Third");
  reveal(view);
  button("Move block").click();
  menuItem("Move up").click();
  expect(editor.getMarkdown().trim()).toBe("- First\n- Third\n- Second");
});

it("keeps a nested block link on its paragraph through typing, selection changes and undo", async () => {
  const id = "kh-block-01234567-1234-1234-1234-012345678901";
  const { view } = await openWith(`First\n\n> <!-- ${id} -->\n>\n> Linked\n\nLast`, false);
  const check = () => {
    expect(view.dom.querySelectorAll(`#${id}`)).toHaveLength(1);
    expect(view.dom.querySelector(`blockquote p#${id}`)?.textContent).toBe("Linked");
  };
  check();
  view.dispatch(view.state.tr.insertText("Before ", 1));
  caretAfter(view, "Last");
  check();
  expect(undo(view.state, view.dispatch)).toBe(true);
  check();
});

it.each([
  ["First\n\nSecond", "First", "p"],
  ["- First\n- Second", "First", "li"],
  ["- [x] First\n- [ ] Second", "First", "li"],
  ["```js\nFirst\n```\n\nSecond", "First", "pre"],
])("copies a persistent block link, keeping its target across a move and round trip in %s", async (markdown, text, tagName) => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    const { editor, view } = await openWith(markdown, false, undefined, () => "/w/workspace/knowledge/source/note");
    caretAfter(view, text);
    reveal(view);
    button("Move block").click();
    menuItem("Copy link to block").click();
    const href = new URL(writeText.mock.lastCall?.[0]);
    expect(href.pathname).toBe("/w/workspace/knowledge/source/note");
    expect(href.hash).toMatch(/^#kh-block-[0-9a-f-]{36}$/);
    const id = href.hash.slice(1);
    expect(view.dom.querySelector(`${tagName}[id="${id}"]`)?.textContent).toBe(text);
    reveal(view);
    button("Move block").click();
    menuItem("Move down").click();
    const moved = editor.getMarkdown();
    expect(moved.indexOf("Second")).toBeLessThan(moved.indexOf(text));
    expect(moved).toContain(id);
    const reopened = await openWith(moved, false);
    expect(reopened.view.dom.querySelector(`${tagName}[id="${id}"]`)?.textContent).toBe(text);
    expect(reopened.editor.getMarkdown()).toBe(moved);
    caretAfter(reopened.view, text);
    reveal(reopened.view);
    button("Move block").click();
    menuItem("Duplicate").click();
    expect(reopened.editor.getMarkdown().split(id)).toHaveLength(2);
  } finally {
    if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("turns one list item into a heading, splitting the list around it", async () => {
  const { editor, view } = await openWith("- First\n- Second\n- Third\n", false);
  caretAfter(view, "Second");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Heading 2").click();
  const markdown = editor.getMarkdown();
  expect(markdown).toMatch(/## Second/);
  expect(markdown).toMatch(/- First/);
  expect(markdown).toMatch(/- Third/);
  expect(markdown).not.toMatch(/## First|## Third/);
});

it("inserts a new sibling item below a list item", async () => {
  const { editor, view } = await openWith("- First\n- Second\n", false);
  caretAfter(view, "First");
  reveal(view);
  button("Add block below").click();
  const list = view.state.doc.firstChild!;
  expect(list.childCount).toBe(3);
  expect(list.child(1).textContent).toBe("");
  expect(editor.getMarkdown()).toMatch(/- First/);
  expect(editor.getMarkdown()).toMatch(/- Second/);
});

// Launcher audit: the block menu's Turn into offered no Toggle and no Callout, so a paragraph had
// to be re-created from `/` to change its type.
it("turns a paragraph into a toggle, keeping its text as the summary", async () => {
  const { editor, view } = await openWith("Body text", false);
  caretAfter(view, "Body text");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Toggle").click();
  expect(editor.getMarkdown()).toMatch(/<summary>Body text<\/summary>/);
});

it("turns a paragraph into a callout", async () => {
  const { editor, view } = await openWith("Body text", false);
  caretAfter(view, "Body text");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Callout").click();
  // The editor writes the marker escaped (as `> \[!NOTE]`); the reader recognises both.
  expect(editor.getMarkdown()).toContain("[!NOTE]");
  expect(editor.getMarkdown()).toMatch(/Body text/);
});

it("keeps an item's nested list when the item becomes another list kind", async () => {
  const { editor, view } = await openWith("- a\n  - b\n- c\n", false);
  caretAfter(view, "a");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Numbered list").click();
  const markdown = editor.getMarkdown();
  expect(markdown).toMatch(/1\. a/);
  expect(markdown).toMatch(/^\s+- b/m);
  expect(markdown).toMatch(/^- c/m);
});

// The toggle summary is plain text (details_summary accepts text only). A wikilink there would
// keep its words and lose its edge (review, 2026-11-17), so Toggle is offered only for plain text;
// the callout body keeps its inline marks.
it("offers Toggle only for plain words, never a wikilink it would unlink", async () => {
  const markdown = "See [[Target]] and **bold**";
  const first = await openWith(markdown, false);
  caretAfter(first.view, "bold");
  reveal(first.view);
  button("Move block").click();
  menuItem("Turn into").click();
  expect(menuItem("Toggle").disabled).toBe(true);
  menuItem("Toggle").click();
  expect(first.editor.getMarkdown()).toBe(`${markdown}\n`);
});

it("keeps a paragraph's marks and wikilinks when it becomes a callout", async () => {
  const markdown = "See [[Target]] and **bold**";
  const second = await openWith(markdown, false);
  caretAfter(second.view, "bold");
  reveal(second.view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Callout").click();
  expect(second.editor.getMarkdown()).toContain("[[Target]]");
  expect(second.editor.getMarkdown()).toContain("**bold**");
});

it("acts on a nested list item, not on its parent item", async () => {
  const { editor, view } = await openWith("- a\n  - b\n  - c\n", false);
  caretAfter(view, "c");
  reveal(view);
  button("Move block").click();
  menuItem("Delete").click();
  const markdown = editor.getMarkdown();
  expect(markdown).toMatch(/^\s+- b/m);
  expect(markdown).not.toMatch(/^\s+- c/m);
  expect(markdown).toMatch(/^- a/m);
});

it("splits an ordered list around the item and keeps the numbers after it", async () => {
  const { editor, view } = await openWith("1. a\n2. b\n3. c\n", false);
  caretAfter(view, "b");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Heading 2").click();
  const markdown = editor.getMarkdown();
  expect(markdown).toMatch(/1\. a/);
  expect(markdown).toMatch(/## b/);
  expect(markdown).toMatch(/3\. c/);
});

it("keeps a wikilink's written form when a paragraph becomes code", async () => {
  const markdown = "See [[Target]] now";
  const { editor, view } = await openWith(markdown, false);
  caretAfter(view, "now");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Code").click();
  expect(editor.getMarkdown()).toContain("[[Target]]");
});

it("joins the lines of a paragraph with a space when it becomes a toggle", async () => {
  const { editor, view } = await openWith("First line  \nsecond line", false);
  caretAfter(view, "second line");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Toggle").click();
  expect(editor.getMarkdown()).toContain("<summary>First line second line</summary>");
});

// Review (2026-11-17): deleting a list's only item left an empty paragraph, saved as `<br />`.
it("removes the whole list when its only item is deleted among other blocks", async () => {
  const { editor, view } = await openWith("Before\n\n- only\n\nAfter\n", false);
  caretAfter(view, "only");
  reveal(view);
  button("Move block").click();
  menuItem("Delete").click();
  expect(editor.getMarkdown().trim()).toBe("Before\n\nAfter");
});

// 2026-11-21 block-unit spec, decisions 5 and 6: the grip of a block inside the range acts on the range.
const shiftKey = (view: import("@milkdown/kit/prose/view").EditorView, key: string) => view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true }));
/** `Two`, `Three` chosen as a range whose anchor is `Three`, so the controls stand at `Three`. */
function rangeTwoThree(view: import("@milkdown/kit/prose/view").EditorView, index = 2) {
  let pos = 0;
  for (let at = 0; at < index; at++) pos += view.state.doc.child(at).nodeSize;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
  shiftKey(view, "ArrowUp");
  expect([...view.dom.querySelectorAll(".kh-block-in-range")].length).toBe(2);
}
const live = () => [...document.querySelectorAll<HTMLElement>('[aria-live="polite"]')].map(region => region.textContent);
async function openRange() {
  const opened = await openWith("One\n\nTwo\n\nThree", false);
  rangeTwoThree(opened.view);
  reveal(opened.view);
  return opened;
}

it("Duplicate acts on the range", async () => {
  const { editor, view } = await openRange();
  button("Move block").click();
  menuItem("Duplicate").click();
  expect(editor.getMarkdown()).toBe("One\n\nTwo\n\nThree\n\nTwo\n\nThree\n");
  expect(live()).toContain("2 blocks duplicated");
  // The copies become the range.
  expect([...view.dom.querySelectorAll(".kh-block-in-range")].map(node => node.textContent)).toEqual(["Two", "Three"]);
  // In its direction: the copy of `Three`, the anchor, is the block chosen.
  expect(view.state.selection).toBeInstanceOf(NodeSelection);
  expect((view.state.selection as NodeSelection).node.textContent).toBe("Three");
  expect(view.state.selection.from).toBe([0, 1, 2, 3].reduce((size, at) => size + view.state.doc.child(at).nodeSize, 0));
});

it("the menu names the count", async () => {
  await openRange();
  button("Move block").click();
  expect(document.querySelector<HTMLElement>('[role="menu"]')!.getAttribute("aria-label")).toBe("Block actions, 2 blocks");
});

it("Delete, Move up, Turn into Heading 2 act on the range", async () => {
  const { editor, view } = await openRange();
  const original = editor.getMarkdown();
  const restore = () => { undo(view.state, view.dispatch); expect(editor.getMarkdown()).toBe(original); rangeTwoThree(view); };
  button("Move block").click();
  menuItem("Delete").click();
  expect(editor.getMarkdown()).toBe("One\n");
  expect(live()).toContain("2 blocks deleted");
  restore();
  button("Move block").click();
  menuItem("Move up").click();
  expect(editor.getMarkdown()).toBe("Two\n\nThree\n\nOne\n");
  expect(live()).toContain("2 blocks moved");
  expect([...view.dom.querySelectorAll(".kh-block-in-range")].map(node => node.textContent)).toEqual(["Two", "Three"]);
  restore();
  button("Move block").click();
  menuItem("Turn into").click();
  menuItem("Heading 2").click();
  expect(editor.getMarkdown()).toBe("One\n\n## Two\n\n## Three\n");
  expect(live()).toContain("2 blocks turned into heading 2");
  restore();
});

it("Turn into is disabled when one block cannot take it", async () => {
  const { view } = await openWith("| a | b |\n| --- | --- |\n| 1 | 2 |\n\nPara", false);
  // The anchor is the paragraph, which alone could become a toggle.
  rangeTwoThree(view, 1);
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  expect(menuItem("Toggle").disabled).toBe(true);
});

it.each([
  ["a paragraph and a heading 2", "One\n\nPara\n\n## H\n", "Heading 2", false],
  ["two headings 2", "One\n\n## G\n\n## H\n", "Heading 2", true],
  ["a code block and a paragraph", "One\n\n```\ncode\n```\n\nPara\n", "Toggle", true],
  ["a code block and a paragraph", "One\n\n```\ncode\n```\n\nPara\n", "Text", false],
])("Turn into on %s: %s disabled is %s", async (_name, markdown, label, disabled) => {
  const { view } = await openWith(markdown, false);
  rangeTwoThree(view);
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  expect(menuItem(label).disabled).toBe(disabled);
});

it("the range's menu entries and a range move do nothing once the editor is read-only", async () => {
  for (const label of ["Duplicate", "Delete", "Move up"]) {
    const { editor, view } = await openRange();
    const original = editor.getMarkdown();
    button("Move block").click();
    const item = menuItem(label);
    view.setProps({ editable: () => false });
    item.click();
    expect(editor.getMarkdown()).toBe(original);
    view.setProps({ editable: () => true });
  }
  const { editor, view } = await openRange();
  const original = editor.getMarkdown();
  button("Move block").click();
  menuItem("Turn into").click();
  const heading = menuItem("Heading 2");
  view.setProps({ editable: () => false });
  heading.click();
  expect(editor.getMarkdown()).toBe(original);
});

it.each([
  ["a quote", "> - a\n\nAfter\n", ">\n\nAfter\n"],
  ["a callout", "> [!NOTE]\n> - a\n\nAfter\n", null],
])("the grip's Delete on the last item of a list in %s writes no <br />", async (_name, markdown, expected) => {
  const { editor, view } = await openWith(markdown, false);
  caretAfter(view, "a");
  reveal(view);
  button("Move block").click();
  menuItem("Delete").click();
  expect(editor.getMarkdown()).not.toContain("<br");
  expect(editor.getMarkdown()).not.toContain("- a");
  if (expected) expect(editor.getMarkdown()).toBe(expected);
});

it("offers Copy link to heading on a toggle heading, with the anchor the reader gives its title", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    const { view } = await openWith("## Setup\n\n<details open>\n<summary>\n\n## Setup\n\n</summary>\n\nBody\n\n</details>\n", false);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.child(0).nodeSize + 4)));
    reveal(view);
    button("Move block").click();
    menuItem("Copy link to heading").click();
    expect(new URL(writeText.mock.lastCall?.[0]).hash).toBe("#setup-1");
  } finally {
    if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("no Copy link to heading on a range", async () => {
  const { view } = await openWith("One\n\n## Two\n\n## Three", false);
  rangeTwoThree(view);
  reveal(view);
  button("Move block").click();
  expect(menuItem("Copy link to heading")).toBeUndefined();
  expect(menuItem("Duplicate")).toBeDefined();
});

it("opening the menu keeps the range", async () => {
  const { view } = await openRange();
  button("Move block").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  button("Move block").click();
  expect(document.querySelector<HTMLElement>(".kh-block-move-menu")!.hidden).toBe(false);
  expect([...view.dom.querySelectorAll(".kh-block-in-range")].map(node => node.textContent)).toEqual(["Two", "Three"]);
});

it("the grip of a block outside the range ends it", async () => {
  const { editor, view } = await openRange();
  view.dom.dispatchEvent(new MouseEvent("mousemove", { clientX: 25, clientY: 60, bubbles: true }));
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  button("Move block").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  expect(view.dom.querySelectorAll(".kh-block-in-range").length).toBe(0);
  button("Move block").click();
  expect(document.querySelector<HTMLElement>('[role="menu"]')!.getAttribute("aria-label")).toBe("Block actions");
  menuItem("Duplicate").click();
  expect(editor.getMarkdown()).toBe("One\n\nOne\n\nTwo\n\nThree\n");
});

it("dragging a grip inside the range moves the range", async () => {
  const { editor, view } = await openRange();
  drag("dragstart", button("Move block"));
  expect([...view.dom.querySelectorAll(".kh-block-drag-source")].map(node => node.textContent)).toEqual(["Two", "Three"]);
  drag("dragover", view.dom, 50);
  drag("drop", view.dom, 50);
  expect(editor.getMarkdown()).toBe("Two\n\nThree\n\nOne\n");
  expect(view.dom.querySelector(".kh-block-drag-source")).toBeNull();
  expect(live()).toContain("2 blocks moved");
});

// Controller ruling: the menu and a single block's drag move by the sequence rule, as the keys do.
it("Move down on a paragraph above a list passes one item, not the whole list", async () => {
  const { editor, view } = await openWith("Para\n\n- a\n- b\n", false);
  caretAfter(view, "Para");
  reveal(view);
  button("Move block").click();
  menuItem("Move down").click();
  expect(editor.getMarkdown()).toBe("- a\n\nPara\n\n- b\n");
});

it("Move down on a list's last item takes it out of the list", async () => {
  const { editor, view } = await openWith("- a\n- b\n\nPara\n", false);
  caretAfter(view, "b");
  reveal(view);
  button("Move block").click();
  expect(menuItem("Move down").disabled).toBe(false);
  menuItem("Move down").click();
  expect(editor.getMarkdown()).toBe("- a\n\nPara\n\n- b\n");
});

// Block-unit spec decision 7: the pointer anywhere on a block's line shows its controls.
const wideEditorRect = () => ({ ...rect(40, 300), left: 100, x: 100, width: 500 });
const narrowEditorRect = () => ({ ...rect(40, 300), right: 420, width: 400 });
async function openWide(mount?: HTMLElement) {
  const opened = await open(false, mount);
  // Room for a gutter left of the text: the editor starts 100px in.
  opened.view.dom.getBoundingClientRect = wideEditorRect;
  return opened;
}
const move = async (view: import("@milkdown/kit/prose/view").EditorView, x: number, y = 60) => {
  view.dom.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y, bubbles: true }));
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
};
const gutterToolbar = () => document.querySelector<HTMLElement>(".kh-block-gutter")!;

function observeEditorResize() {
  let notify: ResizeObserverCallback | undefined;
  const observed = new Set<Element>();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { notify = callback; }
    observe(target: Element) { observed.add(target); }
    unobserve(target: Element) { observed.delete(target); }
    disconnect() { observed.clear(); }
  });
  return (target: Element) => { if (observed.has(target)) notify?.([], {} as ResizeObserver); };
}

it("pointer over the text shows the controls", async () => {
  const { view } = await openWide();
  await move(view, 300, 130);
  expect(gutterToolbar().hidden).toBe(false);
  expect(gutterToolbar().style.top).toBe("100px");
});

it("keeps the keyboard target from Alt+F10 through Tab even if the pointer previews another row", async () => {
  const { view, editor } = await open();
  const add = button("Add block below");
  expect(document.activeElement).toBe(add);
  await move(view, 25, 190);
  add.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  const grip = button("Move block");
  grip.focus();
  grip.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  menuItem("Duplicate").click();
  expect(editor.getMarkdown()).toBe("First\n\nFirst\n\nSecond\n\nThird\n");
});

it("typing hides them until the pointer moves", async () => {
  const { view } = await openWide();
  await move(view, 300);
  expect(gutterToolbar().hidden).toBe(false);
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
  expect(gutterToolbar().hidden).toBe(true);
  await move(view, 300);
  expect(gutterToolbar().hidden).toBe(true);
  await move(view, 310);
  expect(gutterToolbar().hidden).toBe(false);
});

it("a pure modifier key does not hide them", async () => {
  const { view } = await openWide();
  await move(view, 300);
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
  expect(gutterToolbar().hidden).toBe(false);
});

it("a held mouse button keeps them hidden", async () => {
  const { view } = await openWide();
  await move(view, 300);
  view.dom.dispatchEvent(new MouseEvent("mousedown", { clientX: 300, clientY: 60, bubbles: true }));
  expect(gutterToolbar().hidden).toBe(true);
  await move(view, 320);
  expect(gutterToolbar().hidden).toBe(true);
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  await move(view, 330);
  expect(gutterToolbar().hidden).toBe(false);
});

it("a text drag that ends without a mouseup does not keep them hidden", async () => {
  const { view } = await openWide();
  await move(view, 300);
  view.dom.dispatchEvent(new MouseEvent("mousedown", { clientX: 300, clientY: 60, bubbles: true }));
  expect(gutterToolbar().hidden).toBe(true);
  // A native drag of selected text: the browser sends dragend, never mouseup.
  view.dom.dispatchEvent(new Event("dragend", { bubbles: true }));
  await move(view, 330);
  expect(gutterToolbar().hidden).toBe(false);
});

it("re-measures the gutter's room when the pane's box changes, without a window event", async () => {
  const { view } = await openWide();
  await move(view, 300);
  expect(gutterToolbar().hidden).toBe(false);
  // The reading column narrows for a layout reason (an inspector opens): no resize or scroll reaches the window.
  view.dom.getBoundingClientRect = narrowEditorRect;
  await move(view, 310);
  expect(gutterToolbar().hidden).toBe(true);
  // Widened again: the text trigger comes back after the next move.
  view.dom.getBoundingClientRect = wideEditorRect;
  await move(view, 330);
  expect(gutterToolbar().hidden).toBe(false);
});

it("rechecks the pointer when a pane shrink occurs before the queued hover frame", async () => {
  const notify = observeEditorResize();
  const { view } = await openWide();
  const pendingMove = move(view, 300);
  view.dom.getBoundingClientRect = narrowEditorRect;
  await pendingMove;
  expect(gutterToolbar().hidden).toBe(true);
  notify(view.dom);
  expect(gutterToolbar().hidden).toBe(true);
  await move(view, 25);
  expect(gutterToolbar().hidden).toBe(false);
});

it("hides the controls when the pane changes size while the pointer stands still", async () => {
  const notify = observeEditorResize();
  const { view } = await openWide();
  await move(view, 300);
  expect(gutterToolbar().hidden).toBe(false);
  // The first delivery and a height-only change leave the hover trigger valid.
  notify(view.dom);
  expect(gutterToolbar().hidden).toBe(false);
  const before = view.dom.getBoundingClientRect();
  view.dom.getBoundingClientRect = () => ({ ...before, bottom: 400, height: 360 });
  notify(view.dom);
  expect(gutterToolbar().hidden).toBe(false);
  view.dom.getBoundingClientRect = narrowEditorRect;
  notify(view.dom);
  expect(gutterToolbar().hidden).toBe(true);
});

it("hides hover controls when the document pane shrinks before the capped editor moves", async () => {
  const notify = observeEditorResize();
  const pane = document.body.appendChild(document.createElement("div"));
  pane.className = "kh-document-pane";
  pane.getBoundingClientRect = () => ({ ...rect(0, 900), left: 0, x: 0, right: 1000, width: 1000 });
  const { view } = await openWide(pane);
  await move(view, 300);
  expect(gutterToolbar().hidden).toBe(false);
  pane.getBoundingClientRect = () => ({ ...rect(0, 900), left: 0, x: 0, right: 680, width: 680 });
  notify(pane);
  expect(gutterToolbar().hidden).toBe(true);
});

it("repositions focused keyboard controls and keeps the block menu open across a resize", async () => {
  const notify = observeEditorResize();
  const { view } = await openWide();
  reveal(view);
  const add = button("Add block below");
  expect(document.activeElement).toBe(add);
  view.dom.getBoundingClientRect = narrowEditorRect;
  notify(view.dom);
  expect(gutterToolbar().hidden).toBe(false);
  expect(document.activeElement).toBe(add);
  expect(gutterToolbar().style.left).toBe("24px");
  const grip = button("Move block");
  grip.click();
  const first = menuItem("Turn into");
  expect(document.activeElement).toBe(first);
  view.dom.getBoundingClientRect = wideEditorRect;
  notify(view.dom);
  expect(grip.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(first);
  expect(gutterToolbar().style.left).toBe("104px");
});

it.each(["toolbar", "menu"] as const)("returns focus to the unchanged caret when a resize clips the focused %s", async (target) => {
  const notify = observeEditorResize();
  const pane = document.body.appendChild(document.createElement("div"));
  pane.className = "kh-document-pane";
  pane.getBoundingClientRect = () => rect(0, 180);
  const { view } = await openWide(pane);
  caretAfter(view, "First");
  const selection = view.state.selection;
  reveal(view);
  // On a phone the bar's Block actions opens the same menu; the fixed gutter stays off the text.
  if (target === "menu") view.dom.dispatchEvent(new CustomEvent("kh:block-actions"));
  expect(document.activeElement).toBe(target === "menu" ? menuItem("Turn into") : button("Add block below"));

  view.dom.firstElementChild!.getBoundingClientRect = () => rect(160, 200);
  notify(view.dom);

  expect(gutterToolbar().hidden).toBe(true);
  expect(button("Move block").getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(view.dom);
  expect(view.state.selection.eq(selection)).toBe(true);
  expect(window.getSelection()!.anchorOffset).toBe(5);
});

it("keeps the fixed gutter off the text on touch, even on hover", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(hover: none) and (pointer: coarse)" }));
  const { view } = await open(false);
  expect(gutterToolbar().hidden).toBe(true);
  expect(document.activeElement).toBe(view.dom);
  view.dom.dispatchEvent(new MouseEvent("mousemove", { clientX: 25, clientY: 60, bubbles: true }));
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  expect(gutterToolbar().hidden).toBe(true);
});

it("repositions focused controls when the reading column finishes sliding without a resize", async () => {
  const column = document.body.appendChild(document.createElement("div"));
  column.className = "kh-reading-column";
  const { view } = await openWide(column);
  reveal(view);
  const add = button("Add block below");
  expect(gutterToolbar().style.left).toBe("104px");
  view.dom.getBoundingClientRect = () => ({ ...wideEditorRect(), left: 80, x: 80, right: 580 });
  const finished = new Event("transitionend", { bubbles: true });
  Object.defineProperty(finished, "propertyName", { value: "margin-left" });
  column.dispatchEvent(finished);
  expect(gutterToolbar().style.left).toBe("84px");
  expect(document.activeElement).toBe(add);
});

it("a narrow gutter keeps the gutter-only trigger", async () => {
  const { view } = await open(false);
  expect(gutterFits(view.dom)).toBe(false);
  await move(view, 200);
  expect(gutterToolbar().hidden).toBe(true);
  await move(view, 25);
  expect(gutterToolbar().hidden).toBe(false);
});

it("gutterFits measures against the nearest clipping ancestor", async () => {
  const { view } = await openWide();
  expect(gutterFits(view.dom)).toBe(true);
  const clip = document.body.appendChild(document.createElement("div"));
  clip.style.overflowX = "auto";
  clip.appendChild(view.dom.parentElement!);
  clip.getBoundingClientRect = () => ({ ...rect(0, 900), left: 80, x: 80 });
  expect(gutterFits(view.dom)).toBe(false);
  clip.getBoundingClientRect = () => ({ ...rect(0, 900), left: 40, x: 40 });
  expect(gutterFits(view.dom)).toBe(true);
});

it.each([
  ["a flat list, one item", "- A\n- B\n- C\n", false, "- A\n- C\n"],
  ["a flat list, a range", "- A\n- B\n- C\n", true, "- A\n"],
  ["a nested list, one item", "- Outer\n  - A\n  - B\n  - C\n", false, "- Outer\n  - A\n  - C\n"],
  ["a nested list, a range", "- Outer\n  - A\n  - B\n  - C\n", true, "- Outer\n  - A\n"],
] as const)("Alt+F10 targets the chosen item or range in %s (range %s)", async (_name, markdown, range, remaining) => {
  const { editor, view } = await openWith(markdown, false);
  caretAfter(view, "B");
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  if (range) shiftKey(view, "ArrowDown");
  reveal(view);
  expect(document.activeElement).toBe(button("Add block below"));
  button("Move block").focus();
  button("Move block").click();
  expect(document.querySelector('[role="menu"]')?.getAttribute("aria-label")).toBe(range ? "Block actions, 2 blocks" : "Block actions");
  menuItem("Delete").click();
  expect(editor.getMarkdown()).toBe(remaining);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe(markdown);
});

it("marks the current kind aria-current in the grip's Turn into for a single block, and disables it", async () => {
  const { view } = await openWith("- First\n- Second\n", false);
  caretAfter(view, "Second");
  reveal(view);
  button("Move block").click();
  menuItem("Turn into").click();
  const current = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"][aria-current="true"]')];
  expect(current.map((item) => item.textContent)).toEqual(["Bulleted list"]);
  expect(current[0].disabled).toBe(true);
  expect(menuItem("Numbered list").disabled).toBe(false);
});

// List commands spec, decision 4, the cases Task 2 left untested: a nested item, an item with children, and leaving
// the line without choosing.
it("plus on a nested item adds an empty sibling in the nested list, with the / list open on it", async () => {
  const { editor, view, list, press } = await openWithList("- a\n  - b\n  - c\n- d\n", "b");
  const nested = view.state.doc.firstChild!.child(0).child(1);
  expect(nested.childCount).toBe(3);
  expect(nested.child(1).textContent).toBe("/");
  expect(view.state.selection.$from.node(-1)).toBe(nested.child(1));
  expect(list.hidden).toBe(false);
  press("Escape");
  expect(editor.getMarkdown()).toBe("- a\n  - b\n  - <br />\n  - c\n- d\n");
});

it("plus on an item with children adds the new item after the item and its nested list", async () => {
  const { editor, view, list, press } = await openWithList("- a\n  - b\n- c\n", "a");
  const items = view.state.doc.firstChild!;
  expect(items.childCount).toBe(3);
  expect(items.child(0).childCount).toBe(2);
  expect(items.child(1).textContent).toBe("/");
  expect(list.hidden).toBe(false);
  view.dispatch(view.state.tr.insertText("h2"));
  press("Enter");
  view.dispatch(view.state.tr.insertText("H"));
  expect(editor.getMarkdown()).toBe("- a\n  - b\n\n## H\n\n- c\n");
});

it("clicking away after plus on an item takes the lone / back and leaves the empty item", async () => {
  const { editor, view, list } = await openWithList("- a\n- b\n", "a");
  expect(list.hidden).toBe(false);
  view.dom.blur();
  view.dom.dispatchEvent(new FocusEvent("blur"));
  expect(list.hidden).toBe(true);
  expect(view.state.doc.firstChild!.child(1).textContent).toBe("");
  expect(editor.getMarkdown()).toBe("- a\n- <br />\n- b\n");
});

it("moving the caret out after plus on an item takes the lone / back too", async () => {
  const { editor, view, list } = await openWithList("- a\n- b\n", "a");
  caretAfter(view, "b");
  expect(list.hidden).toBe(true);
  expect(editor.getMarkdown()).toBe("- a\n- <br />\n- b\n");
});

const toggleMarkdown = (body: string, title = "<summary>Title</summary>", opening = "<details open>") =>
  `Before\n\n${opening}\n${title}\n\n${body}\n\n</details>\n\nAfter\n`;

it.each([
  ["Duplicate", "First\n\n**Middle**\n\n**Middle**\n\nLast"],
  ["Move up", "**Middle**\n\nFirst\n\nLast"],
  ["Move down", "First\n\nLast\n\n**Middle**"],
])("applies %s to the caret's Toggle paragraph and restores it in one Undo", async (action, expected) => {
  const markdown = toggleMarkdown("First\n\n**Middle**\n\nLast");
  const { editor, view } = await openWith(markdown, false);
  const before = view.state.doc;
  caretAfter(view, "Middle");
  reveal(view);
  const grip = button("Move block");
  expect(document.activeElement).toBe(button("Add paragraph below"));
  grip.click();
  expect([...document.querySelectorAll('[role="menuitem"]')].map(item => item.textContent)).toEqual(["Turn into", "Duplicate", "Delete", "Move up", "Move down"]);
  expect(document.activeElement).toBe(menuItem("Turn into"));
  menuItem(action).click();
  const after = view.state.doc;
  expect(view.state.selection.$from.parent.textContent).toBe("Middle");
  expect(editor.getMarkdown()).toBe(toggleMarkdown(expected));
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(before)).toBe(true);
  editor.replaceMarkdown(toggleMarkdown(expected));
  expect(view.state.doc.eq(after)).toBe(true);
});

it("targets a Toggle paragraph from its gutter row and stops at each body boundary", async () => {
  const title = "<summary>\n\n## Title\n\n</summary>";
  const { editor, view } = await openWith(toggleMarkdown("First\n\nLast", title), false);
  caretAfter(view, "After");
  const toggle = view.dom.querySelector("details")!;
  toggle.getBoundingClientRect = () => rect(100, 159);
  const [first, last] = toggle.querySelectorAll("[data-details-body] > p");
  first.getBoundingClientRect = () => rect(120, 138);
  last.getBoundingClientRect = () => rect(140, 158);
  await move(view, 25, 126);
  button("Move block").click();
  expect(menuItem("Move up").disabled).toBe(true);
  expect(menuItem("Move down").disabled).toBe(false);
  button("Move block").click();
  await move(view, 25, 146);
  button("Move block").click();
  expect(menuItem("Move down").disabled).toBe(true);
  menuItem("Move up").click();
  expect(editor.getMarkdown()).toBe(toggleMarkdown("Last\n\nFirst", title));
});

it.each([
  ["<details open>", "Title"],
  ["<details>", "First"],
])("keeps the container menu for %s with the caret in %s", async (opening, caret) => {
  const { view } = await openWith(toggleMarkdown("First", undefined, opening), false);
  caretAfter(view, caret);
  reveal(view);
  expect(document.activeElement).toBe(button("Add block below"));
  button("Move block").click();
  expect(menuItem("Delete")).toBeDefined();
});

it("indents and outdents a reversed task range in one undo step each", async () => {
  const original = "- Parent\n- [x] Done\n  - Child\n- [ ] Next\n- Last\n";
  const nested = "- Parent\n  - [x] Done\n    - Child\n  - [ ] Next\n- Last\n";
  const { editor, view } = await openWith(original, false);
  caretAfter(view, "Next");
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  shiftKey(view, "ArrowUp");
  reveal(view);
  button("Move block").click();
  expect(menuItem("Outdent").disabled).toBe(true);
  menuItem("Indent").click();
  expect(editor.getMarkdown()).toBe(nested);
  expect(view.dom.querySelector(".ProseMirror-selectednode")?.textContent).toBe("Next");
  expect(view.dom.querySelectorAll("li.kh-block-in-range")).toHaveLength(2);

  reveal(view);
  button("Move block").click();
  expect(menuItem("Indent").disabled).toBe(true);
  menuItem("Outdent").click();
  expect(editor.getMarkdown()).toBe(original);
  expect(view.dom.querySelector(".ProseMirror-selectednode")?.textContent).toBe("Next");
  expect(view.dom.querySelectorAll("li.kh-block-in-range")).toHaveLength(2);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe(nested);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe(original);
});

/** The position of the list item whose own text is `text` (a task item's text is its words). */
function listItemPos(view: import("@milkdown/kit/prose/view").EditorView, text: string) {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === "list_item" && node.textContent === text) found = pos;
    return found < 0;
  });
  expect(found).toBeGreaterThanOrEqual(0);
  return found;
}

/** Chooses the item `anchorText` and widens the range one sibling in `direction` (the block range's own keys). */
function rangeItems(view: import("@milkdown/kit/prose/view").EditorView, anchorText: string, direction: "ArrowUp" | "ArrowDown") {
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, listItemPos(view, anchorText))));
  shiftKey(view, direction);
  expect([...view.dom.querySelectorAll(".kh-block-in-range")].length).toBe(2);
}

it("indents and outdents a list range inside a quote in one undo step each", async () => {
  const original = "> Intro\n>\n> - A\n> - B\n> - C\n";
  const nested = "> Intro\n>\n> - A\n>   - B\n>   - C\n";
  const { editor, view } = await openWith(original, false);
  rangeItems(view, "B", "ArrowDown");
  reveal(view);
  button("Move block").click();
  expect(menuItem("Outdent").disabled).toBe(true);
  menuItem("Indent").click();
  expect(editor.getMarkdown()).toBe(nested);
  expect(view.dom.querySelector(".ProseMirror-selectednode")?.textContent).toBe("B");
  expect(view.dom.querySelectorAll("li.kh-block-in-range")).toHaveLength(2);

  reveal(view);
  button("Move block").click();
  expect(menuItem("Indent").disabled).toBe(true);
  menuItem("Outdent").click();
  expect(editor.getMarkdown()).toBe(original);
  expect(view.dom.querySelector(".ProseMirror-selectednode")?.textContent).toBe("B");
  expect(view.dom.querySelectorAll("li.kh-block-in-range")).toHaveLength(2);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe(nested);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe(original);
});

it("indents a reversed task range inside a toggle body, keeping checked states and one undo step", async () => {
  const original = toggleMarkdown("- [x] A\n- [ ] B\n- [ ] C");
  const nested = toggleMarkdown("- [x] A\n  - [ ] B\n  - [ ] C");
  const { editor, view } = await openWith(original, false);
  rangeItems(view, "C", "ArrowUp");
  reveal(view);
  button("Move block").click();
  expect(menuItem("Outdent").disabled).toBe(true);
  menuItem("Indent").click();
  expect(editor.getMarkdown()).toBe(nested);
  expect(view.dom.querySelector(".ProseMirror-selectednode")?.textContent).toBe("C");
  expect(view.dom.querySelectorAll("li.kh-block-in-range")).toHaveLength(2);
  const items = view.state.doc.child(1).child(1).firstChild!;
  expect(items.child(0).attrs.checked).toBe(true);
  const nestedItems = items.child(0).child(1);
  expect(Array.from({ length: nestedItems.childCount }, (_, index) => nestedItems.child(index).attrs.checked)).toEqual([false, false]);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe(original);
});

/** A quote of an intro and two items, with B chosen and the range widened up and back down to B alone. */
async function narrowedToOneItem() {
  const original = "Before\n\n> Intro\n>\n> - A\n> - B\n\nAfter\n";
  const opened = await openWith(original, false);
  const { view } = opened;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, listItemPos(view, "B"))));
  shiftKey(view, "ArrowUp");
  expect(view.dom.querySelectorAll(".kh-block-in-range")).toHaveLength(2);
  shiftKey(view, "ArrowDown");
  expect(view.dom.querySelectorAll(".kh-block-in-range")).toHaveLength(0);
  expect(view.dom.querySelector(".ProseMirror-selectednode")?.textContent).toBe("B");
  reveal(view);
  button("Move block").click();
  return { ...opened, original };
}

it("deletes only the item a range narrowed back to, not the quote around it", async () => {
  const { editor } = await narrowedToOneItem();
  menuItem("Delete").click();
  expect(editor.getMarkdown()).toBe("Before\n\n> Intro\n>\n> - A\n\nAfter\n");
});

it("duplicates only the item a range narrowed back to, not the quote around it", async () => {
  const { editor } = await narrowedToOneItem();
  menuItem("Duplicate").click();
  expect(editor.getMarkdown()).toBe("Before\n\n> Intro\n>\n> - A\n> - B\n> - B\n\nAfter\n");
});

it("turns only the item a range narrowed back to into the chosen kind, not the quote around it", async () => {
  const { editor } = await narrowedToOneItem();
  menuItem("Turn into").click();
  menuItem("Heading 2").click();
  const markdown = editor.getMarkdown();
  expect(markdown).toContain("> Intro");
  expect(markdown).toContain("> - A");
  expect(markdown).toContain("After");
  expect(markdown).not.toContain("> - B");
});

it("disables batch indent across adjacent lists of different kinds", async () => {
  const { view } = await openWith("- Bullet\n\n1. Numbered\n", false);
  caretAfter(view, "Bullet");
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  shiftKey(view, "ArrowDown");
  reveal(view);
  button("Move block").click();
  expect(menuItem("Indent").disabled).toBe(true);
  expect(menuItem("Outdent").disabled).toBe(true);
});

it("keeps consecutive items selected when outdenting from the middle of a numbered list", async () => {
  const original = "1. Parent\n   1. Before\n   2. First\n   3. Second\n   4. After\n2. Last\n";
  const { editor, view } = await openWith(original, false);
  const before = view.state.doc;
  caretAfter(view, "First");
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  shiftKey(view, "ArrowDown");
  reveal(view);
  button("Move block").click();
  menuItem("Outdent").click();

  const outer = view.state.doc.firstChild!;
  expect(Array.from({ length: outer.childCount }, (_, index) => outer.child(index).textContent))
    .toEqual(["ParentBefore", "First", "SecondAfter", "Last"]);
  expect(view.dom.querySelectorAll("li.kh-block-in-range")).toHaveLength(2);
  const markdown = editor.getMarkdown();
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(before)).toBe(true);
  editor.replaceMarkdown(markdown);
  expect(editor.getMarkdown()).toBe(markdown);
  expect(view.state.doc.firstChild!.child(2).textContent).toBe("SecondAfter");
});

it("adds a paragraph below the chosen Toggle answer and undoes the insertion", async () => {
  const { view } = await openWith(toggleMarkdown("First\n\nMiddle\n\nLast"), false);
  const before = view.state.doc;
  caretAfter(view, "Middle");
  reveal(view);
  button("Add paragraph below").click();
  expect(view.state.selection.$from.node(-1).type.name).toBe("details_body");
  expect(view.state.selection.$from.index(-1)).toBe(2);
  expect(view.state.selection.$from.parent.content.size).toBe(0);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(before)).toBe(true);
});

it.each([
  ["Delete", "First\n\nLast"],
  ["Bulleted list", "First\n\n- **Middle**\n\nLast"],
  ["Quote", "First\n\n> **Middle**\n\nLast"],
])("applies %s inside the Toggle and preserves the surrounding Markdown", async (action, expected) => {
  const { editor, view } = await openWith(toggleMarkdown("First\n\n**Middle**\n\nLast"), false);
  const before = view.state.doc;
  caretAfter(view, "Middle");
  reveal(view);
  button("Move block").click();
  if (action !== "Delete") menuItem("Turn into").click();
  menuItem(action).click();
  expect(editor.getMarkdown()).toBe(toggleMarkdown(expected));
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(before)).toBe(true);
  editor.replaceMarkdown(toggleMarkdown(expected));
  expect(editor.getMarkdown()).toBe(toggleMarkdown(expected));
  expect(view.state.doc.child(1).child(1).childCount).toBe(action === "Delete" ? 2 : 3);
});

it("keeps an empty paragraph when deleting the Toggle's only answer", async () => {
  const { view } = await openWith(toggleMarkdown("Only"), false);
  const before = view.state.doc;
  caretAfter(view, "Only");
  reveal(view);
  button("Move block").click();
  menuItem("Delete").click();
  const caret = view.state.selection.$from;
  expect(caret.node(-1).type.name).toBe("details_body");
  expect(caret.node(-1).childCount).toBe(1);
  expect(caret.parent.content.size).toBe(0);
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(view.state.doc.eq(before)).toBe(true);
});

it("Alt on drop copies a block at the original boundary and undo removes only the copy", async () => {
  const { editor, view } = await open();
  expect(drag("dragstart", button("Move block")).effectAllowed).toBe("copyMove");
  expect(drag("dragover", view.dom).dropEffect).toBe("move");
  expect(drag("dragover", view.dom, 220, 150, true).dropEffect).toBe("copy");
  drag("drop", view.dom, 220, 150, true);
  expect(editor.getMarkdown()).toBe("First\n\nSecond\n\nThird\n\nFirst\n");
  expect(view.state.selection.$head.index(0)).toBe(3);
  expect(live()).toContain("Block copied");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe("First\n\nSecond\n\nThird\n");
});

it("Alt-dragging a range before itself selects the copies and leaves links on the originals", async () => {
  const id = "kh-block-01234567-1234-1234-1234-012345678901";
  const { view } = await openWith(`One\n\n<!-- ${id} -->\n\nTwo\n\nThree`, false);
  rangeTwoThree(view);
  reveal(view);
  drag("dragstart", button("Move block"));
  drag("dragover", view.dom, 50, 150, true);
  drag("drop", view.dom, 50, 150, true);
  expect([...view.dom.children].map(node => node.textContent)).toEqual(["Two", "Three", "One", "Two", "Three"]);
  expect(view.state.doc.child(0).attrs.blockId).toBeNull();
  expect(view.state.doc.child(3).attrs.blockId).toBe(id);
  expect([...view.dom.children].map(node => node.classList.contains("kh-block-in-range"))).toEqual([true, true, false, false, false]);
  expect(live()).toContain("2 blocks copied");
});

it("Alt-dragging an ordered item onto another list keeps the destination numbering", async () => {
  const { view } = await openWith("2. original\n\nDivider\n\n7. target", false);
  caretAfter(view, "original");
  reveal(view);
  const [original, target] = view.dom.querySelectorAll("li");
  original.getBoundingClientRect = () => rect(40, 80);
  target.getBoundingClientRect = () => rect(160, 200);
  drag("dragstart", button("Move block"));
  drag("dragover", view.dom, 170, 150, true);
  drag("drop", view.dom, 170, 150, true);
  expect(view.state.doc.firstChild?.attrs.order).toBe(2);
  expect(view.state.doc.lastChild?.attrs.order).toBe(7);
  expect(view.state.doc.lastChild?.textContent).toBe("originaltarget");
});
