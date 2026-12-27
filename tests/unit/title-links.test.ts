import { describe, expect, it } from "vitest";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { buildLinkResolver, type CatalogDocument } from "@/modules/knowledge/domain/link-resolution";
import { opensByTitle, retitleLinks, titleLinksOf } from "@/modules/knowledge/domain/title-links";
import type { IndexedDocumentLinks } from "@/modules/knowledge/ports/document-link-repository";

// docs/superpowers/specs/2026-12-27-rename-updates-links-design.md, part 2.
const ID = "0199aaaa-1111-7222-8333-444455556666";
const BOUND = `kh:doc:${ID}`;

const doc = (documentId: string, title: string, extra: Partial<CatalogDocument> = {}): CatalogDocument =>
  ({ documentId, sourceId: "hub", title, sourcePath: null, createdAt: new Date(1000), ...extra });
const indexed = (documentId: string, markdown: string): IndexedDocumentLinks => ({ documentId, links: extractDocumentLinks(markdown) });
/** Which links of one page, written in `markdown`, a rename of `renamed` from `from` broke. */
const chosen = (catalog: CatalogDocument[], markdown: string, from = "Old plan", from_ = "linker") =>
  titleLinksOf(catalog, [indexed(from_, markdown)], ID, from).get(from_);

describe("the links a rename breaks", () => {
  const catalog = [doc(ID, "New plan"), doc("linker", "Linker")];

  it("takes every spelling that opened the page, and counts links, not spellings", () => {
    expect(chosen(catalog, "[[Old plan]] [[old  plan]] [[Old plan.md]] [[Old plan#Step 1]] [[Old plan|here]] [[Other]]"))
      .toEqual({ targets: new Set(["Old plan", "old  plan", "Old plan.md"]), count: 5 });
  });

  it("leaves links by id, by path, in code, embedded and escaped", () => {
    expect(chosen(catalog, `[[${BOUND}|Old plan]] [x](Old%20plan.md) \`[[Old plan]]\` ![[Old plan]] \\[\\[Old plan\\]\\]`)).toBeUndefined();
  });

  it("leaves links that work under the new title too", () => {
    expect(titleLinksOf([doc(ID, "OLD  plan"), doc("linker", "Linker")], [indexed("linker", "[[Old plan]]")], ID, "Old plan").size).toBe(0);
  });

  it("includes the page's own link to itself", () => {
    expect(chosen(catalog, "[[Old plan#Step 1]]", "Old plan", ID)?.count).toBe(1);
  });

  it("leaves a link that opened another page of the same title", () => {
    // Within one Source the earlier page has the link.
    const older = doc("older", "Old plan", { createdAt: new Date(1) });
    expect(chosen([...catalog, older], "[[Old plan]]")).toBeUndefined();
    // The later page never had it, so the renamed one's links are its own again, although they open the other page now.
    const newer = doc("newer", "Old plan", { createdAt: new Date(5000) });
    expect(chosen([...catalog, newer], "[[Old plan]]")?.count).toBe(1);
    // In another Source the page there has it.
    const elsewhere = [doc(ID, "New plan"), doc("linker", "Linker", { sourceId: "agents" }), doc("near", "Old plan", { sourceId: "agents", createdAt: new Date(5000) })];
    expect(chosen(elsewhere, "[[Old plan]]")).toBeUndefined();
  });

  it("judges each link by its spelling when two pages differ only in capitals", () => {
    const pages = [doc(ID, "Handbook"), doc("lower", "runbook", { createdAt: new Date(5000) }), doc("linker", "Linker")];
    expect(chosen(pages, "[[Runbook]] and [[runbook]]", "Runbook")).toEqual({ targets: new Set(["Runbook"]), count: 1 });
    expect(retitleLinks("[[Runbook]] and [[runbook]]", new Set(["Runbook"]), { documentId: ID, title: "Handbook", byTitle: true }).markdown)
      .toBe("[[Handbook]] and [[runbook]]");
  });

  it("ignores pages and links outside the catalog", () => {
    expect(titleLinksOf([doc(ID, "New plan")], [indexed("gone", "[[Old plan]]")], ID, "Old plan").size).toBe(0);
    expect(titleLinksOf([doc("linker", "Linker")], [indexed("linker", "[[Old plan]]")], ID, "Old plan").size).toBe(0);
  });
});

