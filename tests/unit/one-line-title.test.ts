// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { oneLineTitle, readTitleField } from "@/lib/one-line-title";
import { parseCreateDocumentInput, parseSeedTitle, parseUpdateDocumentInput } from "@/server/authoring-input";

/** A title is one line of text (2026-12-27-operation-gaps-design.md, part 3). */
describe("a title's line breaks", () => {
  it.each([
    ["Plan\nQ3", "Plan Q3"],
    ["Plan \r\n\r\n  Q3", "Plan Q3"],
    ["Plan\u2028Q3\u2029\u0085Q4", "Plan Q3 Q4"],
    ["two  spaces\tand a tab", "two  spaces\tand a tab"],
  ])("%j is read as %j", (raw, title) => expect(oneLineTitle(raw)).toBe(title));

  it("become spaces when a document is made or saved", () => {
    expect(parseCreateDocumentInput({ title: " Plan\nQ3\n", markdown: "" }).title).toBe("Plan Q3");
    expect(parseUpdateDocumentInput({ title: "Plan\r\nQ3", markdown: "", expectedCurrentRevisionId: "r" }).title).toBe("Plan Q3");
    expect(parseCreateDocumentInput({ filename: "a.md", markdown: "---\ntitle: |\n  Plan\n  Q3\n---\n" }).title).toBe("Plan Q3");
  });

  it("leave nothing of a title that was only line breaks", () => {
    expect(() => parseCreateDocumentInput({ title: "\n\n", markdown: "" })).toThrow("Provide a non-empty title.");
  });
});

describe("a long run of blanks", () => {
  it("takes no longer than its length, with or without a line break after it", () => {
    const blanks = " ".repeat(400_000);
    const started = performance.now();
    expect(oneLineTitle(`a${blanks}b`)).toBe(`a${blanks}b`);
    expect(oneLineTitle(`a${blanks}\n${blanks}b`)).toBe("a b");
    expect(performance.now() - started).toBeLessThan(500);
  });
  it("in an uploaded file's title is refused for its length", () => {
    expect(() => parseCreateDocumentInput({ filename: "a.md", markdown: `---\ntitle: "a${" ".repeat(400_000)}b"\n---\n` })).toThrow("Title is too long.");
  });
});

describe("characters no title can hold", () => {
  it.each([["a NUL", "Plan\0"], ["a control character", "Pl\u0007an"], ["half an emoji", "Plan \ud83d"], ["the other half", "\ude00 Plan"]])("%s is left out, not refused: nobody can see it to take it out", (_, title) => {
    expect(oneLineTitle(title).trim()).toBe("Plan");
    expect(parseCreateDocumentInput({ title, markdown: "" }).title).toBe("Plan");
    expect(parseUpdateDocumentInput({ title, markdown: "", expectedCurrentRevisionId: "r" }).title).toBe("Plan");
  });
  it("whole emoji and other scripts are not among them", () => {
    expect(oneLineTitle("請假流程 😀👨‍👩‍👧 é")).toBe("請假流程 😀👨‍👩‍👧 é");
  });
  it("leave nothing of a title that was only those", () => {
    expect(() => parseCreateDocumentInput({ title: "\u0007", markdown: "" })).toThrow("Provide a non-empty title.");
  });
});

it("an uploaded file's own title property is one line too, since the page is named from it", () => {
  const upload = parseCreateDocumentInput({ filename: "a.md", markdown: "---\ntitle: |\n  Plan\n  Q3\nowner: hr\n---\n" });
  expect(upload.metadata).toEqual({ title: "Plan Q3", owner: "hr" });
  expect(parseCreateDocumentInput({ filename: "a.md", markdown: "---\ntitle: 5\n---\n# Heading\n" }).metadata).toEqual({ title: 5 });
});

it("a title offered in an address is not used when it would be saved as another", () => {
  expect(["Plan\u0007", "Plan\u2028Q3", "Plan \ud83d"].map(parseSeedTitle)).toEqual([null, null, null]);
});

describe("the title field", () => {
  function field(value: string, caret: number) {
    const input = document.createElement("textarea");
    input.value = value;
    input.setSelectionRange(caret, caret);
    return input;
  }
  it("takes a pasted break as a space, with the caret where it was", () => {
    const input = field("Plan\nQ3 review", 7);
    expect(readTitleField(input)).toBe("Plan Q3 review");
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["Plan Q3 review", 7, 7]);
  });
  it("drops what no title can hold", () => {
    // The caret is after "Q": a textarea holds a break as one character.
    const input = field("Pl\u0007an\n\n Q3 \ud83d", 9);
    expect(readTitleField(input)).toBe("Plan Q3 ");
    expect(input.selectionStart).toBe(6);
  });
  it("leaves the field alone when there is nothing to change", () => {
    const input = field("Plan", 2);
    expect(readTitleField(input)).toBe("Plan");
    expect(input.selectionStart).toBe(2);
  });
});
