import type { KnowledgeLifecycle } from "./lifecycle";

export type KnowledgeDocument = {
  id: string;
  sourceId: string;
  currentRevisionId: string | null;
  status: KnowledgeLifecycle;
  /** A short emoji chosen for the page, or null for the default file glyph. */
  pageIcon?: string | null;
  /** Who locked the page and when; both null while it is unlocked (page lock design). Not content: no revision. */
  lockedBy?: string | null;
  lockedAt?: Date | null;
  createdBy: string;
  updatedBy: string;
  archivedBy: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
