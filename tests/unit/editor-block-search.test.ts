// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { blockGutter } from "@/components/knowledge/editor/block-gutter";

/**
 * 2026-12-05 editor block search spec: Mod-Shift-K opens one flat, searchable list of the grip menu's actions for the
 * block under the caret, or for a block range.
 */
const rect = (top: number, bottom: number) => ({ x: 20, y: top, left: 20, right: 600, top, bottom, width: 580, height: bottom - top, toJSON: () => ({}) }) as DOMRect;
document.elementFromPoint = () => null;
window.scrollBy = () => {};
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => rect(0, 0);
const opened: MarkdownEditor[] = [];
afterEach(async () => { for (const editor of opened.splice(0)) await editor.destroy(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

type Hooks = { comment?: Parameters<typeof blockGutter>[0]; linkTo?: () => string; editable?: boolean; menuKey?: boolean };
async function open(markdown = "First\n\nSecond\n\nThird", hooks: Hooks = {}) {
  const root = document.body.appendChild(document.createElement("div"));
  const editor = await createMarkdownEditor({ root, markdown, className: "kh-editor", ariaLabel: "Content", editable: hooks.editable ?? true, onUserEdit: () => {}, onMarkdown: () => {}, allowImage: () => false, extraPlugins: [blockGutter(hooks.comment, hooks.linkTo, hooks.menuKey ? () => true : undefined)] });
  opened.push(editor);
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  view.dom.getBoundingClientRect = () => rect(40, 300);
  [...view.dom.children].forEach((child, index) => { child.getBoundingClientRect = () => rect(40 + index * 60, 80 + index * 60); });
  view.focus();
  return { editor, view };
}
const press = (view: EditorView, init: KeyboardEventInit) => view.dom.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
const search = (view: EditorView, init: KeyboardEventInit = { ctrlKey: true }) => press(view, { key: "K", shiftKey: true, ...init });
const popup = () => document.querySelector<HTMLElement>(".kh-block-search");
const field = () => popup()!.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...popup()!.querySelectorAll<HTMLElement>('[role="option"]')];
const labels = () => options().map((option) => option.textContent);
const selected = () => options().filter((option) => option.getAttribute("aria-selected") === "true");
const typeQuery = (text: string) => { field().value = text; field().dispatchEvent(new Event("input", { bubbles: true })); };
const keyInField = (key: string) => field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
const live = () => [...document.querySelectorAll<HTMLElement>('[aria-live="polite"]')].map((region) => region.textContent);
const caretIn = (view: EditorView, text: string) => {
  let found = -1;
  view.state.doc.descendants((node, pos) => { if (node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text) + 1; });
  expect(found).toBeGreaterThanOrEqual(0);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found)));
};
const TURN = ["Turn into Heading 1", "Turn into Heading 2", "Turn into Heading 3", "Turn into Bulleted list", "Turn into Numbered list", "Turn into To-do list", "Turn into Quote", "Turn into Code", "Turn into Toggle", "Turn into Toggle heading 1", "Turn into Toggle heading 2", "Turn into Toggle heading 3", "Turn into Callout"];

it("opens for the block under the caret with the key, on either Control or Command", async () => {
  const { view } = await open();
  expect(popup()).toBeNull();
  search(view, { ctrlKey: true });
  expect(popup()!.hidden).toBe(false);
  expect(document.activeElement).toBe(field());
  expect(field().getAttribute("aria-label")).toBe("Search block actions");
  expect(popup()!.querySelector('[role="listbox"]')).not.toBeNull();
  // First block: nothing above it to move past; Text is what it already is.
  expect(labels()).toEqual(["Duplicate", "Delete", "Move down", ...TURN]);
  keyInField("Escape");
  expect(popup()!.hidden).toBe(true);
  search(view, { metaKey: true });
  expect(popup()!.hidden).toBe(false);
});

it("does not take Mod-K, and the shortcut again closes the list", async () => {
  const { view } = await open();
  press(view, { key: "k", ctrlKey: true });
  expect(popup()?.hidden ?? true).toBe(true);
  search(view);
  expect(popup()!.hidden).toBe(false);
  field().dispatchEvent(new KeyboardEvent("keydown", { key: "K", shiftKey: true, ctrlKey: true, bubbles: true, cancelable: true }));
  expect(popup()!.hidden).toBe(true);
  expect(view.hasFocus()).toBe(true);
});

it("lists Move up for a middle block, and Comment and the heading link when the hooks offer them", async () => {
  const run = vi.fn();
  const { view } = await open("Intro\n\n## Section\n\nEnd", { comment: { available: () => true, run }, linkTo: () => "/w/x/knowledge/y/z" });
  caretIn(view, "Section");
  search(view);
  expect(labels().slice(0, 6)).toEqual(["Duplicate", "Delete", "Copy link to heading", "Comment", "Move up", "Move down"]);
  // A level 2 heading is already Heading 2; the other kinds are offered.
  expect(labels()).toEqual(expect.arrayContaining(["Turn into Text", "Turn into Heading 1", "Turn into Heading 3"]));
  expect(labels()).not.toContain("Turn into Heading 2");
});

