"use client";

import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { CodeColour } from "./code-colour";

type CodeModule = typeof import("./inline-code-preview");

/**
 * What the rendered editor draws a code block with: a diagram's drawing, the corner and the colour. All three
 * come from one module, loaded only once `markdown` holds a fence, because it carries the reader's highlighter and a
 * page without code must not load it (live code block spec, decision 3).
 */
export function useCodeRendering(markdown: string) {
  const [loaded, setLoaded] = useState<CodeModule>();
  useEffect(() => {
    if (loaded || !/```|~~~/u.test(markdown)) return;
    let live = true;
    void import("./inline-code-preview").then(module => { if (live) setLoaded(module); }).catch(() => { /* Raw code stays available if its preview cannot load. */ });
    return () => { live = false; };
  }, [markdown, loaded]);
  const Preview: ComponentType<{ code: string; language: string }> | undefined = loaded?.InlineCodePreview;
  const Corner = loaded?.CodeCorner;
  const renderCode = useCallback((code: string, language: string) => Preview ? <Preview code={code} language={language} /> : <pre><code>{code}</code></pre>, [Preview]);
  const renderCorner = useCallback((code: string, language: string, onLanguage: ((language?: string) => void) | undefined, extra: ReactNode) => Corner ? <Corner code={code} language={language} onLanguage={onLanguage}>{extra}</Corner> : null, [Corner]);
  const colourCode: CodeColour | undefined = loaded?.codeColour;
  return { renderCode, renderCorner, colourCode };
}
