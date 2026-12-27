import { describe, expect, it } from "vitest";
import { applyLinkEdits, repairPreview, scanLinkEdits, uniqueLinkTitles } from "@/modules/knowledge/domain/link-edits";

describe("link suggestions in the active note", () => {
  it("excludes the current document, ambiguous names and invalid targets", () => {
    const targets = ["Here", "Another", "DUP", "dup", "a/b", "x#y", "x|y", "[abc]"].map((title, index) => ({ title, documentId: String(index) }));
    expect(uniqueLinkTitles(targets, "0")).toEqual(["Another"]);
  });

  it("chooses the longest literal name, honors boundaries and keeps original casing", () => {
    const markdown = "Atlas Project and **atlas** plus AtlasX. C++! 中文。";
    const { mentions } = scanLinkEdits(markdown, ["Atlas", "Atlas Project", "C++", "中文"], new Set());
    expect(mentions.map(row => row.before)).toEqual(["Atlas Project", "atlas", "C++", "中文"]);
    expect(applyLinkEdits(markdown, [mentions[1]])).toBe("Atlas Project and **[[Atlas|atlas]]** plus AtlasX. C++! 中文。");
    expect(applyLinkEdits("Edited " + markdown, mentions)).toBeNull();
  });

  it("leaves links, escaped examples, embeds, images and code alone", () => {
    const markdown = [
      "Atlas and [[Atlas]] [[Plan|Atlas]] ![[Atlas]] \\[\\[Atlas\\]\\] [Atlas](a.md) ![Atlas](a.png) `Atlas`",
      "", "~~~", "Atlas", "~~~",
    ].join("\n");
    expect(scanLinkEdits(markdown, ["Atlas"], new Set()).mentions).toEqual([{ start: 0, before: "Atlas", after: "[[Atlas]]" }]);
  });

  it("previews repeated broken links in order and preserves fragments and aliases", () => {
    const markdown = "[[Old]] plus [[Keep]] and [[old#Details|Read]] and [Label](gone.md#part). ![[Old]] `[[Old]]`";
    const { broken } = scanLinkEdits(markdown, [], new Set(["WIKI:old", "WIKI:keep", "PATH:gone.md"]));
    const preview = repairPreview(broken, new Map([["PATH:gone.md", "New"], ["WIKI:old", "Atlas"]]));
    expect(preview.map(edit => edit.before)).toEqual(["[[Old]]", "[[old#Details|Read]]", "[Label](gone.md#part)"]);
    expect(applyLinkEdits(markdown, preview)).toBe("[[Atlas]] plus [[Keep]] and [[Atlas#Details|Read]] and [[New#part|Label]]. ![[Old]] `[[Old]]`");
  });
});

it("does not repair a link with a title duplicated outside the loaded page", () => {
  expect(uniqueLinkTitles([{ documentId: "other", title: "Runbook" }], "current", ["runbook"])).toEqual([]);
});

it("repairs a bound page in a table and keeps its escaped separator", () => {
  const target = "kh:doc:0f8fad5b-d9cb-469f-a165-70867728950e";
  const markdown = `| Page |\n| --- |\n| [[${target}\\|Runbook]] |`;
  const key = "WIKI:" + target;
  const { broken } = scanLinkEdits(markdown, [], new Set([key]));
  const edits = repairPreview(broken, new Map([[key, "Guide"]]));
  expect(applyLinkEdits(markdown, edits)).toBe(markdown.replace(target, "Guide"));
});

describe("links written with a backslash escape", () => {
  const key = "WIKI:old_plan";
  const found = (markdown: string) => [...scanLinkEdits(markdown, [], new Set([key, "WIKI:old plan"])).broken.values()].flat();

  it("finds one whose alias or title holds an escape, by the title the reader sees", () => {
    expect(found("[[Old plan|a\\*b]]")).toMatchObject([{ target: "Old plan", suffix: "|a\\*b" }]);
    expect(found("[[Old\\_plan]]")).toMatchObject([{ target: "Old_plan", suffix: "" }]);
    expect(found("[[Old plan\\|x]]")).toMatchObject([{ target: "Old plan", suffix: "\\|x", inTable: false }]);
    expect(found("| a |\n| --- |\n| [[Old plan\\|x]] |")).toMatchObject([{ target: "Old plan", suffix: "\\|x", inTable: true }]);
  });

  it("leaves brackets that are escaped themselves", () => {
    for (const markdown of ["\\[\\[Old plan\\]\\]", "\\[\\[Old plan]]", "[[Old plan\\]\\]", "[[Old plan\\]]", "[[Old plan]\\]"]) expect(found(markdown), markdown).toEqual([]);
  });

  it("repairs one, and keeps its words", () => {
    const markdown = "See [[Old plan|a\\*b]].";
    const { broken } = scanLinkEdits(markdown, [], new Set(["WIKI:old plan"]));
    expect(applyLinkEdits(markdown, repairPreview(broken, new Map([["WIKI:old plan", "Atlas"]])))).toBe("See [[Atlas|a\\*b]].");
  });
});