it("filters by every term, ignoring case, and highlights the first entry", async () => {
  const { view } = await open();
  search(view);
  typeQuery("HEAD");
  expect(labels()).toEqual(["Turn into Heading 1", "Turn into Heading 2", "Turn into Heading 3", "Turn into Toggle heading 1", "Turn into Toggle heading 2", "Turn into Toggle heading 3"]);
  expect(selected().map((option) => option.textContent)).toEqual(["Turn into Heading 1"]);
  expect(field().getAttribute("aria-activedescendant")).toBe(selected()[0].id);
  typeQuery("turn 2");
  expect(labels()).toEqual(["Turn into Heading 2", "Turn into Toggle heading 2"]);
  typeQuery("");
  expect(labels().length).toBe(16);
});

it("moves the highlight with the arrows and wraps at both ends", async () => {
  const { view } = await open();
  search(view);
  typeQuery("head");
  keyInField("ArrowDown");
  expect(selected()[0].textContent).toBe("Turn into Heading 2");
  for (let step = 0; step < 4; step++) keyInField("ArrowDown");
  expect(selected()[0].textContent).toBe("Turn into Toggle heading 3");
  keyInField("ArrowDown");
  expect(selected()[0].textContent).toBe("Turn into Heading 1");
  keyInField("ArrowUp");
  expect(selected()[0].textContent).toBe("Turn into Toggle heading 3");
  expect(field().getAttribute("aria-activedescendant")).toBe(selected()[0].id);
});

it("Enter runs the highlighted entry, closes the list and returns to the editor", async () => {
  const { editor, view } = await open();
  search(view);
  typeQuery("heading 1");
  keyInField("Enter");
  expect(editor.getMarkdown().startsWith("# First")).toBe(true);
  expect(popup()!.hidden).toBe(true);
  expect(view.hasFocus()).toBe(true);
  expect(live()).toContain("Block turned into heading 1");
});

it("Duplicate runs as the grip menu's Duplicate does", async () => {
  const { editor, view } = await open();
  caretIn(view, "Second");
  search(view);
  typeQuery("dup");
  keyInField("Enter");
  expect(editor.getMarkdown()).toBe("First\n\nSecond\n\nSecond\n\nThird\n");
  expect(live()).toContain("Block duplicated");
});

it("a click on an entry runs it", async () => {
  const { editor, view } = await open();
  search(view);
  options().find((option) => option.textContent === "Delete")!.click();
  expect(editor.getMarkdown().trim()).toBe("Second\n\nThird");
  expect(popup()!.hidden).toBe(true);
});

it("Escape and Tab close it and give the editor its caret back", async () => {
  const { view } = await open();
  caretIn(view, "Second");
  const before = view.state.selection.from;
  search(view);
  keyInField("Escape");
  expect(popup()!.hidden).toBe(true);
  expect(view.hasFocus()).toBe(true);
  expect(view.state.selection.from).toBe(before);
  search(view);
  keyInField("Tab");
  expect(popup()!.hidden).toBe(true);
  expect(view.hasFocus()).toBe(true);
});

it("a press outside closes it", async () => {
  const { view } = await open();
  search(view);
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  expect(popup()!.hidden).toBe(true);
});

it("says so when nothing matches, and Enter then does nothing", async () => {
  const { editor, view } = await open();
  const before = editor.getMarkdown();
  search(view);
  typeQuery("zzz");
  expect(options()).toEqual([]);
  expect(popup()!.textContent).toContain("No matching actions");
  expect(field().hasAttribute("aria-activedescendant")).toBe(false);
  keyInField("Enter");
  expect(editor.getMarkdown()).toBe(before);
  expect(popup()!.hidden).toBe(false);
});

it("acts on a block range as a range, and names it", async () => {
  const { editor, view } = await open("One\n\nTwo\n\nThree");
  let pos = view.state.doc.child(0).nodeSize;
  pos += view.state.doc.child(1).nodeSize;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
  press(view, { key: "ArrowUp", shiftKey: true });
  expect(view.dom.querySelectorAll(".kh-block-in-range").length).toBe(2);
  search(view);
  expect(popup()!.querySelector('[role="listbox"]')!.getAttribute("aria-label")).toBe("Block actions, 2 blocks");
  expect(labels()).not.toContain("Copy link to heading");
  typeQuery("dup");
  keyInField("Enter");
  expect(editor.getMarkdown()).toBe("One\n\nTwo\n\nThree\n\nTwo\n\nThree\n");
  expect(live()).toContain("2 blocks duplicated");
});

