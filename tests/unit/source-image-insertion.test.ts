// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { claimSourcePlaces, onlyImageDestinations, prepareSourceInsertion, prepareSourcePreview, sourceDropLine } from "@/components/knowledge/editor/source-image-insertion";
import { imageContext } from "@/components/knowledge/editor/source-image-context";
import type { AnalysisRequest, AnalysisResponse } from "@/components/knowledge/editor/document-analysis";
import * as parser from "@/shared/markdown/parse";

const image = { alt: "New", url: "/api/assets/0199f000-0000-7000-8000-000000000011" };
const picture = `![New](${image.url})`;

afterEach(() => { document.body.replaceChildren(); });

function sourceField() {
  const doc = document.implementation.createHTMLDocument();
  const field = doc.body.appendChild(doc.createElement("textarea"));
  Object.defineProperty(doc, "caretPositionFromPoint", { value: (offset: number, top: number) => ({
    offsetNode: field, offset, getClientRect: () => ({ left: 72, top, height: 18 }),
  }) });
  return field;
}

it("reuses the Markdown block boundaries while dragging and forgets them after an edit", () => {
  const field = sourceField();
  const parse = vi.spyOn(parser, "parseMarkdown");
  field.value = "A paragraph with [a link](/target).\n\n" + "Unrelated text.\n\n".repeat(100);
  expect(sourceDropLine(field, { left: 2, top: 30 })).toMatchObject({ top: 30 });
  parse.mockClear();
  expect(sourceDropLine(field, { left: 3, top: 30 })).toMatchObject({ top: 30 });
  expect(sourceDropLine(field, { left: 3, top: 60 })).toMatchObject({ top: 60 });
  expect(parse.mock.calls.some(([text]) => text.includes("Unrelated text"))).toBe(false);
  field.value = "A `code span`";
  expect(sourceDropLine(field, { left: 3, top: 60 })).toBeNull();
});

it.each([
  ["<br />\n▸\nAnother paragraph", false],
  ["<details>\n<summary>Title</summary>\n▸\nBody\n\n</details>", false],
  ["- A\n\n    ▸", true],
  ["- A\n\n    ▸\n\nAnother paragraph", true],
  ["First\n▸\nLast", true],
  ["    code\n\n    ▸", false],
] as const)("uses the same block context for preview and drop in %j", (marked, allowed) => {
  const field = sourceField();
  field.value = marked.replace("▸", "");
  const point = { left: marked.indexOf("▸"), top: 30 };
  const preview = sourceDropLine(field, point);
  const controller = new AbortController();
  const insert = prepareSourceInsertion(field, () => {}, controller.signal, point);
  controller.abort();
  expect(!!insert).toBe(allowed);
  expect(!!preview).toBe(allowed);
});

it.each([
  ["list", "- Outside\n", "- A task with [a link](/docs).\n", "- End"],
  ["table", "| Outside | Note |\n| - | - |\n", "| A task | [a link](/docs) |\n", "| Last | End |"],
] as const)("keeps the first and subsequent drag events over a long %s local", (_, start, line, end) => {
  const field = sourceField();
  field.value = start + line.repeat(1000) + end;
  const parse = vi.spyOn(parser, "parseMarkdown");
  const middle = start.length + line.length * 500;
  expect(sourceDropLine(field, { left: middle + 4, top: 60 })).toMatchObject({ top: 60 });
  expect(sourceDropLine(field, { left: middle + 5, top: 80 })).toMatchObject({ top: 80 });
  expect(sourceDropLine(field, { left: middle + line.indexOf("docs"), top: 80 })).toBeNull();
  // Parsing the entire list/table on the UI thread stalls pointer movement.
  expect(parse.mock.calls.some(([text]) => text.includes("Outside") || text.includes("End"))).toBe(false);
});

