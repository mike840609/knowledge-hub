import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { toString } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { expect, it } from "vitest";

const pages = [
  "README", "CONTRIBUTING", "docs/README", "docs/getting-started", "docs/features",
  "docs/configuration", "docs/deployment", "docs/troubleshooting", "docs/architecture",
  "docs/task-export-setup", "docs/development/local-setup",
].flatMap((name) => [name + ".md", name + ".zh-TW.md"]);

const markdown = unified().use(remarkParse).use(remarkGfm);

function readPage(file: string) {
  const links: string[] = [];
  const anchors = new Set<string>();
  visit(markdown.parse(readFileSync(file, "utf8")), (node) => {
    if (node.type === "link" || node.type === "image" || node.type === "definition") {
      links.push(node.url);
    } else if (node.type === "heading") {
      // The guides use unique headings with Latin and Chinese text.
      anchors.add(toString(node).toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-"));
    } else if (node.type === "html") {
      for (const match of node.value.matchAll(/\b(?:src|srcset|href)="([^"]+)"/g)) links.push(match[1]);
      for (const match of node.value.matchAll(/<a name="([^"]+)"/g)) anchors.add(match[1]);
    }
  });
  return { links, anchors };
}

it.each([...pages, "ROADMAP.md"])("%s has working local links, images and section references", (file) => {
  const { links, anchors } = readPage(file);
  for (const url of links) {
    if (/^(?:[a-z]+:|\/\/)/i.test(url)) continue;
    const [path, fragment] = url.split("#");
    const target = path ? resolve(dirname(file), decodeURIComponent(path)) : file;
    expect(existsSync(target), url).toBe(true);
    if (fragment && target.endsWith(".md")) {
      expect(path ? readPage(target).anchors : anchors, url).toContain(decodeURIComponent(fragment));
    }
  }
});
