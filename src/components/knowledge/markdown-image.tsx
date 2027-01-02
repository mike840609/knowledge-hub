"use client";

import { createContext, useContext, useState, type MouseEvent, type ReactNode } from "react";
import { ImageOff } from "lucide-react";
import { inlineImageAttributes, type ImageSize } from "@/lib/image-sizes";
import { imageLayoutStyle, imageLayoutValue, type ImageLayout } from "@/shared/markdown/image-layout";
import type { ImageRowSize } from "@/shared/markdown/image-row";
import { articleImages, enlarges, type ArticleImages } from "./article-images";
import { ImageViewer } from "./image-viewer";
import { isAllowedMarkdownImageSrc } from "./markdown-image-policy";

const ImageLinkContext = createContext(false);

/** Linked images retain their explicit destination instead of nesting interactive controls. */
export function LinkedImageScope({ children }: { children: ReactNode }) {
  return <ImageLinkContext.Provider value={true}>{children}</ImageLinkContext.Provider>;
}

/** Save, copy its address and open in a new tab are the browser's, and act on what the image shows. Give them the original. */
function showOriginal({ currentTarget: image }: MouseEvent<HTMLImageElement>) {
  image.removeAttribute("srcset");
  image.removeAttribute("sizes");
}

export function MarkdownImage({ src, alt, title, layout, size, row }: {
  src?: string;
  alt?: string;
  title?: string;
  layout?: ImageLayout | null;
  size?: ImageSize;
  /** How many pictures stand side by side with this one, itself included. */
  row?: ImageRowSize | null;
}) {
  const [failed, setFailed] = useState(false);
  /** The article's pictures as they were when this one was enlarged. */
  const [viewing, setViewing] = useState<ArticleImages | null>(null);
  const linked = useContext(ImageLinkContext);
  // Issue #20: default-deny remote images. Blocked URLs render a "blocked"
  // placeholder and are never passed to <img>, so the browser issues no
  // request for them. Same-origin absolute URLs need the runtime origin.
  const blocked =
    !!src &&
    !isAllowedMarkdownImageSrc(src, {
      origin: typeof window !== "undefined" ? window.location.origin : undefined,
    });
  if (!src || blocked || failed) {
    const label = blocked
      ? alt
        ? `Image blocked: ${alt}`
        : "Image blocked"
      : alt
        ? `Image unavailable: ${alt}`
        : "Image unavailable";
    return (
      <span
        role="img"
        aria-label={label}
        data-blocked={blocked ? "true" : undefined}
        className="my-3 inline-flex max-w-full items-center gap-2 rounded-md bg-kh-bg-subtle px-2.5 py-1.5 text-caption text-kh-text-muted"
      >
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
    );
  }
  // A linked image is the block itself; one that enlarges takes its margin on the button around it.
  const style = layout ? imageLayoutStyle(layout) : undefined;
  // Clipboard HTML needs the layout on the image itself. Always copy the
  // displayed URL so an image reached through a share remains subject to the paste policy.
  const thumbnail = (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt ?? ""} title={title ?? (layout ? "" : undefined)} loading="lazy" {...(size && inlineImageAttributes(src, size, layout, row))} src={src}
      data-kh-layout={layout ? imageLayoutValue(layout) : undefined}
      // With `srcset`, `fit-content` and `naturalWidth` mean the size that was loaded. The `width` attribute is the image's own.
      style={linked ? (size && !layout?.width ? { ...style, width: undefined } : style) : layout?.width ? { width: "100%" } : undefined}
      onContextMenu={size && showOriginal}
      onError={() => setFailed(true)}
      // The `width` attribute counts the border of a border box, which would shrink every pixel of a screenshot a little.
      className={`${linked ? "my-4 " : ""}h-auto ${size && !layout?.width ? "box-content max-w-[calc(100%-2px)]" : "max-w-full"} rounded-md border border-kh-border`} />
  );
  if (linked) return thumbnail;
  return (
    <>
      <button type="button" ref={enlarges({ src, alt: alt ?? "", title })} style={style} className="my-4 inline-block max-w-full scroll-mt-16 cursor-zoom-in rounded-md kh-focus-ring"
        aria-haspopup="dialog" aria-label={alt ? `Enlarge image: ${alt}` : "Enlarge image"}
        onClick={event => setViewing(articleImages(event.currentTarget))}>
        {thumbnail}
      </button>
      {viewing && <ImageViewer images={viewing.images} start={viewing.start} onClose={() => setViewing(null)}
        // The page may have changed while it was open.
        returnFocus={index => [viewing.buttons[index], viewing.buttons[viewing.start]].find(button => button.isConnected) ?? null} />}
    </>
  );
}