const manyLines = "Some long line of text in this note.\n".repeat(100);
it.each([
  "~~~ts\nline\nline\nline\nline\n~~~\n▸\nHello",
  "~~~ts\nline\nline\nline\nline\n~~~\n\nHel▸lo",
  "Text <em>italic</em>\n▸\nLast",
  "<!-- closed -->\n▸\nLast",
])("previews valid text after a closed construct in %j", tail => {
  const field = sourceField();
  const marked = manyLines + "\n" + tail;
  field.value = marked.replace("▸", "");
  const point = { left: marked.indexOf("▸"), top: 50 };
  expect(sourceDropLine(field, point)).toMatchObject({ top: 50 });
  expect(prepareSourceInsertion(field, () => {}, new AbortController().signal, point)).toBeTypeOf("function");
});

it.each([
  ["- List item\n\n    ", true],
  ["Paragraph\n    ", true],
  ["    ", false],
] as const)("distinguishes indented continuations from code after %j", (prefix, allowed) => {
  const field = sourceField();
  field.value = prefix + manyLines.replaceAll("\n", "\n    ") + "End";
  const point = { left: field.value.length - 1, top: 50 };
  expect(!!sourceDropLine(field, point)).toBe(allowed);
  expect(!!prepareSourceInsertion(field, () => {}, new AbortController().signal, point)).toBe(allowed);
});

it("does not move a failed worker's full-document parse to the UI thread", async () => {
  const field = sourceField();
  field.value = "`example`\n\n" + manyLines.repeat(5) + "\nLast paragraph.";
  vi.stubGlobal("Worker", class { constructor() { throw new Error("Worker unavailable"); } });
  const parse = vi.spyOn(parser, "parseMarkdown");
  const dispose = prepareSourcePreview(field);
  try {
    await Promise.resolve();
    expect(sourceDropLine(field, { left: field.value.length - 2, top: 50 })).toMatchObject({ top: 50 });
    expect(parse.mock.calls.some(([source]) => source.includes("example"))).toBe(false);
  } finally {
    dispose();
    vi.unstubAllGlobals();
  }
});

it.each([
  ["~~~", "", ""],
  ["````", "", ""],
  ["~~~", "\uFEFF", ""],
  ["~~~", "", "> "],
  ["~~~", "", "> > "],
] as const)("recognizes distant %s fences with prefix %j and quote %j without a worker", (fence, prefix, quote) => {
  const field = sourceField();
  const code = prefix + (fence + "ts\n" + manyLines.repeat(2) + "\n```\n" + manyLines.repeat(2)).replace(/^/gm, quote);
  field.value = code + fence + "\n\nNormal paragraph";
  const parse = vi.spyOn(parser, "parseMarkdown");
  expect(sourceDropLine(field, { left: code.length - 20, top: 30 })).toBeNull();
  expect(sourceDropLine(field, { left: field.value.length - 3, top: 80 })).toMatchObject({ top: 80 });
  expect(parse.mock.calls.some(([text]) => text.includes(fence + "ts"))).toBe(false);
});

