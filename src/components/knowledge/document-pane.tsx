"use client";

import type { ReactNode, Ref } from "react";
import { useFullWidth } from "./use-full-width";

/** Shared geometry for a document and its loading state. */
export function DocumentPane({
  children,
  documentHref,
  outline,
  inspector,
  inspectorOpen = false,
  contentRef,
  focusMode = false,
  preferences,
  spotlight = false,
  typewriter = false,
  loading = false,
}: {
  children: ReactNode;
  /** Authorized destination used for links copied from the displayed document. */
  documentHref?: string;
  outline?: ReactNode;
  inspector?: ReactNode;
  inspectorOpen?: boolean;
  contentRef?: Ref<HTMLDivElement>;
  focusMode?: boolean;
  preferences?: { font: string; size: string; narrow: boolean; relaxed: boolean };
  spotlight?: boolean;
  typewriter?: boolean;
  loading?: boolean;
}) {
  const fullWidth = useFullWidth();
  return (
    <div data-document-pane className={`flex h-full min-h-0 overflow-hidden bg-kh-bg${loading ? " [@media(scripting:none)]:hidden" : ""}`}>
      <div ref={contentRef} data-document-href={documentHref} role="region" aria-label="Document content" aria-busy={loading || undefined} data-focused-reading={focusMode || undefined}
        data-focus-font={preferences?.font} data-focus-size={preferences?.size}
        data-focus-narrow={preferences?.narrow || undefined} data-focus-relaxed={preferences?.relaxed || undefined}
        data-width-pending={fullWidth === undefined || undefined} data-full-width={(!focusMode && fullWidth) || undefined} tabIndex={0}
        data-spotlight={(focusMode && spotlight) || undefined}
        data-typewriter={(focusMode && typewriter) || undefined}
        className="kh-document-pane min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain contain-layout kh-focus-ring">
        <div className="flex items-start">
          <div className="min-w-0 flex-1">
            {/* Where the pane holds outline, article and discussions (88rem), the outline hangs off the
                column's left edge instead, as on a shared page; CSS shows one of the two. */}
            <div className="kh-outline-rail-left kh-reading-column sticky top-8 h-0"><div className="kh-outline-hang absolute right-full top-0 w-56">{outline}</div></div>
            {children}
          </div>
          {/* Reserve the wide-pane rail even for a document without headings.
              Its presence must not move the reading column during navigation. */}
          <div className="kh-outline-rail w-56 shrink-0 self-stretch">{outline}</div>
        </div>
      </div>
      {/* CSS reserves an open inspector's width before its media-query effect
          runs, and the loading state uses the same slot. Narrow drawers portal
          out of this wrapper and do not consume reading space. */}
      <div className={inspectorOpen ? "contents min-[1440px]:block min-[1440px]:h-full min-[1440px]:min-h-0 min-[1440px]:w-80 min-[1440px]:shrink-0" : "contents"}>
        {inspector}
      </div>
    </div>
  );
}
