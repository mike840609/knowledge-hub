import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { exportMarkdown, exportName, documentMarkdownFile } from "@/lib/markdown-export";
import { exportZip, streamZip } from "@/server/export-zip";
import { parseGenericMarkdownText } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import { isRevisionContentUnchanged } from "@/modules/knowledge/domain/revision";
import { remapImageDestinations } from "@/modules/knowledge/domain/recovered-images";
import { parseMarkdown } from "@/shared/markdown/parse";
import { visit } from "unist-util-visit";
describe("portable Markdown export", () => {
  it("preserves metadata and emits the current title and unchanged body", () => {
    const text = exportMarkdown({ title: "中文: note", markdown: "# Body\n\n[[Link]]", metadata: { title: "old", tags: ["工作"], nested: { x: 1 } } });
    const [, yaml, body] = text.split("---\n");
    expect(parse(yaml)).toEqual({ title: "中文: note", tags: ["工作"], nested: { x: 1 } });
    expect(body).toBe("\n# Body\n\n[[Link]]");
  });
  it("prevents traversal and duplicate-title collisions", () => {
    expect(exportName("../../bad\\name", "id1")).not.toMatch(/[/\\]/);
    expect(exportName("same", "id1")).not.toBe(exportName("same", "id2"));
    expect(() => exportZip([{ path: "../escape.md", content: "bad" }])).toThrow("Unsafe");
    for (const path of ["C:/escape", "./hidden", "assets//x", "assets/..", "a\0b", "/root", "assets\\image"]) {
      expect(() => exportZip([{ path, content: "bad" }])).toThrow("Unsafe");
    }
    const file = { path: "assets/image.webp", content: "a" };
    expect(() => exportZip([file, file])).toThrow("Duplicate");
    for (const path of ["海".repeat(86), ("folder/").repeat(110) + "note.md"]) {
      expect(() => exportZip([{ path, content: "" }])).toThrow(/path is too long/);
    }
    const name = exportName("字".repeat(59) + "🌻", "id");
    expect(Buffer.from(name).toString()).toBe(name);
    expect(exportName("CON.notes", "id")).toBe("_CON.notes-id");
  });
  it("stores literal binary bytes, even when the view starts inside a larger buffer", () => {
    const bytes = Uint8Array.from([9, 0, 255, 195, 39, 0, 10, 9]).subarray(1, 7);
    const path = "assets/image.webp";
    const zip = Buffer.from(exportZip([{ path, content: bytes }]));
    expect(zip.readUInt32LE(18)).toBe(6);
    expect(zip.subarray(30 + path.length, 30 + path.length + 6)).toEqual(Buffer.from(bytes));
  });
  it("delivers a validated ZIP in bounded response chunks without losing its last bytes", async () => {
    const zip = exportZip([{ path: "image.webp", content: new Uint8Array(200_000).fill(177) }]);
    const reader = streamZip(zip).getReader();
    const received: Uint8Array[] = [];
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      expect(part.value.byteLength).toBeLessThanOrEqual(64 * 1024);
      received.push(part.value);
    }
    expect(Buffer.concat(received).equals(zip)).toBe(true);
  });
  it("counts metadata and the central directory in the file and byte limits", () => {
    const binary = new Uint8Array(4 * 1024 * 1024);
    const files = Array.from({ length: 15 }, (_, i) => ({ path: `${i}.webp`, content: binary }));
    const almost = binary.subarray(0, binary.length - 1000);
    expect(() => exportZip([...files, { path: "manifest.json", content: almost }])).toThrow(/64 MiB/);
    const many = Array.from({ length: 10_000 }, (_, i) => ({ path: `${i}.md`, content: "a" }));
    expect(() => exportZip([...many, { path: "manifest.json", content: "{}" }])).toThrow(/10,000/);
  });
  it("writes ZIP records with UTF-8 names, byte lengths, CRC and central directory offsets", () => {
    const path = "資料/筆記.md"; const content = "# 你好\n";
    const zip = Buffer.from(exportZip([{ path, content }]));
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt16LE(6)).toBe(0x800);
    const length = Buffer.byteLength(content); const nameLength = Buffer.byteLength(path);
    expect(zip.readUInt32LE(18)).toBe(length);
    expect(zip.subarray(30, 30 + nameLength).toString()).toBe(path);
    expect(zip.subarray(30 + nameLength, 30 + nameLength + length).toString()).toBe(content);
    const end = zip.length - 22; const central = zip.readUInt32LE(end + 16);
    expect(zip.readUInt32LE(central)).toBe(0x02014b50);
    expect(zip.readUInt16LE(central + 4)).toBe(0x0314); // Unix creator keeps UTF-8 names intact in Info-ZIP.
    expect(zip.readUInt16LE(central + 40)).toBe(0o100600);
    expect(zip.readUInt16LE(central + 8)).toBe(0x800);
    expect(zip.readUInt32LE(central + 16)).toBe(zip.readUInt32LE(14));
    expect(zip.readUInt32LE(central + 42)).toBe(0);
  });
  it("writes the CRC-32 that an unzipper computes", () => {
    // The check value every CRC-32 is known by.
    expect(Buffer.from(exportZip([{ path: "check.txt", content: "123456789" }])).readUInt32LE(14)).toBe(0xcbf43926);
  });
});

