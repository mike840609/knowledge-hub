import type { Migration } from "./types";

/**
 * Who locked a page and when (2026-12-05 page lock design). Additive and nullable: every existing page is
 * unlocked. The two columns are set and cleared together; a lock is an attribute of the document, never a
 * revision, so nothing else changes with it.
 */
export const documentPageLockMigration: Migration = {
  version: 39,
  name: "document-page-lock",
  statements: [
    `ALTER TABLE knowledge_documents
  ADD COLUMN locked_by UUID NULL AFTER page_icon,
  ADD COLUMN locked_at DATETIME(6) NULL AFTER locked_by,
  ADD CONSTRAINT fk_documents_locked_by FOREIGN KEY (locked_by) REFERENCES users(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT ck_documents_lock_provenance CHECK ((locked_by IS NULL AND locked_at IS NULL) OR (locked_by IS NOT NULL AND locked_at IS NOT NULL))`,
  ],
};
