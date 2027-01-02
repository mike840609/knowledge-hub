// @vitest-environment jsdom
import { editorViewCtx } from "@milkdown/kit/core";
import { setBlockType, splitBlock, joinBackward } from "@milkdown/kit/prose/commands";
import { redo, undo } from "@milkdown/kit/prose/history";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moveBlock, turnBlockInto } from "@/components/knowledge/editor/block-actions";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { claimSourcePlaces } from "@/components/knowledge/editor/source-image-insertion";
import type { ImagePlace } from "@/lib/note-images";

const ASSET = "/api/assets/0199f000-0000-7000-8000-00000000001";
const image = (number: number) => ({ url: ASSET + number, alt: String(number) });
const written = (number: number) => `![${number}](${ASSET}${number})`;
const opened: MarkdownEditor[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.destroy();
  document.body.innerHTML = "";
});

async function open(markdown: string) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const calls = { edits: 0, markdown: [] as string[], rejected: 0 };
  const editor = await createMarkdownEditor({
    root, markdown, className: "kh-editor", ariaLabel: "Content", editable: true, allowImage: src => src.startsWith("/"),
    onUserEdit: () => { calls.edits += 1; }, onMarkdown: next => { calls.markdown.push(next); },
  });
  opened.push(editor);
  const view = editor.action(ctx => ctx.get(editorViewCtx));
  view.setProps({ handleScrollToSelection: () => true }); // jsdom has no layout.
  return { root, editor, view, calls };
}
const caret = (view: EditorView, from: number, to = from) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
const type = (view: EditorView, text: string) => view.dispatch(view.state.tr.insertText(text));
const settle = (time = 0) => new Promise(resolve => setTimeout(resolve, time));
/** What stands in the text, cards included, in reading order. */
function seen(root: HTMLElement) {
  const copy = root.querySelector(".ProseMirror")!.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".ProseMirror-separator, br").forEach(extra => extra.remove());
  copy.querySelectorAll("img").forEach(img => img.replaceWith(`<${img.alt}>`));
  return Array.from(copy.children, block => block.textContent).join("|");
}
function name(places: ImagePlace[], first = 1) {
  places.forEach((place, index) => { place.element!.textContent = `[${first + index}]`; });
  return places;
}
const listen = (places: ImagePlace[]) => places.map(place => (place.onLost = vi.fn()));

