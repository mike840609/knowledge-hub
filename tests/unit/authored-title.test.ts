import { describe, expect, it } from "vitest";
import { contentOwnsTitle, moveTitle, resolveAuthoredTitle, titleFieldValue } from "@/lib/authored-title";

function resolve(markdown: string, typedTitle = "", metadataTitle: unknown = undefined) {
  return resolveAuthoredTitle({ metadataTitle, markdown, typedTitle });
}

describe("resolveAuthoredTitle", () => {
  it("takes a frontmatter title carried in metadata over everything else", () => {
    expect(resolve("# Heading\n\nbody", "Typed", " From Frontmatter ")).toEqual({ title: "From Frontmatter", source: "METADATA" });
  });

  it("falls through a blank or non-string metadata title", () => {
    expect(resolve("# Heading", "", "   ")).toEqual({ title: "Heading", source: "H1" });
    expect(resolve("# Heading", "", 42)).toEqual({ title: "Heading", source: "H1" });
  });

  it("takes the H1 the document opens with when nobody typed a title", () => {
    expect(resolve("# Onboarding checklist\n\n- Day 1", " ")).toEqual({ title: "Onboarding checklist", source: "H1" });
  });

  it("keeps a typed title over the H1 the document opens with", () => {
    expect(resolve("# Background\n\ntext", "Q1 hiring plan")).toEqual({ title: "Q1 hiring plan", source: "TYPED" });
  });

  it("reads an H1 with inline formatting as plain text, as import does", () => {
    expect(resolve("# **季度** `OKR` 目標")).toEqual({ title: "季度 OKR 目標", source: "H1" });
  });

  it("allows a BOM and blank lines before the opening H1", () => {
    expect(resolve("\uFEFF \t\r\n\r\n# **First** #\r\n# Second")).toEqual({ title: "First", source: "H1" });
    expect(resolve("﻿\n\n# After blanks")).toEqual({ title: "After blanks", source: "H1" });
  });

  it("uses the typed title, trimmed, when the H1 is not the first thing", () => {
    expect(resolve("Intro\n\n# Later heading", " Typed ")).toEqual({ title: "Typed", source: "TYPED" });
  });

  it("does not count an H2 or a setext heading as the opening H1", () => {
    expect(resolve("## Section", "Typed").source).toBe("TYPED");
    expect(resolve("Setext\n===", "Typed").source).toBe("TYPED");
  });

  it("uses the typed title when the opening H1 yields no text", () => {
    expect(resolve("# ![](diagram.png)", "Typed")).toEqual({ title: "Typed", source: "TYPED" });
  });

  it("returns an empty title when nothing supplies one", () => {
    expect(resolve("", "   ")).toEqual({ title: "", source: "TYPED" });
  });

  // F2: openingHeadingText must resolve the heading from the first line alone
  // (not a whole-document parse), so these stay correct however large the
  // body that follows is.
  it("resolves the opening H1 without needing to parse a large body", () => {
    const hugeBody = "line of body text\n".repeat(10_000); // ~180 KB
    expect(resolve(`# Big Document\n\n${hugeBody}`)).toEqual({ title: "Big Document", source: "H1" });
  });

  it("reads inline formatting in the H1 as plain text even in a large document", () => {
    const hugeBody = "line of body text\n".repeat(10_000);
    expect(resolve(`# **季度** \`OKR\` 目標\n\n${hugeBody}`)).toEqual({ title: "季度 OKR 目標", source: "H1" });
  });
});

describe("titleFieldValue", () => {
  it("reads a page stored without a name as an empty field", () => {
    expect(titleFieldValue({ title: "Untitled", markdown: "text", metadataTitle: undefined })).toBe("");
  });

  it("reads a title that is the opening H1 as nobody's, so the H1 goes on naming the page", () => {
    expect(titleFieldValue({ title: "Background", markdown: "# Background\n\ntext", metadataTitle: undefined })).toBe("");
  });

  it("keeps a title that somebody typed, over an H1 or without one", () => {
    expect(titleFieldValue({ title: "Plan", markdown: "# Background", metadataTitle: undefined })).toBe("Plan");
    expect(titleFieldValue({ title: "Plan", markdown: "", metadataTitle: undefined })).toBe("Plan");
  });

  it("shows a frontmatter title even when the H1 says the same", () => {
    expect(titleFieldValue({ title: "Plan", markdown: "# Plan", metadataTitle: "Plan" })).toBe("Plan");
  });

  it("keeps a draft's own title on a page its frontmatter names", () => {
    expect(titleFieldValue({ title: "Draft title", markdown: "text", metadataTitle: "Newer title" })).toBe("Draft title");
  });

  it("is one line", () => {
    expect(titleFieldValue({ title: " Two\nlines ", markdown: "", metadataTitle: undefined })).toBe("Two lines");
  });
});

describe("moveTitle", () => {
  it("leaves the text of a removed H1 in the field, and lets the next H1 take over from it", () => {
    const removed = moveTitle({ title: "", markdown: "# Heading" }, "", null);
    expect(removed).toEqual({ title: "Heading", carried: "Heading" });
    expect(moveTitle({ title: "Heading", markdown: "" }, "# New", removed.carried)).toEqual({ title: "", carried: null });
  });

  it("leaves a typed title alone when an H1 comes or goes", () => {
    expect(moveTitle({ title: "mine", markdown: "" }, "# Heading", null)).toEqual({ title: "mine", carried: null });
    expect(moveTitle({ title: "mine", markdown: "# Heading" }, "", null)).toEqual({ title: "mine", carried: null });
  });
});

describe("contentOwnsTitle", () => {
  const owns = (title: string, markdown: string, metadataTitle?: unknown) => contentOwnsTitle({ title, markdown, metadataTitle });
  it("is true when the opening H1 is the title, however it is formatted", () => {
    expect(owns("季度 OKR 目標", "# **季度** `OKR` 目標\n\ntext")).toBe(true);
    expect(owns("Two spaces", "# Two  spaces")).toBe(true);
  });
  it("is false for a title of its own above another H1, and without an H1", () => {
    expect(owns("Q1 hiring plan", "# Background")).toBe(false);
    expect(owns("Plan", "text")).toBe(false);
  });
  it("is true for a page named by its frontmatter that opens with any H1, as before", () => {
    expect(owns("guide-01", "# Guide", "guide-01")).toBe(true);
  });
});

it("names a heading by the selected page, keeping literal examples intact", () => {
  const link = "[[kh:doc:0f8fad5b-d9cb-469f-a165-70867728950e|Runbook]]";
  expect(resolve("# See " + link).title).toBe("See Runbook");
  expect(resolve("# Example `" + link + "`").title).toBe("Example " + link);
});
