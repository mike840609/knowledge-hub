// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { oneLineTitle, readTitleField, unstorableTitle } from "@/lib/one-line-title";
import { parseCreateDocumentInput, parseUpdateDocumentInput } from "@/server/authoring-input";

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

describe("characters no title can hold", () => {
  it.each([["a NUL", "Plan\0"], ["a control character", "Pl\u0007an"], ["half an emoji", "Plan \ud83d"], ["the other half", "\ude00 Plan"]])("%s is refused", (_, title) => {
    expect(unstorableTitle(title)).toBe(true);
    expect(() => parseCreateDocumentInput({ title, markdown: "" })).toThrow("Title contains characters that cannot be saved.");
  });
  it("whole emoji and other scripts are not among them", () => {
    expect(unstorableTitle("請假流程 😀👨‍👩‍👧 é")).toBe(false);
  });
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
  it("drops what no title can hold, so the save is not refused for it", () => {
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