describe("whether the title alone opens the page", () => {
  it.each([["New plan", true], ["a/b", false], ["A | B", false], ["x#y", false], ["[x]", false], ["*new*", false], ["plan.md", false]])("%s: %s", (title, sure) => {
    expect(opensByTitle([doc(ID, title), doc("other", "Other")], ID)).toBe(sure);
  });
  it("does not when another page has the title", () => {
    expect(opensByTitle([doc(ID, "New plan"), doc("other", "new  Plan")], ID)).toBe(false);
  });
});

/** The ways of writing a link the design was checked against: what is written, and what a bare new title makes of it. */
const SHAPES: Record<string, [string, string]> = {
  plain: ["See [[Old plan]].", "See [[New plan]]."],
  spellings: ["[[Old plan]] and [[old  plan]]", "[[New plan]] and [[New plan]]"],
  alias: ["[[Old plan|here]]", "[[New plan|here]]"],
  heading: ["[[Old plan#Step 1]]", "[[New plan#Step 1]]"],
  "heading and alias": ["[[Old plan#Step 1|x]]", "[[New plan#Step 1|x]]"],
  extension: ["[[Old plan.md]]", "[[New plan]]"],
  spaces: ["[[ Old plan ]]", "[[New plan]]"],
  table: ["| a | b |\n|---|---|\n| [[Old plan\\|x]] | [[Old plan]] |", "| a | b |\n|---|---|\n| [[New plan\\|x]] | [[New plan]] |"],
  list: ["- [ ] [[Old plan]]\n  - **[[Old plan]]**", "- [ ] [[New plan]]\n  - **[[New plan]]**"],
  h1: ["# About [[Old plan]]\n\ntext", "# About [[New plan]]\n\ntext"],
  callout: ["> [!NOTE]\n> [[Old plan]]", "> [!NOTE]\n> [[New plan]]"],
  code: ["`[[Old plan]]` [[Old plan]]\n\n```\n[[Old plan]]\n```", "`[[Old plan]]` [[New plan]]\n\n```\n[[Old plan]]\n```"],
  embed: ["![[Old plan]] [[Old plan]]", "![[Old plan]] [[New plan]]"],
  escaped: ["\\[\\[Old plan\\]\\] [[Old plan]]", "\\[\\[Old plan\\]\\] [[New plan]]"],
  entity: ["a &amp; b [[Old plan]]", "a &amp; b [[New plan]]"],
  crlf: ["a\r\n[[Old plan]]\r\nb", "a\r\n[[New plan]]\r\nb"],
  block: ["[[Old plan#^abc]]", "[[New plan#^abc]]"],
  footnote: ["x[^1]\n\n[^1]: [[Old plan]]", "x[^1]\n\n[^1]: [[New plan]]"],
  "in a link's text": ["[see [[Old plan]]](https://x.y)", "[see [[Old plan]]](https://x.y)"],
  toggle: ["<details><summary>[[Old plan]]</summary>\n\n[[Old plan]]\n\n</details>", "<details><summary>[[Old plan]]</summary>\n\n[[New plan]]\n\n</details>"],
  backslash: ["a \\* b [[Old plan]]", "a \\* b [[New plan]]"],
  "escape in the alias": ["[[Old plan|a\\*b]]", "[[New plan|a\\*b]]"],
  emphasis: ["*see [[Old plan]]* and ~~[[Old plan]]~~", "*see [[New plan]]* and ~~[[New plan]]~~"],
};
const targets = new Set(["Old plan", "old  plan", "Old plan.md"]);

