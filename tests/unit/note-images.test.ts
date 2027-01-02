import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { readImageUpload } from "@/server/image-upload";
import { extractDocumentLinks, extractRevisionReferences } from "@/modules/knowledge/domain/document-links";
import { remapRecoveredImages, replaceImageAddresses } from "@/modules/knowledge/domain/recovered-images";

function upload(bytes: Uint8Array, type = "image/png", length?: number) {
  const headers = new Headers({ "content-type": type });
  if (length !== undefined) headers.set("content-length", String(length));
  return readImageUpload(new Request("https://hub.test/images", { method: "POST", headers, body: Uint8Array.from(bytes) }));
}

const image = (width = 64, height = 32) => sharp({ create: { width, height, channels: 4, background: "#11445580" } });

describe("static image upload", () => {
  it.each(["png", "jpeg", "webp"] as const)("decodes %s, removes private metadata and returns an actual WebP", async format => {
    const input = await image().withMetadata().toFormat(format).toBuffer();
    const result = await upload(input, "image/" + format);
    const decoded = await sharp(result.bytes).metadata();
    expect(decoded).toMatchObject({ format: "webp", width: 64, height: 32 });
    expect(decoded.exif).toBeUndefined();
    if (format !== "jpeg") expect(decoded.hasAlpha).toBe(true);
    expect([result.width, result.height]).toEqual([64, 32]);
  });

  it("honors orientation before scaling large photos, without enlarging smaller ones", async () => {
    const data = await image(4000, 1000).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const result = await upload(data, "image/jpeg");
    expect(await sharp(result.bytes).metadata()).toMatchObject({ width: 640, height: 2560 });
  });

  it("rejects mislabeled, corrupt, empty, animated and over-pixel-budget images", async () => {
    const animation = await sharp(Buffer.alloc(40 * 2 * 3).fill(255, 120), { raw: { width: 40, height: 2, channels: 3, pageHeight: 1 } })
      .webp({ loop: 0, delay: [100, 100] }).toBuffer();
    for (const [bytes, mime] of [
      [Buffer.from("<svg/>"), "image/png"], [Buffer.alloc(0), "image/png"],
      [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"],
      [await image().png().toBuffer(), "image/webp"], [animation, "image/webp"],
      [await image(5000, 5000).jpeg().toBuffer(), "image/jpeg"],
    ] as const) {
      await expect(upload(bytes, mime)).rejects.toMatchObject({ code: "INVALID_IMAGE" });
    }
    await expect(upload(Buffer.from("anything"), "image/svg+xml")).rejects.toMatchObject({ code: "INVALID_IMAGE" });
  });

  it("enforces 4 MiB both before reading and over the actual stream, irrespective of Content-Length", async () => {
    const limit = 4 * 1024 * 1024;
    const png = await image().png().toBuffer();
    await expect(upload(png, "image/png", limit + 1)).rejects.toMatchObject({ code: "IMAGE_TOO_LARGE" });
    await expect(upload(png, "image/png", limit)).resolves.toMatchObject({ width: 64 });
    for (const length of [undefined, 1]) {
      await expect(upload(Buffer.alloc(limit + 1), "image/png", length)).rejects.toMatchObject({ code: "IMAGE_TOO_LARGE" });
    }
  });
});

describe("saved image references", () => {
  const first = "0199f000-0000-7000-8000-000000000011";
  const second = "0199f000-0000-7000-8000-000000000012";
  const path = "/api/assets/" + first;
  const extractImageAssetIds = (markdown: string) => extractRevisionReferences(markdown).imageIds;
  it("keeps per-occurrence layout across revision indexing and recovery", () => {
    const markdown = '![Plan](' + path + ' "April")<!-- kh-image width=50% align=right -->\n\n[[Project]]';
    expect(extractRevisionReferences(markdown)).toMatchObject({ imageIds: [first], links: [{ target: "Project" }] });
    expect(remapRecoveredImages(markdown, new Map([[first, second]]))).toBe(markdown.replace(first, second));
  });

  it("rewrites a recovered image destination without changing literal URLs or code", () => {
    const source = `\uFEFF![${path}](&#47;api/assets/${first} "${path}")\n\n` +
      `[link](${path}) \`![](${path})\`\n\n[unused]: ${path}`;
    const updated = remapRecoveredImages(source, new Map([[first, second]]));
    expect(updated).toBe(source.replace(`&#47;api/assets/${first}`, "/api/assets/" + second));
    expect(extractImageAssetIds(updated)).toEqual([second]);
  });
  it("keeps a URL in the label even when the actual destination uses a character reference", () => {
    const source = `![${path}](&#47;api/assets/${first})`;
    expect(remapRecoveredImages(source, new Map([[first, second]]))).toBe(`![${path}](/api/assets/${second})`);
  });
  it("replaces the addresses of real images only, whatever the addresses are", () => {
    const seen: string[] = [];
    const replace = (url: string) => { seen.push(url); return url === path ? "../images/a.webp" : undefined; };
    const source = `![圖 \\[a\\]](${path} "Title")<!-- kh-image width=50% align=right -->\n\n![b][ref] and [the same][ref], ![c](https://example.com/c.png)\n\n` +
      `[![d](${path})](${path})\n\n\`![e](${path})\`\n\n~~~\n![f](${path})\n~~~\n\n[g](${path}) ${path}\n\n[ref]: ${path} 'Ref'\n[ref]: ${path}\n[unused]: ${path}\n`;
    expect(replaceImageAddresses(source, replace)).toBe(`![圖 \\[a\\]](../images/a.webp "Title")<!-- kh-image width=50% align=right -->\n\n![b][ref] and [the same][ref], ![c](https://example.com/c.png)\n\n` +
      `[![d](../images/a.webp)](${path})\n\n\`![e](${path})\`\n\n~~~\n![f](${path})\n~~~\n\n[g](${path}) ${path}\n\n[ref]: ../images/a.webp 'Ref'\n[ref]: ${path}\n[unused]: ${path}\n`);
    expect(seen).toEqual([path, "https://example.com/c.png", path, path]);
  });
  it("indexes an entity-escaped destination that Markdown renders as a managed image", () => {
    expect(extractImageAssetIds(`![Image](&#47;api/assets/${first})`)).toEqual([first]);
  });
  it("uses the same document links during a save and a later reindex for entity-containing destinations", () => {
    const markdown = `![Chart](${path}) [note](index&#46;md)`;
    expect(extractRevisionReferences(markdown).links).toEqual(extractDocumentLinks(markdown));
  });
  it("indexes both the destination and the picture when an image links to another note", () => {
    const markdown = `See [[Diagram]] and [![Cover](${path})](index.md#intro).`;
    const { links, imageIds } = extractRevisionReferences(markdown);
    expect(links).toEqual(extractDocumentLinks(markdown));
    expect(links.map(link => link.target)).toEqual(["Diagram", "index.md"]);
    expect(imageIds).toEqual([first]);
  });
  it("finds inline, linked and reference-style images, resolving only the first definition and deduplicating", () => {
    expect(extractImageAssetIds(`![a](${path} "Title")\n\n[![b](${path})](https://example.com)\n\n![ref][]\n\n[ref]: /api/assets/${second}\n[ref]: ${path}`)).toEqual([first, second]);
  });
  it("plain links, examples, unused definitions and unrelated paths are never a grant", () => {
    for (const markdown of [
      path, `[link](${path})`, "`![x](" + path + ")`", "~~~\n![x](" + path + ")\n~~~", `[unused]: ${path}`,
      `![x](https://example.org${path})`, `![x](${path}?s=token)`, `![x](${path}/x)`,
      `![x](/api/assets/not-an-id)`, `<!-- ![x](${path}) -->`,
    ]) expect(extractImageAssetIds(markdown), markdown).toEqual([]);
  });
});

it("keeps protected images out of the public Next.js optimizer cache while allowing bundled guide images", async () => {
  const { hasLocalMatch } = await import("next/dist/shared/lib/match-local-pattern");
  const { default: config } = await import("../../next.config");
  const allowed = (path: string) => hasLocalMatch(config.images?.localPatterns, path);
  const id = "0199f000-0000-7000-8000-000000000011";
  expect(allowed("/_next/static/media/reading-light.1234.png")).toBe(true);
  expect(allowed("/api/assets/" + id)).toBe(false);
  expect(allowed("/s/token/assets/" + id + "?d=" + id)).toBe(false);
});
