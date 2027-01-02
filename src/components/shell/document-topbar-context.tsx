"use client";

import { createContext, type Dispatch, type SetStateAction } from "react";
import type { MarkdownSource } from "@/components/knowledge/document-header";

export type DocumentTopbarState = {
  pathname: string;
  title: string;
  visible: boolean;
  onDetailsClick: () => void;
  markdownSource?: MarkdownSource;
  /**
   * What the command palette needs in order to offer actions on the document
   * being read. It travels with the topbar state because the palette lives in
   * the topbar and the document pane is the only thing that knows these facts
   * — the route is where the document *is*, not what may be done to it.
   */
  target: {
    documentId: string;
    sourceId: string;
    label: string;
    ownership: "SOURCE_MANAGED" | "HUB_MANAGED";
    status: "ACTIVE" | "ARCHIVED";
    /** The source's own state, apart from the effective `status`: restoring depends on which one archived it. */
    sourceStatus: "ACTIVE" | "ARCHIVED";
    revision: "CURRENT" | "HISTORICAL";
    revisionNo?: number;
    /** Whether the page is locked (page lock design); the palette offers Lock or Unlock from it. */
    locked?: boolean;
  };
};

export const DocumentTopbarContext = createContext<{
  document: DocumentTopbarState | null;
  setDocument: Dispatch<SetStateAction<DocumentTopbarState | null>>;
} | null>(null);