it("prepares changed Markdown before the first drag after typing or an upload", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", class {
    onmessage?: (message: MessageEvent<AnalysisResponse>) => void;
    postMessage({ id, markdown }: AnalysisRequest) {
      setTimeout(() => this.onmessage?.(new MessageEvent("message", { data: { id, result: imageContext(markdown) } })), 20);
    }
    terminate() {}
  });
  const field = sourceField();
  const dispose = prepareSourcePreview(field);
  try {
    field.value = "Plain words\n\n" + manyLines + "\n`code`";
    field.dispatchEvent(new InputEvent("input"));
    await vi.advanceTimersByTimeAsync(500);
    expect(sourceDropLine(field, { left: 4, top: 30 })).toMatchObject({ top: 30 });
    const controller = new AbortController();
    const insert = prepareSourceInsertion(field, () => {}, controller.signal, { left: 4, top: 30 });
    expect(insert?.([image])).toBe(true);
    controller.abort();
    await vi.advanceTimersByTimeAsync(500);
    expect(sourceDropLine(field, { left: 2, top: 60 })).toMatchObject({ top: 60 });
    field.value = "~~~\n" + field.value;
    field.dispatchEvent(new InputEvent("input"));
    await vi.advanceTimersByTimeAsync(500);
    expect(sourceDropLine(field, { left: 9, top: 30 })).toBeNull();
  } finally {
    dispose();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it.each([
  ["fenced code", "~~~ts\n" + manyLines + "const x = ▸1;\n~~~"],
  ["inline code", "A `literal " + manyLines + "some▸ code`"],
  ["HTML", "<details>\n<summary>Title</summary>\n" + manyLines + "▸\n\n</details>"],
  ["reference destination", "[article][sec▸tion]\n\n" + manyLines + "\n[section]: /read"],
  ["long link URL", "[go](https://example.org/" + "a".repeat(1200) + "▸" + "b".repeat(1100) + ")"],
  ["long bare URL", "https://example.org/" + "a".repeat(1200) + "▸" + "b".repeat(1100)],
])("honors distant %s syntax outside the local hover sample", (_, marked) => {
  const field = sourceField();
  field.value = marked.replace("▸", "");
  const point = { left: marked.indexOf("▸"), top: 30 };
  expect(sourceDropLine(field, point)).toBeNull();
  expect(prepareSourceInsertion(field, () => {}, new AbortController().signal, point)).toBeNull();
});

it.each(["", "\uFEFF"])("previews the same edge as a drop on a sized image in a long document, prefix %j", prefix => {
  const field = sourceField();
  const old = "![Old](" + image.url + ")";
  const sized = prefix + old + "<!-- kh-image width=50% align=center -->";
  field.value = sized + "\n\n" + manyLines;
  const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return [new DOMRect(this.previousSibling?.textContent?.length ?? 0, 10, 0, 18)] as unknown as DOMRectList;
  });
  try {
    const point = { left: prefix.length + Math.ceil(old.length / 2), top: 30 };
    expect(sourceDropLine(field, point)?.left).toBe(sized.length - 1);
    const change = vi.fn();
    const insert = prepareSourceInsertion(field, change, new AbortController().signal, point);
    expect(insert?.([image])).toBe(true);
    expect(change).toHaveBeenCalledWith(sized + picture + "\n\n" + manyLines);
  } finally {
    rects.mockRestore();
  }
});

it("previews the edge of a reference picture with a distant definition", () => {
  const field = sourceField();
  field.value = "![Old][section]\n\n" + manyLines + "\n[section]: /picture";
  // A true hit would put the caret at 72. The snapped edge needs a fresh measurement.
  const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return [new DOMRect((this.previousSibling?.textContent?.length ?? 0) * 10, 10, 0, 18)] as unknown as DOMRectList;
  });
  try {
    expect(sourceDropLine(field, { left: 10, top: 30 })).toMatchObject({ left: 149 });
  } finally {
    rects.mockRestore();
  }
});

const shared = "/s/token/assets/private";
const inline = `![private](${shared})`;
const reference = `![private][photo]\n\n[photo]: <${shared}>`;