describe("portable image destinations", () => {
  const id = "0199f010-0000-7000-8000-000000000123";
  const url = "/api/assets/" + id;
  const path = "../../assets/" + id + ".webp";
  const rewrite = (text: string) => remapImageDestinations(text, asset => asset === id ? path : undefined);
  it("keeps prose, code, comments, title, image layout, links, non-local images and line endings intact", () => {
    const keep = [
      "\uFEFF# 圖片", url, "[ordinary](" + url + ")", "    example",
      "`![code](" + url + ")`", "", "    ![indent](" + url + ")", "",
      "~~~md", "![fence](" + url + ")", "~~~", "<!-- ![example](" + url + ") -->",
      "![](https://demo.invalid" + url + ")", "![local](../image.jpg)", "![opaque](" + url + "?v=1)",
      "![share](/s/demo/assets/" + id + ")", "![unknown](" + url.slice(0, -1) + "9)",
      "\\![escaped](" + url + ")", "", "[unused]: " + url, "",
    ].join("\r\n");
    const picture = (href: string) => `\r\n[![🌻](<${href}> 'My image')<!-- kh-image width=50% align=center -->](https://example.org)\r\n`;
    expect(rewrite(keep + picture(url))).toBe(keep + picture(path));
  });
  it("uses only the first matching definition, including shortcut and collapsed references", () => {
    const text = (href: string) => `![One][pic] ![Pic][] ![pic]\n\n[Pic]: ${href} "Caption"\n[pic]: ${url}\n`;
    expect(rewrite(text(url))).toBe(text(path));
  });
  it("leaves an ordinary link using the same reference pointed at the original URL", () => {
    const original = `[ordinary][pic] ![sun][pic]<!-- kh-image width=75% align=right -->\n\n[pic]: ${url} "Photo"\n`;
    const updated = rewrite(original);
    expect(updated).toContain("[ordinary][pic]");
    expect(updated).toContain(`[pic]: ${url} "Photo"`);
    expect(updated).toContain(`![sun](${path} "Photo")<!-- kh-image width=75% align=right -->`);
  });
  it("keeps GFM cells intact for literal, encoded and shared destinations", () => {
    const literal = (href: string) => `![Mark \\| gate](<${href}> 'One \\| two')`;
    const source = [
      "| Image | Note |", "| - | - |",
      `| ${literal(url)} | literal |`,
      `| ![Signal \\| value](&#47;api/assets/${id}) | encoded |`,
      "| ![Cloud \\| sun][pic] | shared |", "",
      "[ordinary][pic]", "", `[pic]: ${url} "Rain | shine\ntomorrow"`,
    ].join("\n");
    const updated = rewrite(source);
    expect(updated).toContain(literal(path));
    const tree = parseMarkdown(updated);
    const images: unknown[] = [];
    visit(tree, "tableRow", row => { expect(row.children).toHaveLength(2); });
    visit(tree, "image", node => { images.push({ alt: node.alt, title: node.title, url: node.url }); });
    expect(images).toEqual([
      { alt: "Mark | gate", title: "One | two", url: path },
      { alt: "Signal | value", title: null, url: path },
      { alt: "Cloud | sun", title: "Rain | shine\ntomorrow", url: path },
    ]);
  });
  it("bounds the text expansion of repeated images that share a long title with an ordinary link", () => {
    const source = `[open][pic] ${"![a][pic] ".repeat(10)}\n\n[pic]: ${url} "${"x".repeat(180)}"`;
    expect(source.length).toBeLessThan(500);
    expect(() => remapImageDestinations(source, () => path, 500)).toThrow(/size limit/);
  });
  it("rewrites escaped destinations without corrupting repeated URLs in alt text and titles", () => {
    const updated = rewrite(`![${url}](${url} "${url}") ![Encoded](&#47;api/assets/${id})`);
    const images: unknown[] = [];
    visit(parseMarkdown(updated), "image", node => { images.push({ alt: node.alt, title: node.title, url: node.url }); });
    expect(images).toEqual([{ alt: url, title: url, url: path }, { alt: "Encoded", title: null, url: path }]);
  });
});

describe("documentMarkdownFile", () => {
  const parseSpec = (text: string) => parseGenericMarkdownText({ sourcePath: "spec.md", text, sourceFileHash: "h" });

  it.each(["# Spec\nbody", "\n# Spec\nbody"])("round-trips a body byte for byte (%j)", (markdown) => {
    const input = { title: "Spec", markdown, metadata: { tags: ["a"], title: "Other" } };
    const file = documentMarkdownFile(input);
    const parsed = parseSpec(file);
    expect(parsed.markdown).toBe(markdown);
    expect(parsed.metadata).toEqual({ tags: ["a"], title: "Spec" });
    expect(isRevisionContentUnchanged(
      { id: "r", documentId: "d", revisionNo: 1, title: "Spec", markdown, metadata: { tags: ["a"], title: "Spec" }, contentHash: "x", createdBy: "u", createdAt: new Date() },
      { title: parsed.resolvedTitle, markdown: parsed.markdown, metadata: parsed.metadata },
    )).toBe(true);
  });

  it("writes exactly one newline after the closing fence", () => {
    expect(documentMarkdownFile({ title: "T", markdown: "# T", metadata: {} })).toBe("---\ntitle: T\n---\n# T");
  });
});
