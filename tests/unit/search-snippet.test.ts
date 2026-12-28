import { describe, expect, it } from "vitest";
import { plainSearchSnippet } from "@/lib/search-snippet";

describe("plainSearchSnippet", () => {
  it("removes a repeated document heading and unfinished image syntax", () => {
    expect(plainSearchSnippet(
      "# 💰 Assets Tracker 使用說明\n歡迎使用 **Assets Tracker**！\n![Assets Tracker Dashboar",
    )).toBe("歡迎使用 Assets Tracker！");
  });

  it("keeps meaningful text from links, wiki links and list excerpts", () => {
    expect(plainSearchSnippet(
      "- See [setup guide](https://example.com/setup) and [[Notes/Source|source notes]].",
    )).toBe("See setup guide and source notes.");
  });

  it("hides a block link's Markdown target comment", () => {
    expect(plainSearchSnippet("Before.\n<!-- kh-block-f81d4fae-7dec-11d0-a765-00a0c91e6bf7 -->\n\nRoadmap notes."))
      .toBe("Before. Roadmap notes.");
  });

  it("removes a leading heading even when it differs from the saved title", () => {
    expect(plainSearchSnippet("# Release notes\nNew content"))
      .toBe("New content");
  });

  it("keeps link labels when a database excerpt cuts off the URL", () => {
    expect(plainSearchSnippet("See [Assets Tracker on GitHub](https://github.com/example/a"))
      .toBe("See Assets Tracker on GitHub");
  });

  it("leaves an uncut excerpt unmarked", () => {
    expect(plainSearchSnippet("Whole body.", { start: false, end: false })).toBe("Whole body.");
  });

  it("drops a word cut in half at the start and marks the cut", () => {
    expect(plainSearchSnippet("ems where /bin/sh runs", { start: true, end: false }))
      .toBe("…where /bin/sh runs");
  });

  it("drops half a Markdown link at the start rather than showing its syntax", () => {
    expect(plainSearchSnippet("guide](https://example.com) and more", { start: true, end: false }))
      .toBe("…and more");
  });

  it("keeps CJK text at a cut edge, where every character is a boundary", () => {
    expect(plainSearchSnippet("指令指南與說明", { start: true, end: true })).toBe("…指令指南與說明…");
  });

  it("drops a word cut in half at the end and marks the cut", () => {
    expect(plainSearchSnippet("the first match, then rror", { start: false, end: true }))
      .toBe("the first match, then…");
  });

  it("reads a wiki link whose closing brackets were cut to one as its target", () => {
    expect(plainSearchSnippet("見 [[Tool/git-common-commands]", { start: false, end: false }))
      .toBe("見 Tool/git-common-commands");
    expect(plainSearchSnippet("見 [[Tool/git|git 常用指令]", { start: false, end: false }))
      .toBe("見 git 常用指令");
  });

  it("drops task boxes, whole or cut at the start", () => {
    expect(plainSearchSnippet("- [x] Pick the team\n- [ ] Agree on the plan\n1. [X] Ship"))
      .toBe("Pick the team Agree on the plan Ship");
    expect(plainSearchSnippet("- [ ] Agree on the plan", { start: true, end: false })).toBe("…Agree on the plan");
    expect(plainSearchSnippet("[ ] Agree on the plan", { start: true, end: false })).toBe("…Agree on the plan");
  });

  it("keeps brackets that are not a task box", () => {
    expect(plainSearchSnippet("Set arr[x] to 1, and see [x] below.")).toBe("Set arr[x] to 1, and see [x] below.");
  });

  it("drops a code fence with its language and keeps the code", () => {
    expect(plainSearchSnippet("Run this:\n\n```ts title=a\nexport const a = 1;\n```\n\n~~~\nplain\n~~~\nDone."))
      .toBe("Run this: export const a = 1; plain Done.");
  });

  it("drops rules, and a table's own, but not a dash in prose", () => {
    expect(plainSearchSnippet("One\n\n---\n\n| Owner | Due |\n| :--- | ---: |\n| Data | 5 Jan |\n\nAdd --- here"))
      .toBe("One Owner Due Data 5 Jan Add --- here");
  });

  it("returns nothing, not a lone ellipsis, when the cut leaves no text", () => {
    expect(plainSearchSnippet("https://example.com/very/long", { start: true, end: true })).toBe("");
  });

  it("drops a callout's marker and keeps its words", () => {
    expect(plainSearchSnippet("> [!WARNING]\n> Back up first.\n\nThen go on.")).toBe("Back up first. Then go on.");
    // The cut took the quote mark.
    expect(plainSearchSnippet("> [!TIP]\n> Use the menu.", { start: true, end: false })).toBe("…Use the menu.");
    expect(plainSearchSnippet("Write [!WARNING] to begin one.")).toBe("Write [!WARNING] to begin one.");
  });

  it("drops the tags the reader builds, and only those", () => {
    expect(plainSearchSnippet("<details open>\n<summary>H<sub>2</sub>O plan</summary>\n\nBody<br>two\n\n</details>")).toBe("H2O plan Body two");
    expect(plainSearchSnippet('<summary><a href="https://example.com/a">The plan</a></summary>')).toBe("The plan");
    expect(plainSearchSnippet("A List<String> and <b>bold</b> stay.")).toBe("A List<String> and <b>bold</b> stay.");
  });

  it("keeps a tag that is written as code", () => {
    expect(plainSearchSnippet("Write `<br>` for a line.\n\n```html\n<details>\n```")).toBe("Write <br> for a line. <details>");
  });

  it("drops a diagram's source unless the search is in it", () => {
    const text = "Before.\n\n```mermaid\nflowchart LR\n  A[Order] --> B\n```\n\nAfter.";
    expect(plainSearchSnippet(text)).toBe("Before. After.");
    expect(plainSearchSnippet(text, undefined, ["before"])).toBe("Before. After.");
    expect(plainSearchSnippet(text, undefined, ["order"])).toContain("A[Order]");
    // Cut before its closing fence.
    expect(plainSearchSnippet("Before.\n\n```mermaid\nflowchart LR\n  A --", { start: false, end: true })).toBe("Before.…");
  });
});