describe("rewriting a page's links", () => {
  it.each(Object.entries(SHAPES))("%s", (_name, [before, after]) => {
    const result = retitleLinks(before, targets, { documentId: ID, title: "New plan", byTitle: true });
    expect(result).toEqual({ markdown: after, changed: extractDocumentLinks(before).length, left: 0 });
  });

  it.each(Object.entries(SHAPES))("%s, by id", (_name, [before]) => {
    const result = retitleLinks(before, targets, { documentId: ID, title: "New plan", byTitle: false });
    expect(result.left).toBe(0);
    const links = extractDocumentLinks(result.markdown);
    expect(links.map(link => link.target)).toEqual(links.map(() => BOUND));
    expect(links).toHaveLength(extractDocumentLinks(before).length);
  });

  it("writes by id with the words a reader would see", () => {
    const write = (markdown: string, title = "New plan") => retitleLinks(markdown, targets, { documentId: ID, title, byTitle: false }).markdown;
    expect(write("[[Old plan]]")).toBe(`[[${BOUND}|New plan]]`);
    expect(write("[[Old plan|here]]")).toBe(`[[${BOUND}|here]]`);
    expect(write("[[Old plan#Step 1]]")).toBe(`[[${BOUND}#Step 1|New plan › Step 1]]`);
    expect(write("| a |\n|---|\n| [[Old plan]] |")).toBe(`| a |\n|---|\n| [[${BOUND}\\|New plan]] |`);
    expect(write("| a |\n|---|\n| [[Old plan]] |", "A | B")).toBe(`| a |\n|---|\n| [[${BOUND}\\|A \\| B]] |`);
    // A title that cannot be the words of a link leaves the words that were there.
    expect(write("[[Old plan]]", "[draft] plan")).toBe(`[[${BOUND}|Old plan]]`);
    expect(retitleLinks("[[Old\\_plan]]", new Set(["Old_plan"]), { documentId: ID, title: "[draft]", byTitle: false }).markdown).toBe(`[[${BOUND}|Old_plan]]`);
  });

  it.each(["A | B", "*new*", "a/b", "x#y", "[x]", "`c`", "plan.md", "<b>", "~~s~~", "a\\b", "New plan"])("never loses a link to a title written %s", (title) => {
    const catalog = [doc(ID, title), doc("linker", "Linker")];
    for (const before of ["[[Old plan]]", "[[Old plan#Step 1]]", "| a |\n|---|\n| [[Old plan]] |"]) {
      const { markdown, left } = retitleLinks(before, targets, { documentId: ID, title, byTitle: opensByTitle(catalog, ID) });
      expect(left).toBe(0);
      const links = extractDocumentLinks(markdown);
      expect(links).toHaveLength(1);
      expect(buildLinkResolver(catalog).resolve(links[0], { documentId: "linker", sourceId: "hub", sourcePath: null })).toMatchObject({ status: "RESOLVED", documentId: ID });
      expect(links[0].display ?? links[0].target).not.toContain("kh:doc");
    }
  });

  it("says what it could not rewrite, and leaves a page without a matching link as it is", () => {
    expect(retitleLinks("nothing here", targets, { documentId: ID, title: "New plan", byTitle: true })).toEqual({ markdown: "nothing here", changed: 0, left: 0 });
  });
});

describe("a rename and its update, over many small workspaces", () => {
  // A small seeded generator: the same workspaces on every run.
  let seed = 7;
  const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const names = ["Old plan", "old plan", "New plan", "Runbook", "runbook", "A | B", "Notes"];

  it("makes every link open what it opened before", () => {
    let updated = 0;
    for (let round = 0; round < 400; round += 1) {
      const pages = Array.from({ length: 5 }, (_, index) => doc(index === 0 ? ID : `0199aaaa-1111-7222-8333-44445555000${index}`, names[next(names.length)], { sourceId: next(3) ? "hub" : "agents", createdAt: new Date(next(4)) }));
      const written = new Map(pages.map(page => [page.documentId, Array.from({ length: 4 }, () => `[[${names[next(5)]}${["", "|x", "#h"][next(3)]}]]`).join(" and ")]));
      const from = pages[0].title;
      const after = pages.map(page => page.documentId === ID ? { ...page, title: names[next(names.length)] } : page);
      const open = (catalog: CatalogDocument[], page: CatalogDocument, markdown: string) => {
        const resolver = buildLinkResolver(catalog);
        return extractDocumentLinks(markdown).map(link => { const to = resolver.resolve(link, page); return to.status === "RESOLVED" ? to.documentId : null; });
      };
      const links = titleLinksOf(after, pages.map(page => indexed(page.documentId, written.get(page.documentId)!)), ID, from);
      const byTitle = opensByTitle(after, ID);
      for (const page of after) {
        const before = written.get(page.documentId)!;
        const mine = links.get(page.documentId);
        const result = mine ? retitleLinks(before, mine.targets, { documentId: ID, title: after[0].title, byTitle }) : { markdown: before, changed: 0, left: 0 };
        expect(result.left).toBe(0);
        updated += result.changed;
        const was = open(pages, page, before), now = open(after, page, result.markdown), untouched = open(after, page, before);
        // Links to the renamed page still open it; the rest open what they would have without the update.
        was.forEach((target, index) => expect(now[index]).toBe(target === ID ? ID : untouched[index]));
      }
    }
    expect(updated).toBeGreaterThan(200);
  });
});
