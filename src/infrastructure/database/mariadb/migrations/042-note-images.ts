import type { Migration } from "./types";

export const noteImagesMigration: Migration = {
  version: 42,
  name: "note-images",
  statements: [
    // Existing folder-sync assets have no upload owner or bytes.
    `ALTER TABLE knowledge_assets
      ADD COLUMN uploaded_by UUID NULL,
      ADD CONSTRAINT fk_assets_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT`,
    `CREATE TABLE knowledge_asset_blobs (
      asset_id UUID NOT NULL,
      data MEDIUMBLOB NOT NULL,
      PRIMARY KEY (asset_id),
      CONSTRAINT fk_asset_blob_asset FOREIGN KEY (asset_id) REFERENCES knowledge_assets(id) ON DELETE CASCADE,
      CONSTRAINT ck_asset_blob_size CHECK (OCTET_LENGTH(data) BETWEEN 1 AND 4194304)
    ) ENGINE=InnoDB`,
    // A pruned autosave loses its edges. Checkpoints and duplicates retain theirs.
    `CREATE TABLE knowledge_revision_assets (
      revision_id UUID NOT NULL,
      asset_id UUID NOT NULL,
      PRIMARY KEY (revision_id, asset_id),
      KEY idx_revision_assets_asset (asset_id),
      CONSTRAINT fk_revision_assets_revision FOREIGN KEY (revision_id) REFERENCES knowledge_revisions(id) ON DELETE CASCADE,
      CONSTRAINT fk_revision_assets_asset FOREIGN KEY (asset_id) REFERENCES knowledge_assets(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB`,
  ],
};