describe("cards in the rendered editor", () => {
  it("stand at the caret and are no part of the document", async () => {
    const { root, editor, view, calls } = await open("Before after\n");
    caret(view, 7);
    const [place] = name(editor.claimImagePlaces(1)!);
    expect(seen(root)).toBe("Before[1] after");
    expect(place.element!.contentEditable).toBe("false");
    await settle(400);
    expect([editor.getMarkdown(), calls.edits, calls.markdown]).toEqual(["Before after\n", 0, []]);
    expect(undo(view.state)).toBe(false);
    // The clipboard is made from the document.
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 13)));
    const copied = view.serializeForClipboard(view.state.selection.content());
    expect([copied.text, copied.dom.textContent]).toEqual(["Before after", "Before after"]);
  });

  it("let a writer carry on behind them, and move with the text before them", async () => {
    const { root, editor, view } = await open("Before\n");
    caret(view, 7);
    const places = name(editor.claimImagePlaces(2)!);
    type(view, "After");
    view.dispatch(view.state.tr.insertText("Well ", 1));
    expect(seen(root)).toBe("Well Before[1][2]After");
    splitBlock(view.state, view.dispatch);
    expect(seen(root)).toBe("Well Before[1][2]After|");
    expect([places[1].insert(image(2)), places[0].insert(image(1))]).toEqual([true, true]);
    expect(seen(root)).toBe("Well Before<1><2>After|");
  });

  it("keep the order they were chosen in, whichever goes in first, and a later choice stands behind", async () => {
    const { root, editor, view } = await open("x\n");
    caret(view, 2);
    const first = name(editor.claimImagePlaces(3)!);
    const second = name(editor.claimImagePlaces(1)!, 4);
    expect(seen(root)).toBe("x[1][2][3][4]");
    for (const [place, number] of [[second[0], 4], [first[1], 2], [first[2], 3]] as const) expect(place.insert(image(number))).toBe(true);
    expect(seen(root)).toBe("x[1]<2><3><4>");
    type(view, "y");
    expect(first[0].insert(image(1))).toBe(true);
    expect(editor.getMarkdown()).toBe(`x${[1, 2, 3, 4].map(written).join("")}y\n`);
  });

  it("put the caret behind the card, and behind the image if it has not moved", async () => {
    const { editor, view } = await open("One two\n");
    caret(view, 1, 4);
    const [place] = editor.claimImagePlaces(1)!;
    expect([view.state.selection.from, view.state.selection.to]).toEqual([4, 4]);
    place.insert(image(1));
    type(view, "!");
    expect(editor.getMarkdown()).toBe(`One${written(1)}! two\n`);
  });

  it("leave a caret elsewhere where it is", async () => {
    const { editor, view } = await open("One two\n");
    caret(view, 4);
    const [place] = editor.claimImagePlaces(1)!;
    caret(view, 8);
    place.insert(image(1));
    type(view, "!");
    expect(editor.getMarkdown()).toBe(`One${written(1)} two!\n`);
  });

  it.each([
    ["the image is in", (place: ImagePlace) => place.insert(image(1))],
    ["it is taken away", (place: ImagePlace) => place.release()],
  ])("give the focus back to the text when %s", async (_, end) => {
    const { editor, view } = await open("One\n");
    caret(view, 4);
    const [first, second] = editor.claimImagePlaces(2)!;
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    end(second);
    expect(document.activeElement).toBe(field);
    first.element!.appendChild(document.createElement("button")).focus();
    expect(document.activeElement).not.toBe(view.dom);
    end(first);
    expect(document.activeElement).toBe(view.dom);
  });

  it.each([
    ["the image is in", (place: ImagePlace) => place.insert(image(1)), `One${written(1)}! two\n`],
    ["it is taken away", (place: ImagePlace) => place.release(), "One! two\n"],
  ])("put the caret where the card was when %s and a block was selected to reach the card", async (_, end, text) => {
    const { editor, view } = await open("One two\n");
    caret(view, 4);
    const [place] = editor.claimImagePlaces(1)!;
    // Escape selects the block and leaves the text. A key would now replace the whole block.
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0)));
    place.element!.appendChild(document.createElement("button")).focus();
    end(place);
    type(view, "!");
    expect(editor.getMarkdown()).toBe(text);
  });

  it("are undone one image at a time, apart from the typing around them", async () => {
    const { editor, view } = await open("\n");
    type(view, "Intro");
    const places = editor.claimImagePlaces(2)!;
    places[0].insert(image(1));
    type(view, "More");
    places[1].insert(image(2));
    const steps = [editor.getMarkdown()];
    while (undo(view.state, view.dispatch)) steps.push(editor.getMarkdown());
    expect(steps.map(text => text.trim())).toEqual([`Intro${written(1)}${written(2)}More`, `Intro${written(1)}More`, `Intro${written(1)}`, "Intro", ""]);
    while (redo(view.state, view.dispatch));
    expect(editor.getMarkdown()).toBe(steps[0]);
  });

  it("stay out of the links and the bold text around them", async () => {
    const { root, editor, view } = await open("a **bold** [link](https://example.test/)\n");
    caret(view, 5);
    const places = name(editor.claimImagePlaces(1)!);
    caret(view, 10);
    places.push(...name(editor.claimImagePlaces(1)!, 2));
    expect(seen(root)).toBe("a bo[1]ld li[2]nk");
    for (const place of places) expect(place.element!.closest("a, strong")).toBeNull();
    places[1].insert(image(2));
    expect(editor.getMarkdown()).toContain(`${written(2)}`);
  });

  it("are taken away without a trace", async () => {
    const { root, editor, view, calls } = await open("Text\n");
    caret(view, 5);
    const places = name(editor.claimImagePlaces(2)!);
    const lost = listen(places);
    places[0].release();
    places[0].release();
    expect(seen(root)).toBe("Text[2]");
    expect(places[0].insert(image(1))).toBe(false);
    places[1].insert(image(2));
    places[1].release();
    await settle();
    expect(lost.map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
    expect([editor.getMarkdown(), calls.edits]).toEqual([`Text${written(2)}\n`, 1]);
  });
});

