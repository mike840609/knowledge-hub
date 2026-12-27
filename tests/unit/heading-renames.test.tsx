import { describe, expect, it, vi } from "vitest";
import { readHeadingAliases, updateHeadingAliases } from "@/shared/markdown/heading-aliases";
import { scrollToDocumentHash } from "@/components/knowledge/use-scroll-to-hash";
import { findHeading } from "@/components/knowledge/use-active-heading";

vi.mock("@/components/knowledge/use-active-heading", () => ({ findHeading: vi.fn(), openAncestorDetails: vi.fn() }));

describe("heading aliases", () => {
  it("retains old links across successive renames and unchanged saves", () => {
    const first = updateHeadingAliases("## A\n## 中文", "## A\n## **New** name", []);
    expect(first).toEqual([["中文", "new-name"]]);
    const second = updateHeadingAliases("## A\n## **New** name", "## A\n## Final", first);
    expect(second).toEqual([["中文", "final"], ["new-name", "final"]]);
    expect(updateHeadingAliases("## Final", "## Final\nbody", second)).toEqual(second);
    expect(updateHeadingAliases("## Final", "## Final\n## 中文", second)).toEqual([["new-name", "final"]]);
    expect(updateHeadingAliases("## Final", "", second)).toEqual([]);
  });

  it("skips ambiguous gaps and preserves duplicate suffixes", () => {
    expect(updateHeadingAliases("# A\n# B", "# C", [])).toEqual([]);
    expect(updateHeadingAliases("# A\n# B", "# B\n# A", [])).toEqual([]);
    expect(updateHeadingAliases("# A\n# A", "# A\n# C", [])).toEqual([["a-1", "c"]]);
    expect(updateHeadingAliases("# A\n# B", "# X\n# A\n# C", [])).toEqual([["b", "c"]]);
    expect(updateHeadingAliases("# A\n# A", "# C\n# A", [])).toEqual([["a-1", "a"]]);
    expect(readHeadingAliases([["a", "b\""]])).toBeUndefined();
  });

  it("navigates to a decoded alias only when the original id is absent", () => {
    const target = { scrollIntoView: vi.fn() } as unknown as HTMLElement;
    const lookup = vi.mocked(findHeading).mockReturnValue(target).mockReturnValueOnce(null);
    vi.stubGlobal("window", { location: { hash: "#%E4%B8%AD" } });
    try {
      scrollToDocumentHash([["中", "new"]]);
      scrollToDocumentHash([["中", "new"]]);
      expect(lookup.mock.calls).toEqual([["中"], ["new"], ["中"]]);
      expect(target.scrollIntoView).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