it("is not opened while composing, in a read-only editor, or while another list is open", async () => {
  const { view } = await open();
  press(view, { key: "K", shiftKey: true, ctrlKey: true, isComposing: true });
  press(view, { key: "K", shiftKey: true, ctrlKey: true, keyCode: 229 });
  expect(popup()?.hidden ?? true).toBe(true);
  const slash = document.body.appendChild(document.createElement("div"));
  slash.className = "kh-slash-menu";
  search(view);
  expect(popup()?.hidden ?? true).toBe(true);
  slash.hidden = true;
  search(view);
  expect(popup()!.hidden).toBe(false);
  const readOnly = await open("Fixed", { editable: false });
  document.querySelectorAll(".kh-block-search").forEach((element) => element.remove());
  search(readOnly.view);
  expect(popup()).toBeNull();
});

it("offers every action the grip menu offers for the same block, and no other", async () => {
  const hooks: Hooks = { comment: { available: () => true, run: vi.fn() }, linkTo: () => "/w/x/knowledge/y/z" };
  const { view } = await open("Intro\n\n## Section\n\nEnd", hooks);
  caretIn(view, "Section");
  view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", altKey: true, bubbles: true, cancelable: true }));
  const grip = () => document.querySelector<HTMLButtonElement>('button[aria-label="Move block"]')!;
  const items = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  grip().click();
  const main = items().filter((item) => !item.disabled && item.textContent !== "Turn into").map((item) => item.textContent);
  items().find((item) => item.textContent === "Turn into")!.click();
  const turn = items().filter((item) => !item.disabled && item.textContent !== "Back").map((item) => `Turn into ${item.textContent}`);
  grip().click();
  search(view);
  expect(labels().slice().sort()).toEqual([...main, ...turn].sort());
  expect(main.length).toBeGreaterThan(4);
});

it("tells assistive technology about the key when this editor opens the menu", async () => {
  const { view } = await open(undefined, { menuKey: true });
  expect(view.dom.getAttribute("aria-keyshortcuts")).toBe("Alt+F10 Meta+/ Control+/ Meta+Shift+K Control+Shift+K");
  expect(view.dom.getAttribute("aria-description")).toBe("Press Alt+F10 or Control+/ for block actions, or Control+Shift+K to search them.");
});

it("does not advertise Mod-/ on an editor that keeps it for the form", async () => {
  const { view } = await open();
  expect(view.dom.getAttribute("aria-keyshortcuts")).toBe("Alt+F10 Meta+Shift+K Control+Shift+K");
  expect(view.dom.getAttribute("aria-description")).toBe("Press Alt+F10 for block actions, or Control+Shift+K to search them.");
});

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

it("the pointer neither moves the block it acts on nor closes the list, however it moves", async () => {
  const { editor, view } = await open();
  caretIn(view, "First");
  search(view);
  view.dom.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 30, clientY: 190 }));
  await frame();
  view.dom.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
  expect(popup()!.hidden).toBe(false);
  expect(document.activeElement).toBe(field());
  typeQuery("dup");
  keyInField("Enter");
  expect(editor.getMarkdown()).toBe("First\n\nFirst\n\nSecond\n\nThird\n");
});

it("closes when the focus leaves the controls, and not when it moves within them", async () => {
  const { view } = await open();
  search(view);
  const elsewhere = document.body.appendChild(document.createElement("input"));
  field().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: popup()!.querySelector('[role="listbox"]') }));
  expect(popup()!.hidden).toBe(false);
  elsewhere.focus();
  field().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: elsewhere }));
  expect(popup()!.hidden).toBe(true);
});

it("turns a block range into a heading in one undo step", async () => {
  const { editor, view } = await open("One\n\nTwo\n\nThree");
  let pos = view.state.doc.child(0).nodeSize;
  pos += view.state.doc.child(1).nodeSize;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
  press(view, { key: "ArrowUp", shiftKey: true });
  search(view);
  typeQuery("heading 2");
  keyInField("Enter");
  expect(editor.getMarkdown()).toBe("One\n\n## Two\n\n## Three\n");
  const { undo } = await import("@milkdown/kit/prose/history");
  expect(undo(view.state, view.dispatch)).toBe(true);
  expect(editor.getMarkdown()).toBe("One\n\nTwo\n\nThree\n");
});

it("keeps the list while the window is away, closes without taking focus when a press elsewhere drops it, and holds focus on a press on its padding", async () => {
  const { view } = await open();
  search(view);
  const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  field().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
  expect(popup()!.hidden).toBe(false);
  hasFocus.mockReturnValue(true);
  const padding = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
  popup()!.dispatchEvent(padding);
  expect(padding.defaultPrevented).toBe(true);
  const inField = new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 });
  field().dispatchEvent(inField);
  expect(inField.defaultPrevented).toBe(false);
  const focusSpy = vi.spyOn(view, "focus");
  field().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
  expect(popup()!.hidden).toBe(true);
  expect(focusSpy).not.toHaveBeenCalled();
  hasFocus.mockRestore();
});
