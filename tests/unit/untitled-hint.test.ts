import { describe, expect, it } from "vitest";
import { untitledHint } from "@/lib/untitled-hint";

describe("telling untitled documents apart", () => {
  it("is the first line that says something, as plain text", () => {
    expect(untitledHint("\n\n- [ ] Call **Mei** about [leave](x.md)\n\nSecond")).toBe("Call Mei about leave");
    expect(untitledHint("## Agenda\n\n- Budget")).toBe("Agenda");
    expect(untitledHint("---\n\n文章的第一行\n\n第二行")).toBe("文章的第一行");
  });
  it("is short, and says when it was cut", () => {
    const hint = untitledHint("word ".repeat(40));
    expect(hint.length).toBeLessThanOrEqual(61);
    expect(hint.endsWith("…")).toBe(true);
  });
  it("is empty when there is nothing to read", () => {
    expect(untitledHint("")).toBe("");
    expect(untitledHint(" \n\n---\n<!-- x -->\n")).toBe("");
  });
});
