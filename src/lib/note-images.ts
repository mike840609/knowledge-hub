// The upload is one binary request, below the Vercel Functions 4.5 MB limit.
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 24_000_000;
export const MAX_IMAGE_EDGE = 2560;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const IMAGE_FORMAT_HINT = "Choose a still PNG, JPEG or WebP image up to 4 MiB and 24 megapixels.";

export type SharedImages = { token: string; documentId?: string; named?: boolean };
export type NoteImage = { url: string; alt: string };
/** A retry inserts before the successful image at index, or at the end.
 * A stale batch must be rejected both before and after a new request. */
export type InsertImages = {
  (images: readonly NoteImage[], index?: number): boolean;
  valid: (index?: number) => boolean;
};
export type ImageInsertion = { insert: InsertImages; lifetime: AbortController };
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
