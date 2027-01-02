import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { exportMarkdown, exportName, documentMarkdownFile } from "@/lib/markdown-export";
import { exportZip } from "@/server/export-zip";
import { parseGenericMarkdownText } from "@/modules/sources/adapters/generic-markdown-folder-adapter";
import { isRevisionContentUnchanged } from "@/modules/knowledge/domain/revision";
import { unzip } from "../fixtures/unzip";

const collect = async (body: ReadableStream<Uint8Array>) => Buffer.from(await new Response(body).arrayBuffer());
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
  });
  it("writes ZIP records with UTF-8 names, byte lengths, CRC and central directory offsets", async () => {
    const path = "資料/筆記.md"; const content = "# 你好\n";
    const zip = await collect(exportZip([{ path, content }]));
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.readUInt16LE(6)).toBe(0x800);
    const length = Buffer.byteLength(content); const nameLength = Buffer.byteLength(path);
    expect(zip.readUInt32LE(18)).toBe(length);
    expect(zip.subarray(30, 30 + nameLength).toString()).toBe(path);
    expect(zip.subarray(30 + nameLength, 30 + nameLength + length).toString()).toBe(content);
    const end = zip.length - 22; const central = zip.readUInt32LE(end + 16);
    expect(zip.readUInt32LE(central)).toBe(0x02014b50);
    expect(zip.readUInt32LE(central + 16)).toBe(zip.readUInt32LE(14));
    expect(zip.readUInt32LE(central + 42)).toBe(0);
  });
  it("writes the CRC-32 that an unzipper computes", async () => {
    // The check value every CRC-32 is known by.
    expect((await collect(exportZip([{ path: "check.txt", content: "123456789" }]))).readUInt32LE(14)).toBe(0xcbf43926);
  });
  it("does not cut a character of a long title in two", () => {
    const name = exportName(`${"長".repeat(59)}🎉 more`, "id1");
    expect(name).toBe(`${"長".repeat(59)}-id1`);
    expect(Buffer.from(name).toString()).toBe(name);
  });
});

describe("a ZIP that is written while it is sent", () => {
  const picture = (path: string, bytes: Uint8Array, log: string[] = []) => ({ path, size: bytes.length, read: async () => { log.push(path); return bytes; } });

  it("holds files of both kinds", async () => {
    const files = [{ path: "資料/筆記.md", content: "# 你好\n" }, picture("images/a.webp", Buffer.from([0, 255, 1])), { path: "empty.txt", content: "" }];
    expect([...unzip(await collect(exportZip(files)))].map(([path, bytes]) => [path, bytes.toString("latin1")])).toEqual([["資料/筆記.md", Buffer.from("# 你好\n").toString("latin1")], ["images/a.webp", "\0\u00ff\x01"], ["empty.txt", ""]]);
  });

  it("reads one picture at a time, when it is its turn, and none once nobody takes it", async () => {
    const log: string[] = [];
    const reader = exportZip(["a", "b", "c"].map(path => picture(path, Buffer.alloc(8), log))).getReader();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(log).toEqual([]);
    await reader.read();
    await reader.read();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(log).toEqual(["a"]);
    await reader.read();
    expect(log).toEqual(["a", "b"]);
    await reader.cancel();
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(log).toEqual(["a", "b"]);
  });

  it("breaks off without a directory when a picture cannot be read", async () => {
    const broken = { path: "b", size: 8, read: async () => { throw new Error("Lost connection"); } };
    const reader = exportZip([picture("a", Buffer.alloc(8)), broken, picture("c", Buffer.alloc(8))]).getReader();
    const parts: Uint8Array[] = [];
    await expect((async () => { for (;;) { const { done, value } = await reader.read(); if (done) return; parts.push(value); } })()).rejects.toThrow("Lost connection");
    const sent = Buffer.concat(parts);
    expect(sent.length).toBeGreaterThan(0);
    expect(() => unzip(sent)).toThrow("No end");
  });

  it("refuses what the format cannot hold before anything is sent", () => {
    const read = async (): Promise<Uint8Array> => { throw new Error("Read"); };
    const many = (count: number) => Array.from({ length: count }, (_, index) => ({ path: String(index), content: "" }));
    expect(() => exportZip(many(65_534))).not.toThrow();
    expect(() => exportZip(many(65_535))).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR", message: expect.stringContaining("65,534 files") }));
    // 30 + 46 bytes and the name twice for each file, 22 for the end.
    const most = 0xffff_fffe - 22 - 76 - 2;
    expect(() => exportZip([{ path: "a", size: most, read }])).not.toThrow();
    expect(() => exportZip([{ path: "a", size: most + 1, read }])).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    expect(() => exportZip([{ path: "a".repeat(65_536), content: "" }])).toThrow("Unsafe");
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
