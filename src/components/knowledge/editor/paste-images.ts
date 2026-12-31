import type { Fragment } from "@milkdown/kit/prose/model";
import { $ctx } from "@milkdown/kit/utils";
import { imageAssetId, isSharedOrEmbeddedImage } from "@/lib/note-images";

// Per editor, through the context, because the plugin list below is shared.
export type ImagePolicy = { allowImage: (src: string) => boolean; onImageRejected?: () => void };
export const imagePolicyCtx = $ctx<ImagePolicy, "khImagePolicy">({ allowImage: () => false }, "khImagePolicy");

// HTML and Markdown pastes bypass the file picker. A shared thumbnail
// carries the grant to the entire page or folder. Never serialize it into a
// draft. File transfers use the bounded upload path instead.
export function pastedImageSource(source: string): string | null {
  try {
    const url = new URL(source, window.location.origin);
    if (isSharedOrEmbeddedImage(url)) return null;
    if (url.origin === window.location.origin && imageAssetId(url.pathname)) return url.pathname;
  } catch {
    return null;
  }
  return source;
}

/** Keep text and other inline nodes, but ignore empty wrappers left by refused images. */
export function emptyAfterImageRejection(content: Fragment): boolean {
  return !content.textBetween(0, content.size, "", "\uFFFC").trim();
}
