// The upload is one binary request, below the Vercel Functions 4.5 MB limit.
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const IMAGE_FORMAT_HINT = "Choose a still PNG, JPEG or WebP image up to 4 MiB and 24 megapixels.";

/**
 * What a writer can choose where the browser can prepare a picture first (image upload design). The endpoint's limits
 * above stay what they are. The ceilings are for the tab: a decoded picture takes four bytes a pixel.
 */
export const MAX_IMAGE_PIXELS = 24_000_000;
export const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
export const MAX_SOURCE_PIXELS = 120_000_000;
/** Before Safari 16.4 and Firefox 105 a browser lacks these, and sends a picture as it is. */
export const canPrepareImages = () => typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";

export type SharedImages = { token: string; documentId?: string; named?: boolean };
export type NoteImage = { url: string; alt: string };
export type InsertImages = (images: readonly NoteImage[]) => boolean;
/** Where one image on its way will go. It follows the text around it until the image is in, or that text is gone. */
export type ImagePlace = {
  /** False when the image cannot go there any more. */
  insert: (image: NoteImage) => boolean;
  /** Gives the place up, if it still is one. */
  release: () => void;
  /** Set by whoever holds the place, and called once when the text it stands in is gone. */
  onLost?: () => void;
  /** Where its card is drawn, in the rendered editor. */
  element?: HTMLElement;
  /** Where that is in the Markdown, for a writer who switches modes. The rendered editor has to be given it. */
  inSource?: (markdown: string) => SourcePoint | null;
  /** The image takes the place of another one, and has no use without it. */
  replaces?: boolean;
};
export type SourcePoint = { markdown: string; offset: number };
export type ImageDropPoint = { left: number; top: number };
export type ImageDropLine = ImageDropPoint & { width: number; height: number };

export function imageSource(src: string, share?: SharedImages) {
  const id = share && imageAssetId(src);
  if (!share || !id) return src;
  const page = share.documentId ? `?d=${encodeURIComponent(share.documentId)}` : "";
  const base = share.named ? "/api/shares" : "/s";
  return `${base}/${encodeURIComponent(share.token)}/assets/${id}${page}`;
}

/** Only a canonical image link may be rewritten to include a share token. */
export function imageAssetId(url: string): string | undefined {
  return /^\/api\/assets\/([0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(url)?.[1];
}

/** A shared thumbnail URL grants access to the page or folder it came from. */
export function isSharedOrEmbeddedImage(url: URL): boolean {
  if (url.protocol === "data:" || url.protocol === "blob:") return true;
  // The route components are ASCII. Decode them even when the pasted text
  // ends with an unrelated literal percent sign or a malformed escape.
  const path = url.pathname.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return /^\/(?:s|api\/shares)\/[^/]+\/assets\//i.test(path);
}
