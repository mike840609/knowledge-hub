import type { ImageLayout } from "@/shared/markdown/image-layout";

/**
 * The widths kept beside an upload (image storage design §1): a thumbnail, the reading column on an
 * ordinary screen, and the column on a sharp one. An address names a size only to load it. Markdown
 * never holds one.
 */
export const IMAGE_WIDTHS = [320, 1080, 1680] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];
export const THUMBNAIL_WIDTH: ImageWidth = 320;

/** The real size of an upload, and the widths of the copies that were kept. */
export type ImageSize = { width: number; height: number; copies: readonly number[] };
/** By asset id. */
export type ImageSizes = Record<string, ImageSize>;

/** Whether a text can show an upload at all: one that cannot is spared the question of their sizes. */
export const mentionsUpload = (markdown: string) => markdown.includes("/api/assets/");

/** One of the sizes, written exactly, once. Anything else asks for the original. */
export function imageWidth(query: URLSearchParams): ImageWidth | undefined {
  const values = query.getAll("w");
  return values.length === 1 ? IMAGE_WIDTHS.find(width => String(width) === values[0]) : undefined;
}

export const sizedImage = (src: string, width: number) => `${src}${src.includes("?") ? "&" : "?"}w=${width}`;

// `.kh-reading-column`: `max-w-reading` with `px-6` inside it.
const COLUMN = 812;
const PADDING = 48;

/**
 * What an inline image needs to load a size that fits. `width` and `height` must go with `sizes`:
 * without them a browser draws an image as wide as `sizes` says, which stretches a narrow one.
 */
export function inlineImageAttributes(src: string, { width, height, copies }: ImageSize, layout?: ImageLayout | null) {
  if (!copies.length) return { width, height };
  // A percentage is a share of the column. Anything else is as wide as it is, up to the column.
  const percent = layout?.width ?? 100;
  const widest = layout?.width ? COLUMN : Math.min(width, COLUMN);
  return {
    width, height,
    srcSet: [...copies.map(copy => `${sizedImage(src, copy)} ${copy}w`), `${src} ${width}w`].join(", "),
    sizes: `auto, (min-width: ${widest + PADDING}px) ${Math.round(widest * percent / 100)}px, calc(${percent}vw - ${PADDING * percent / 100}px)`,
  };
}

const SIZED_ADDRESS = new RegExp(`(/api/assets/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\\?w=(?:${IMAGE_WIDTHS.join("|")})(?![\\w&=%#-])`, "g");

/** "Copy image address" may give the size on screen. The Markdown it is pasted into gets the image. */
export const withoutImageWidth = (text: string) => text.replace(SIZED_ADDRESS, "$1");
