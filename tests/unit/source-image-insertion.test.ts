// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { onlyImageDestinations, prepareSourceInsertion } from "@/components/knowledge/editor/source-image-insertion";

const image = { alt: "New", url: "/api/assets/0199f000-0000-7000-8000-000000000011" };
const picture = `![New](${image.url})`;

afterEach(() => { document.body.replaceChildren(); });

const shared = "/s/token/assets/private";
const inline = `![private](${shared})`;
const reference = `![private][photo]\n\n[photo]: <${shared}>`;

it.each([
  [`Before ${inline} after`, true],
  [`\uFEFF${inline}${inline}`, true],
  [reference, true],
  [`[link][photo] and ${reference}`, false],
  [`${inline} ${shared}`, false],
  [`${picture} [address](${shared})`, false],
  [`${picture} ![incomplete](${shared}`, false],
  ["`" + inline + "`", false],
  [`![${shared}](${image.url})`, false],
  [`![shown](${image.url} "${shared}")`, false],
] as const)("delegates sensitive URLs to the Markdown paste parser only for real images in %j", (markdown, allowed) => {
  const offsets = Array.from(markdown.matchAll(new RegExp(shared, "g")), match => match.index);
  expect(onlyImageDestinations(markdown, offsets)).toBe(allowed);
});

function begin(value: string, position: number) {
  const field = document.body.appendChild(document.createElement("textarea"));
  field.value = value;
  field.setSelectionRange(position, position);
  const controller = new AbortController();
  const change = vi.fn();
  const insert = prepareSourceInsertion(field, change, controller.signal)!;
  return { field, controller, change, finish: () => insert([image]), insert };
}

it.each([
  ["# Before title", 8],
  ["| A | B |\n| - | - |\n| left | right |", 26],
] as const)("keeps a batch inline in %j", (original, offset) => {
  const { change, insert } = begin(original, offset);
  expect(insert([image, image])).toBe(true);
  expect(change).toHaveBeenCalledWith(original.slice(0, offset) + picture + picture + original.slice(offset));
});

it.each([
  ["![Old](/old.png)", 1, "before"],
  ["\uFEFF![Old](/old.png)", 14, "after"],
  ["![Old][photo]\n\n[photo]: /old.png", 2, "before"],
])("does not split an existing image at %j", (original, offset, where) => {
  const { change, finish } = begin(original, offset);
  expect(finish()).toBe(true);
  expect(change).toHaveBeenCalledWith(where === "before" ? picture + original : original + picture);
});

it("preserves edits on either side, keeps new typing after the anchor and never replaces selected text", () => {
  const { field, change, finish } = begin("Left Right", 5);
  function edit(at: number, remove: number, text: string) {
    field.setSelectionRange(at, at + remove);
    field.dispatchEvent(new InputEvent("beforeinput"));
    field.setRangeText(text, at, at + remove, "end");
    field.dispatchEvent(new InputEvent("input"));
  }
  edit(5, 0, "here ");
  edit(0, 4, "Before");
  edit(12, 5, "after");
  field.setSelectionRange(0, 6);
  expect(finish()).toBe(true);
  expect(change).toHaveBeenCalledWith(`Before ${picture}here after`);
  expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe("Before");
});

it.each(["abort", "replaced", "replaced without beforeinput", "crossed"])("skips an obsolete insertion point (%s)", reason => {
  const { field, controller, change, finish } = begin("Some original words", reason === "crossed" ? 5 : 19);
  if (reason === "abort") controller.abort();
  if (reason.startsWith("replaced")) field.value = "New";
  if (reason === "replaced without beforeinput") field.dispatchEvent(new InputEvent("input"));
  if (reason === "crossed") {
    field.setSelectionRange(2, 8);
    field.dispatchEvent(new InputEvent("beforeinput"));
    field.setRangeText("", 2, 8, "end");
    field.dispatchEvent(new InputEvent("input"));
  }
  const current = field.value;
  expect(finish()).toBe(false);
  expect(field.value).toBe(current);
  expect(change).not.toHaveBeenCalled();
});
