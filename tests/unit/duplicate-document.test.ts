import { describe, expect, it } from "vitest";
import { duplicateMarkdown, duplicateTitle } from "@/lib/duplicate-document";
import { contentOwnsTitle, resolveAuthoredTitle } from "@/lib/authored-title";
import { extractRevisionReferences } from "@/modules/knowledge/domain/document-links";
import { parseMarkdown } from "@/shared/markdown/parse";
import { visit } from "unist-util-visit";

describe("duplicating a document", () => {
  it("names the copy so it can be told apart in the tree", () => {
    expect(duplicateTitle("Onboarding")).toBe("Onboarding copy");
    expect(duplicateTitle("  Onboarding  ")).toBe("Onboarding copy");
  });

  it("leaves a page nobody named without a name", () => {
    expect(duplicateTitle("Untitled")).toBe("Untitled");
    expect(duplicateTitle("")).toBe("Untitled");
  });

  it("gives up title characters rather than the suffix at the 512-character limit", () => {
    const title = duplicateTitle("x".repeat(512));
    expect(title).toHaveLength(512);
    expect(title.endsWith(" copy")).toBe(true);
  });

  it("renames an opening H1, because that is the title the reader sees", () => {
    expect(duplicateMarkdown({ title: "Onboarding", markdown: "# Onboarding\n\nBody." }, "Onboarding copy")).toBe("# Onboarding copy\n\nBody.");
  });

  it.each([
    ["[[Guide]]", "Guide", null],
    ["[[Guide#Setup|How to]]", "Guide", "How to"],
    ["[[kh:doc:0f8fad5b-d9cb-469f-a165-70867728950e|Runbook]]", "kh:doc:0f8fad5b-d9cb-469f-a165-70867728950e", "Runbook"],
  ])("preserves the opening heading's real %s and adjacent picture without activating examples", (wiki, target, display) => {
    const id = "0199f000-0000-7000-8000-000000000011";
    const example = "![Private](/api/assets/0199f000-0000-7000-8000-000000000012)";
    const body = "\n\nThe **body** stays here.";
    const markdown = `# See ${wiki}![Chart](/api/assets/${id}) \\[\\[Escaped]] \`${example}\` \\!${example.slice(1)} ###${body}`;
    const original = resolveAuthoredTitle({ markdown, typedTitle: "", metadataTitle: null });
    const title = duplicateTitle(original.title);
    const copied = duplicateMarkdown({ title: original.title, markdown }, title);
    expect(contentOwnsTitle({ title, markdown: copied })).toBe(true);
    expect(copied.endsWith(body)).toBe(true);
    expect(extractRevisionReferences(copied)).toMatchObject({ imageIds: [id], links: [{ kind: "WIKI", target, display }] });
  });

  it.each([
    "[[Guide]] " + "x".repeat(502),
    "[[Guide]] **" + "x".repeat(502) + "**",
    "x".repeat(502) + " [[Guide]]",
  ])("keeps a real link when the 512-character title cap clips the heading", heading => {
    const markdown = "# " + heading + "\n\nBody";
    const original = resolveAuthoredTitle({ markdown, typedTitle: "", metadataTitle: null });
    const title = duplicateTitle(original.title);
    const copied = duplicateMarkdown({ title: original.title, markdown }, title);
    expect(title).toHaveLength(512);
    expect(contentOwnsTitle({ title, markdown: copied })).toBe(true);
    expect(extractRevisionReferences(copied).links).toMatchObject([{ kind: "WIKI", target: "Guide" }]);
    expect(copied.endsWith("\n\nBody")).toBe(true);
  });

  it("leaves a bound link intact when its alias is the unnamed page title", () => {
    const markdown = "# [[kh:doc:0f8fad5b-d9cb-469f-a165-70867728950e|Untitled]]\n\nBody";
    expect(duplicateMarkdown({ title: "Untitled", markdown }, duplicateTitle("Untitled"))).toBe(markdown);
  });

  it("retains only genuine references when shortening a title with literal examples", () => {
    const id = "0199f000-0000-7000-8000-000000000011";
    const prefix = `[[Guide#Setup|Read]]![Chart](/api/assets/${id}) \\[\\[Escaped]] \`[[Example]]\``;
    const { title: label } = resolveAuthoredTitle({ markdown: `# ${prefix}`, typedTitle: "", metadataTitle: null });
    const markdown = `# ${prefix} ${"x".repeat(511 - label.length)}\n\nBody`;
    const original = resolveAuthoredTitle({ markdown, typedTitle: "", metadataTitle: null });
    const title = duplicateTitle(original.title);
    const copied = duplicateMarkdown({ title: original.title, markdown }, title);
    expect(title).toHaveLength(512);
    expect(contentOwnsTitle({ title, markdown: copied })).toBe(true);
    expect(extractRevisionReferences(copied)).toMatchObject({
      imageIds: [id], links: [{ kind: "WIKI", target: "Guide", display: "Read", fragment: "Setup" }],
    });
  });

  it("keeps the opening heading's images, including linked and reference images, with the renamed copy", () => {
    const chart = '[![Chart](/api/assets/0199f000-0000-7000-8000-000000000011 "View")](chart.md)';
    const input = `# Report ${chart} ![Icon][logo] \`![example](/unused)\`\n\nBody.\n\n[logo]: /logo.png`;
    expect(duplicateMarkdown({ title: resolveAuthoredTitle({ markdown: input, typedTitle: "", metadataTitle: null }).title, markdown: input }, "Report copy")).toBe(`# Report copy\n\n${chart} ![Icon][logo]\n\nBody.\n\n[logo]: /logo.png`);
  });

  it("does not convert an image example in an H1 into a live image when duplicating", () => {
    const markdown = "# Example `![Chart](/api/assets/0199f000-0000-7000-8000-000000000011)`";
    const original = resolveAuthoredTitle({ markdown, typedTitle: "", metadataTitle: null });
    const copied = duplicateMarkdown({ title: original.title, markdown }, duplicateTitle(original.title));
    expect(extractRevisionReferences(copied).imageIds).toEqual([]);
    expect(resolveAuthoredTitle({ markdown: copied, typedTitle: "", metadataTitle: null }).title)
      .toBe("Example ![Chart](/api/assets/0199f000-0000-7000-8000-000000000011) copy");
  });

  it("does not render a reference image twice when the title was inferred from the first line", () => {
    const markdown = "# Report ![Chart][img]\n\n[img]: /api/assets/0199f000-0000-7000-8000-000000000011";
    const original = resolveAuthoredTitle({ markdown, typedTitle: "", metadataTitle: null });
    const copied = duplicateMarkdown({ title: original.title, markdown }, duplicateTitle(original.title));
    const images: string[] = [];
    visit(parseMarkdown(copied), node => {
      if (node.type === "image" || node.type === "imageReference") images.push(node.alt ?? "");
    });
    expect(images).toEqual(["Chart"]);
  });

  it("leaves content alone when the title is not the opening H1", () => {
    expect(duplicateMarkdown({ title: "Body only", markdown: "Body only." }, "Body only copy")).toBe("Body only.");
    expect(duplicateMarkdown({ title: "Section", markdown: "## Section\n\nBody." }, "Section copy")).toBe("## Section\n\nBody.");
    expect(duplicateMarkdown({ title: "Q1 hiring plan", markdown: "# Background" }, "Q1 hiring plan copy")).toBe("# Background");
  });
});
