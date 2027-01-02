import { describe, expect, it } from "vitest";
import { IMAGE_WIDTHS, imageWidth, inlineImageAttributes, withoutImageWidth } from "@/lib/image-sizes";
import { imageSource } from "@/lib/note-images";

const id = "019f0000-0000-7000-8000-000000000001";
const src = `/api/assets/${id}`;

describe("the width parameter", () => {
  it("names one of the kept sizes", () => {
    expect(IMAGE_WIDTHS).toEqual([320, 1080, 1680]);
    for (const width of IMAGE_WIDTHS) expect(imageWidth(new URLSearchParams({ w: String(width) }))).toBe(width);
  });

  it.each([
    "", "w=", "w=321", "w=0", "w=-320", "w=+320", "w=%20320", "w=320%20", "w=0320", "w=320.0", "w=3.2e2", "w=0x140", "w=320px",
    "w=NaN", "w=9999999999", "w=320&w=320", "w=320&w=1080", "w[]=320", "W=320", "width=320", "w=%EF%BC%93%EF%BC%92%EF%BC%90",
  ])("answers the original for %j", query => {
    expect(imageWidth(new URLSearchParams(query))).toBeUndefined();
  });
});

describe("the attributes of an inline image", () => {
  const photo = { width: 2560, height: 1440, copies: [320, 1080, 1680] };

  it("states each copy's real width, and the original's", () => {
    expect(inlineImageAttributes(src, photo)).toEqual({
      width: 2560, height: 1440,
      srcSet: `${src}?w=320 320w, ${src}?w=1080 1080w, ${src}?w=1680 1680w, ${src} 2560w`,
      sizes: "auto, (min-width: 860px) 812px, calc(100vw - 48px)",
    });
  });

  it("never asks for more than an image narrower than the column has", () => {
    expect(inlineImageAttributes(src, { width: 600, height: 300, copies: [320] })).toEqual({
      width: 600, height: 300, srcSet: `${src}?w=320 320w, ${src} 600w`,
      sizes: "auto, (min-width: 648px) 600px, calc(100vw - 48px)",
    });
  });

  it("loads for the width the author gave the image", () => {
    expect(inlineImageAttributes(src, photo, { width: 50, align: "left" }).sizes).toBe("auto, (min-width: 860px) 406px, calc(50vw - 24px)");
    expect(inlineImageAttributes(src, photo, { width: 25, align: "center" }).sizes).toBe("auto, (min-width: 860px) 203px, calc(25vw - 12px)");
    expect(inlineImageAttributes(src, photo, { width: 29, align: "center" }).sizes).toBe("auto, (min-width: 860px) 235px, calc(29vw - 13.92px)");
    // A percentage is of the column, also where that is more than the image has.
    expect(inlineImageAttributes(src, { width: 200, height: 100, copies: [] }, { width: 50, align: "left" })).toEqual({ width: 200, height: 100 });
    expect(inlineImageAttributes(src, photo, { width: null, align: "right" }).sizes).toBe(inlineImageAttributes(src, photo).sizes);
  });

  it("loads for its share of a row, whatever its own width and the one its author gave it", () => {
    const two = "auto, (min-width: 860px) 400px, (min-width: 464px) calc(50vw - 30px), calc(100vw - 48px)";
    const three = "auto, (min-width: 860px) 263px, (min-width: 624px) calc(33.3vw - 24px), (min-width: 464px) calc(50vw - 30px), calc(100vw - 48px)";
    expect(inlineImageAttributes(src, photo, null, 2).sizes).toBe(two);
    expect(inlineImageAttributes(src, photo, null, 3).sizes).toBe(three);
    expect(inlineImageAttributes(src, photo, { width: 25, align: "left" }, 2).sizes).toBe(two);
    expect(inlineImageAttributes(src, { width: 350, height: 200, copies: [320] }, null, 2).sizes).toBe(two);
  });

  it("gives an image without copies its dimensions only", () => {
    expect(inlineImageAttributes(src, { width: 300, height: 200, copies: [] })).toEqual({ width: 300, height: 200 });
  });

  it("keeps the page of a share link beside the size", () => {
    const shared = imageSource(src, { token: "Token", documentId: id });
    expect(inlineImageAttributes(shared, { width: 500, height: 200, copies: [320] }).srcSet)
      .toBe(`/s/Token/assets/${id}?d=${id}&w=320 320w, /s/Token/assets/${id}?d=${id} 500w`);
    const named = imageSource(src, { token: "Token", named: true });
    expect(inlineImageAttributes(named, { width: 500, height: 200, copies: [320] }).srcSet)
      .toBe(`/api/shares/Token/assets/${id}?w=320 320w, /api/shares/Token/assets/${id} 500w`);
  });
});

describe("a copied address", () => {
  it.each(IMAGE_WIDTHS)("loses the size %i and nothing else", width => {
    expect(withoutImageWidth(`${src}?w=${width}`)).toBe(src);
    expect(withoutImageWidth(`https://hub.example${src}?w=${width}`)).toBe(`https://hub.example${src}`);
    expect(withoutImageWidth(`![Photo](${src}?w=${width} "Title") and [text](<${src}?w=${width}>).`)).toBe(`![Photo](${src} "Title") and [text](<${src}>).`);
  });

  it.each([
    `${src}?w=321`, `${src}?w=3200`, `${src}?w=320&d=1`, `${src}?w=320px`, `${src}?w=320#part`, `${src}?x=1&w=320`, `${src}`,
    `/api/assets/not-an-id?w=320`, `/s/Token/assets/${id}?w=320`, "https://example.com/photo.jpg?w=320",
  ])("leaves %s alone", text => {
    expect(withoutImageWidth(text)).toBe(text);
  });
});
