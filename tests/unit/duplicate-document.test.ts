import { describe, expect, it } from "vitest";
import { duplicateMarkdown, duplicateTitle } from "@/lib/duplicate-document";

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

  it("leaves content alone when the title is not the opening H1", () => {
    expect(duplicateMarkdown({ title: "Body only", markdown: "Body only." }, "Body only copy")).toBe("Body only.");
    expect(duplicateMarkdown({ title: "Section", markdown: "## Section\n\nBody." }, "Section copy")).toBe("## Section\n\nBody.");
    expect(duplicateMarkdown({ title: "Q1 hiring plan", markdown: "# Background" }, "Q1 hiring plan copy")).toBe("# Background");
  });
});