describe("where a card cannot stand", () => {
  it("is in code, under a pointer that hits no text, and in an editor that takes no edits", async () => {
    const code = await open("~~~\ncommand\n~~~\n");
    expect(code.editor.claimImagePlaces(1)).toBeNull();
    const { editor, view } = await open("Before\n");
    vi.spyOn(view, "posAtCoords").mockReturnValue(null);
    expect(editor.claimImagePlaces(1, { left: -10, top: -10 })).toBeNull();
    editor.setEditable(false);
    expect(editor.claimImagePlaces(1)).toBeNull();
  });

  it("is under the pointer and not at the caret when a file is dropped", async () => {
    const { root, editor, view } = await open("One\n\nTwo\n");
    caret(view, 1);
    vi.spyOn(view, "posAtCoords").mockReturnValue({ pos: 9, inside: 5 });
    name(editor.claimImagePlaces(1, { left: 10, top: 10 })!);
    expect(seen(root)).toBe("One|Two[1]");
    expect(view.state.selection.from).toBe(9);
  });
});

describe("a place in the text", () => {
  it.each([
    ["the start", 1], ["the middle", 4], ["the end", 7],
  ])("at %s of a paragraph goes when all of it is replaced", async (_, pos) => {
    const { root, editor, view } = await open("Before\n\nNext\n");
    caret(view, pos);
    const places = name(editor.claimImagePlaces(1)!);
    const [lost] = listen(places);
    view.dispatch(view.state.tr.insertText("New", 1, 7));
    expect(seen(root)).toBe("New|Next");
    expect(lost).not.toHaveBeenCalled(); // Not from inside ProseMirror's own update.
    await settle();
    expect(lost).toHaveBeenCalledOnce();
    expect(places[0].insert(image(1))).toBe(false);
  });

  it.each([
    ["the words around it are deleted across it", "Before after", 7, (view: EditorView) => view.dispatch(view.state.tr.delete(3, 10))],
    ["everything is replaced", "One\n\nTwo", 9, (view: EditorView) => view.dispatch(view.state.tr.insertText("x", 1, 9))],
    ["its block becomes code", "Before", 4, (view: EditorView) => setBlockType(view.state.schema.nodes.code_block)(view.state, view.dispatch)],
    ["its block is deleted", "One\n\nTwo", 9, (view: EditorView) => view.dispatch(view.state.tr.delete(5, 10))],
  ] as const)("goes when %s", async (_, markdown, pos, edit) => {
    const { editor, view } = await open(markdown);
    caret(view, pos);
    const places = editor.claimImagePlaces(1)!;
    const [lost] = listen(places);
    edit(view);
    await settle();
    expect(lost).toHaveBeenCalledOnce();
  });

  it.each([
    ["the words before it are deleted", "Before after", 7, (view: EditorView) => view.dispatch(view.state.tr.delete(1, 7)), "[1] after"],
    ["the words after it are deleted", "Before after", 7, (view: EditorView) => view.dispatch(view.state.tr.delete(7, 13)), "Before[1]"],
    ["its paragraph is emptied", "Before", 7, (view: EditorView) => view.dispatch(view.state.tr.delete(1, 7)), "[1]"],
    ["its paragraph is joined to the one before", "One\n\nTwo", 6, (view: EditorView) => { caret(view, 6); joinBackward(view.state, view.dispatch); }, "One[1]Two"],
    ["its empty paragraph is joined to the one before", "One\n\n![a](/a)", 6, (view: EditorView) => { view.dispatch(view.state.tr.delete(6, 7)); caret(view, 6); joinBackward(view.state, view.dispatch); }, "One[1]"],
    ["its paragraph becomes a heading", "Title", 6, (view: EditorView) => setBlockType(view.state.schema.nodes.heading, { level: 1 })(view.state, view.dispatch), "Title[1]"],
    ["its block is moved", "One\n\nTwo\n\nThree", 8, (view: EditorView) => moveBlock(view, 5, 0), "Tw[1]o|One|Three"],
    ["the block with only it is moved", "![a](/a)\n\nTwo", 1, (view: EditorView) => { view.dispatch(view.state.tr.delete(1, 2)); moveBlock(view, 0, 7); }, "Two|[1]"],
    ["its block becomes a quote", "One\n\nTwo", 9, (view: EditorView) => turnBlockInto(view, 5, "quote"), "One|Two[1]"],
    ["its block becomes a list", "One\n\nTwo", 9, (view: EditorView) => turnBlockInto(view, 5, "bullet"), "One|Two[1]"],
    ["the image beside it gets another size", "![a](/a)", 2, (view: EditorView) => view.dispatch(view.state.tr.setNodeMarkup(1, undefined, { ...view.state.doc.nodeAt(1)!.attrs, layout: "width=50%" })), "<a>[1]"],
  ] as const)("stays when %s", async (_, markdown, pos, edit, after) => {
    const { root, editor, view } = await open(markdown);
    caret(view, pos);
    const places = name(editor.claimImagePlaces(1)!);
    const [lost] = listen(places);
    edit(view);
    await settle();
    expect(seen(root)).toBe(after);
    expect(lost).not.toHaveBeenCalled();
    expect(places[0].insert(image(1))).toBe(true);
    expect(seen(root)).toBe(after.replace("[1]", "<1>"));
  });

  it("goes with the document it was in, and with the editor", async () => {
    const { root, editor, view } = await open("Before\n");
    const places = editor.claimImagePlaces(2)!;
    const lost = listen(places);
    editor.replaceMarkdown("Before\n");
    await settle();
    expect(lost.map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    expect(seen(root)).toBe("Before");
    expect(places[0].insert(image(1))).toBe(false);
    const late = editor.claimImagePlaces(1)!;
    const [gone] = listen(late);
    opened.splice(opened.indexOf(editor), 1);
    await editor.destroy();
    expect(view.isDestroyed).toBe(true);
    expect(gone).toHaveBeenCalledOnce();
    expect(late[0].insert(image(1))).toBe(false);
    late[0].release();
  });

  it("stays while the editor takes no edits, and takes no image then", async () => {
    const { root, editor } = await open("Text\n");
    const places = name(editor.claimImagePlaces(1)!);
    const [lost] = listen(places);
    editor.setEditable(false);
    await settle();
    expect([places[0].insert(image(1)), lost.mock.calls.length, seen(root)]).toEqual([false, 0, "[1]Text"]);
    editor.setEditable(true);
    expect(places[0].insert(image(1))).toBe(true);
  });

  it("stands with an image already in the note, which goes behind it", async () => {
    // What a list of recent images inserts at the caret is no upload and has no card.
    const { root, editor, view } = await open("Text\n");
    caret(view, 5);
    name(editor.claimImagePlaces(1)!);
    expect(editor.prepareImageInsertion()?.([image(9)])).toBe(true);
    expect(seen(root)).toBe("Text[1]<9>");
  });
});

describe("the place of an image that is being replaced", () => {
  it("is right behind it, and is not the caret's", async () => {
    const { root, editor, view } = await open("a![old](/old)b\n\nElsewhere\n");
    caret(view, 9);
    const [place] = name([editor.placeImageCard(3)]);
    expect(seen(root)).toBe("a<old>[1]b|Elsewhere");
    expect(view.state.selection.from).toBe(9);
    const [lost] = listen([place]);
    view.dispatch(view.state.tr.delete(1, 4));
    await settle();
    expect(lost).toHaveBeenCalledOnce();
  });
});

describe("under a row of pictures", () => {
  const markdown = `${written(1)}${written(2)}<!-- kh-image-row -->\n\nBelow\n`;
  const row = markdown.split("\n")[0];
  async function inRow() {
    const page = await open(markdown);
    page.view.dispatch(page.view.state.tr.setSelection(NodeSelection.create(page.view.state.doc, 1)));
    return page;
  }

  it("images share one paragraph in the order they were chosen, whichever goes in first, with the caret behind them", async () => {
    const { root, editor, view } = await inRow();
    const places = name(editor.claimImagePlaces(3)!, 3);
    expect(seen(root)).toBe("<1><2>|[3]|[4]|[5]|Below");
    expect([places[1].insert(image(4)), seen(root)]).toEqual([true, "<1><2>|[3]<4>[5]|Below"]);
    expect([places[2].insert(image(5)), places[0].insert(image(3))]).toEqual([true, true]);
    type(view, "After");
    expect(seen(root)).toBe("<1><2>|<3><4><5>After|Below");
    expect(editor.getMarkdown()).toBe(`${row}\n\n${written(3)}${written(4)}${written(5)}After\n\nBelow\n`);
  });

  it("what is written meanwhile stands below them and keeps the caret", async () => {
    const { root, editor, view } = await inRow();
    const places = name(editor.claimImagePlaces(2)!, 3);
    const { from, to } = view.state.selection;
    expect(view.someProp("handleTextInput", handler => handler(view, from, to, "After", () => view.state.tr))).toBe(true);
    places.forEach((place, index) => place.insert(image(index + 3)));
    type(view, " all");
    expect(seen(root)).toBe("<1><2>|<3><4>|After all|Below");
  });

  it("a card with the focus leaves it in the text when it goes", async () => {
    const { root, editor, view } = await inRow();
    const places = editor.claimImagePlaces(2)!;
    const focusCard = (place: ImagePlace) => place.element!.appendChild(document.createElement("button")).focus();
    focusCard(places[0]);
    places[0].release();
    expect([document.activeElement, view.state.selection.$from.parent.attrs.imageRow]).toEqual([view.dom, 2]);
    focusCard(places[1]);
    places[1].insert(image(3));
    type(view, "After");
    expect(seen(root)).toBe("<1><2>|<3>After|Below");
  });

  it("is where a place at the row goes when the text is switched to Markdown and back", async () => {
    const { root, editor } = await inRow();
    const [place] = editor.claimImagePlaces(1)!;
    const field = document.body.appendChild(document.createElement("textarea"));
    field.value = markdown;
    const [carried] = claimSourcePlaces(field, () => {}, 1, place.inSource!(markdown)!)!;
    place.release();
    const [back] = name(editor.claimImagePlaces(1, carried.inSource!(markdown)!)!, 3);
    expect(seen(root)).toBe("<1><2>|[3]|Below");
    carried.insert(image(3));
    back.insert(image(3));
    expect([field.value, editor.getMarkdown()]).toEqual(Array(2).fill(`${row}\n\n${written(3)}\n\nBelow\n`));
  });

  it("the card of an image that is being replaced stands in the row, which stays one", async () => {
    const { root, editor, view } = await inRow();
    const [place] = name([editor.placeImageCard(2)], 9);
    expect(seen(root)).toBe("<1>[9]<2>|Below");
    place.release();
    expect([seen(root), view.state.doc.firstChild!.attrs.imageRow, editor.getMarkdown()]).toEqual(["<1><2>|Below", 2, markdown]);
  });
});

describe("switching to Markdown and back", () => {
  const markdown = "One **two** three\n\n![a](/a)![b](/b)\n\n- item\n";
  it("finds the same place in the other text", async () => {
    const { editor, view } = await open(markdown);
    for (const [pos, before] of [[5, "One "], [7, "One **tw"], [8, "One **two"], [17, "One **two** three\n\n![a](/a)"], [view.state.doc.content.size - 3, markdown.trimEnd()]] as const) {
      caret(view, pos);
      const [place] = editor.claimImagePlaces(1)!;
      const point = place.inSource!(markdown)!;
      expect(markdown.slice(0, point.offset), String(pos)).toBe(before);
      place.release();
      caret(view, 1);
      const [back] = editor.claimImagePlaces(1, point)!;
      expect(view.state.selection.from).toBe(1);
      expect(back.inSource!(markdown)).toEqual(point);
      back.release();
    }
  });

  it("finds none in code", async () => {
    const text = "~~~\ncommand\n~~~\n";
    const { editor } = await open(text);
    expect(editor.claimImagePlaces(1, { markdown: text, offset: 7 })).toBeNull();
  });
});

it("costs typing nothing while there is no card", async () => {
  const { editor, view } = await open("Text\n");
  const pending = () => view.state.plugins.map(plugin => plugin.getState(view.state)).find(state => state && typeof state === "object" && "cards" in state);
  const idle = pending();
  editor.claimImagePlaces(1)![0].release();
  type(view, "x");
  expect(idle).toBeDefined();
  expect(pending()).toBe(idle);
});
