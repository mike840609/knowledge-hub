import type { Migration } from "./types";

/** Smaller copies of an upload, and when it was last used (image storage design, "Storage"). */
export const imageStorageMigration: Migration = {
  version: 43,
  name: "image-storage",
  statements: [
    // `width` is the real width of the copy, which a page promises in `srcset`.
    `CREATE TABLE knowledge_asset_copies (
      asset_id UUID NOT NULL,
      width SMALLINT UNSIGNED NOT NULL,
      height SMALLINT UNSIGNED NOT NULL,
      size_bytes INT UNSIGNED NOT NULL,
      data MEDIUMBLOB NOT NULL,
      PRIMARY KEY (asset_id, width),
      CONSTRAINT fk_asset_copy_asset FOREIGN KEY (asset_id) REFERENCES knowledge_assets(id) ON DELETE CASCADE,
      CONSTRAINT ck_asset_copy_size CHECK (size_bytes = OCTET_LENGTH(data) AND size_bytes BETWEEN 1 AND 4194304)
    ) ENGINE=InnoDB`,
    // The default gives existing uploads the time of the upgrade: nobody kept it before, and an image
    // must not count as long unused on the first day someone may delete it. It also covers a row
    // written by the previous release while the new one is rolling out.
    `ALTER TABLE knowledge_assets
      ADD COLUMN last_used_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
      ADD KEY idx_assets_uploader (uploaded_by, created_at, id)`,
  ],
};