it.each([
  [`Before ${inline} after`, true],
  [`https://example.test/guide${inline}`, false],
  [`\uFEFF${inline}${inline}`, true],
  [reference, true],
  [`[link][photo] and ${reference}`, false],
  [`${inline} ${shared}`, false],
  [`${picture} [address](${shared})`, false],
  [`${picture} ![incomplete](${shared}`, false],
  ["`" + inline + "`", false],
  [`![${shared}](${image.url})`, false],
  [`![literal\\](${shared})](/)`, false],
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
  "```ts\nconst a = ▸1;\n```",
  "~~~\nunfinished ▸code",
  "    indented ▸code",
  "A `literal ▸example`.",
  "![Old](/old) `literal ▸example`",
  "\uFEFF`literal ▸example`",
  "[read](https://example.test/pa▸th)",
  "https://example.test/guide▸",
  "[read](<https://example.test/pa▸th>)",
  "[read](/path \"ti▸tle\")",
  "[read][ref]\n\n[ref]: /pa▸th",
  "[read][re▸f]\n\n[ref]: /path",
  "A backslash \\▸escapes the image.",
])("rejects a source upload before it starts where the image would be literal in %j", marked => {
  const { insert, change } = begin(marked.replace("▸", ""), marked.indexOf("▸"));
  expect(insert).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it.each([
  ["`", "`"],
  ["```\n", "\n```"],
  ["[read](", ")"],
])("rejects a mapped point that became literal during upload (%s)", (start, end) => {
  const { field, change, finish } = begin("path", 2);
  for (const [position, text] of [[0, start], [start.length + 4, end]] as const) {
    field.setSelectionRange(position, position);
    field.dispatchEvent(new InputEvent("beforeinput"));
    field.setRangeText(text, position, position, "end");
    field.dispatchEvent(new InputEvent("input"));
  }
  expect(finish()).toBe(false);
  expect(field.value).toBe(start + "path" + end);
  expect(change).not.toHaveBeenCalled();
});

it.each([
  ["Plain paragraph", 5],
  ["[Go here](/target)", 4],
  ["# Before title", 8],
  ["| A | B |\n| - | - |\n| left | right |", 26],
] as const)("keeps a batch inline in %j", (original, offset) => {
  const { change, insert } = begin(original, offset);
  expect(insert([image, image])).toBe(true);
  expect(change).toHaveBeenCalledWith(original.slice(0, offset) + picture + picture + original.slice(offset));
});

it("checks a moved anchor even if edits restore the original text", () => {
  const original = "`code` end";
  const { field, change, finish } = begin(original, 8);
  for (const [start, end, text] of [[0, 8, original.slice(0, 3)], [3, 5, original.slice(3)]] as const) {
    field.setSelectionRange(start, end);
    field.dispatchEvent(new InputEvent("beforeinput"));
    field.setRangeText(text, start, end, "end");
    field.dispatchEvent(new InputEvent("input"));
  }
  expect(field.value).toBe(original);
  expect(finish()).toBe(false);
  expect(change).not.toHaveBeenCalled();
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

it("keeps the old layout attached when dropping on an image boundary or its comment", () => {
  const old = "![Old](/old.png)";
  const original = old + "<!-- kh-image width=50% align=center -->";
  expect(imageContext(original)).toEqual([{ start: 0, end: original.length, imageEnd: old.length, image: true }]);
  for (const offset of [old.length, old.length + 8, original.length - 1]) {
    const { change, finish } = begin(original, offset);
    expect(finish()).toBe(true);
    expect(change).toHaveBeenCalledWith(original + picture);
  }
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

/** What the browser does for a writer: the two events around a change, with the selection it replaces. */
function write(field: HTMLTextAreaElement, text: string, from = field.selectionStart, to = field.selectionEnd) {
  field.setSelectionRange(from, to);
  field.dispatchEvent(new InputEvent("beforeinput"));
  field.setRangeText(text, from, to, "end");
  field.dispatchEvent(new InputEvent("input"));
}
function claim(value: string, position: number, count: number) {
  const field = document.body.appendChild(document.createElement("textarea"));
  field.value = value;
  field.setSelectionRange(position, position);
  const change = vi.fn();
  const places = claimSourcePlaces(field, change, count)!;
  const lost = places.map(place => (place.onLost = vi.fn()));
  return { field, change, places, lost };
}
const numbered = (number: number) => ({ alt: String(number), url: image.url });
const writtenAs = (...numbers: number[]) => numbers.map(number => `![${number}](${image.url})`).join("");
const told = () => new Promise(resolve => setTimeout(resolve));

it("puts images on their way in the order they were chosen, whichever is ready first, before what is typed meanwhile", () => {
  const { field, change, places } = claim("Before after", 7, 3);
  write(field, "typed ");
  expect(places[2].insert(numbered(3))).toBe(true);
  write(field, "More. ", 0, 0);
  expect(places[0].insert(numbered(1))).toBe(true);
  expect(places[1].insert(numbered(2))).toBe(true);
  expect(change).toHaveBeenLastCalledWith(`More. Before ${writtenAs(1, 2, 3)}typed after`);
  // Each image goes in once.
  expect(places[1].insert(numbered(2))).toBe(false);
});

it("puts images on their way under a row of pictures, where the later ones join the first", () => {
  const row = `${picture}${picture}<!-- kh-image-row -->`;
  const { field, places } = claim(`${row}\n\nBelow`, 3, 3);
  places[0].insert(numbered(1));
  places[1].insert(numbered(2));
  // A caret that waited at the row goes behind them too.
  write(field, "After");
  expect(field.value).toBe(`${row}\n\n${writtenAs(1, 2)}After\n\nBelow`);
  expect(places[2].insert(numbered(3))).toBe(true);
  expect(field.value).toBe(`${row}\n\n${writtenAs(1, 2, 3)}After\n\nBelow`);
});

it("leaves a caret that has not moved behind all the images", () => {
  const { field, places } = claim("Before", 6, 2);
  places[1].insert(numbered(2));
  places[0].insert(numbered(1));
  write(field, " after");
  expect(field.value).toBe(`Before${writtenAs(1, 2)} after`);
});

it("puts an image that is stored already behind those on their way at the same place", () => {
  const { field, places } = claim("Text", 4, 1);
  prepareSourceInsertion(field, () => {}, new AbortController().signal)!([numbered(9)]);
  places[0].insert(numbered(1));
  expect(field.value).toBe(`Text${writtenAs(1, 9)}`);
});

it("tells each place whose text is gone, once, and keeps the others", async () => {
  const { field, places, lost } = claim("One two three", 5, 1);
  field.setSelectionRange(13, 13);
  const [kept] = claimSourcePlaces(field, () => {}, 1)!;
  kept.onLost = vi.fn();
  write(field, "", 4, 8);
  // Not within the event, nor in a microtask, which can run between two of its listeners: React would then put the old
  // text back into the field before its own listener has read the new one.
  await Promise.resolve();
  expect(lost[0]).not.toHaveBeenCalled();
  write(field, "!", 0, 0);
  await told();
  expect(lost[0]).toHaveBeenCalledOnce();
  expect(places[0].insert(image)).toBe(false);
  expect(kept.onLost).not.toHaveBeenCalled();
  expect(kept.insert(numbered(1))).toBe(true);
  expect(field.value).toBe(`!One three${writtenAs(1)}`);
});

it("knows before the image is stored that it would end up in code", () => {
  const { field, places } = claim("Before after", 7, 1);
  expect(places[0].gone!()).toBe(false);
  write(field, "`", 0, 0);
  expect(places[0].gone!()).toBe(false);
  write(field, "`", field.value.length, field.value.length);
  expect([field.value, places[0].gone!()]).toEqual(["`Before after`", true]);
  places[0].release();
  expect(places[0].gone!()).toBe(true);
});

it("tells every place when the text is replaced without an event, as soon as there is a new one", async () => {
  const { field, places, lost } = claim("Text", 4, 2);
  places[1].release();
  field.value = "Another revision";
  expect(places[0].insert(image)).toBe(false);
  expect(claimSourcePlaces(field, () => {}, 1)).toHaveLength(1);
  await told();
  expect(lost.map(({ mock }) => mock.calls.length)).toEqual([1, 0]);
});

it("does not claim a place in code", () => {
  const field = document.body.appendChild(document.createElement("textarea"));
  field.value = "`code`";
  field.setSelectionRange(3, 3);
  expect(claimSourcePlaces(field, () => {}, 2)).toBeNull();
});

it("takes a place over from the rendered editor and gives it back, without the caret or the focus", () => {
  const { field, places } = claim("Before after", 7, 1);
  write(field, "Well. ", 0, 0);
  const point = places[0].inSource!(field.value)!;
  expect(point).toEqual({ markdown: "Well. Before after", offset: 13 });
  places[0].release();
  expect(places[0].inSource!(field.value)).toBeNull();
  field.setSelectionRange(2, 2);
  field.blur();
  const [back] = claimSourcePlaces(field, () => {}, 1, point)!;
  expect([document.activeElement === field, field.selectionStart]).toEqual([false, 2]);
  expect(back.inSource!(field.value)).toEqual(point);
  // The text it was in is not the one in the field.
  expect(claimSourcePlaces(field, () => {}, 1, { markdown: "Other", offset: 1 })).toBeNull();
});
