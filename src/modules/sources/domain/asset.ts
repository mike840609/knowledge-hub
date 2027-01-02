export type KnowledgeAsset = {
  id: string;
  sourceId: string;
  sourcePath: string;
  sourcePathHash?: string;
  mimeType: string | null;
  contentHash: string | null;
  /** Absent for external assets tracked by folder sync. */
  uploadedBy?: string;
  /** When an upload was last used (image storage design §3). Set by the database. */
  lastUsedAt?: Date;
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt?: Date;
};
