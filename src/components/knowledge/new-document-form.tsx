"use client";

import { documentPath, workspacePath } from "@/lib/hub-paths";
import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useWorkspaceAuthorization } from "@/components/shell/use-workspace-authorization";
import { refreshOnArrival } from "@/components/shell/refresh-on-arrival";
import { GovernanceError, GovernanceRequestError, governanceFailure, governanceRequest, type GovernanceFailure } from "@/components/workspaces/governance-error";
import type { DraftKey } from "@/lib/document-draft";
import { DocumentComposer } from "./document-composer";
import { folderRefused } from "./folder-refused";

type Created = { documentId: string; sourceId: string };

/** The folder was archived or moved away while this form was open, or before. */
export const FOLDER_GONE = "That folder no longer exists, or has been archived. Create it again to put the document in Notes, without a folder.";

export function NewDocumentForm({
  workspaceId,
  workspaceName,
  userId,
  standIn,
  folder: requestedFolder = null,
  seedTitle = null,
  cancelHref = null,
  recoveryId,
}: {
  workspaceId: string;
  workspaceName: string;
  /** The server-resolved Hub user id: drafts are keyed per user (see `DraftKey`). */
  userId: string;
  /** The server-rendered stand-in for the editor while it loads (see `DocumentComposer`). */
  standIn: ReactNode;
  /** Where the document goes, when it is not the top of Notes; `label` is only a caption. */
  folder?: { id: string; label: string | null } | null;
  /** The title to start from: the name a broken link gave the document. */
  seedTitle?: string | null;
  /** Where Cancel goes instead of Home: the document whose link this is for. Already checked by the page. */
  cancelHref?: string | null;
  /** A failed automatic create opens its own browser draft. */
  recoveryId?: string;
}) {
  const router = useRouter();
  const { access, confirmed } = useWorkspaceAuthorization();
  const [folderGone, setFolderGone] = useState(false);
  const folder = folderGone ? null : requestedFolder;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<GovernanceFailure | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!access.actions.canWrite) return null;
  const homeHref = workspacePath(workspaceId, "/home");
  const draftKey: DraftKey = { kind: "new", userId, workspaceId, title: seedTitle ?? undefined, recoveryId };

  async function create(body: unknown): Promise<string> {
    try {
      const created = await governanceRequest<Created>(`/api/workspaces/${workspaceId}/documents`, "POST", { ...(body as object), ...(folder ? { parentId: folder.id } : {}) });
      return documentPath(workspaceId, created.sourceId, created.documentId);
    } catch (failure) {
      if (!folder || !folderRefused(governanceFailure(failure))) throw failure;
      // Asking for it again can only be refused again: the next press goes without it.
      setFolderGone(true);
      throw new GovernanceRequestError({ code: "FOLDER_GONE", message: FOLDER_GONE });
    }
  }

  // Upload bypasses the composer: the file is the document, and the server
  // resolves its title the way folder import does (frontmatter → H1 → filename).
  async function upload(file: File, clearDrafts: () => Promise<void>) {
    setUploading(true);
    setUploadError(null);
    try {
      let markdown: string;
      try {
        markdown = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        setUploadError({ code: "INVALID_ENCODING", message: "This file is not valid UTF-8 text and cannot be uploaded." });
        return;
      }
      const href = await create({ filename: file.name, markdown });
      // The composer's own draft is for the form the upload just bypassed;
      // the label offers upload "instead", so leaving it behind would offer
      // to restore a stale draft next time this workspace's /new is opened.
      await clearDrafts();
      refreshOnArrival(href);
      router.push(href);
    } catch (failure) {
      setUploadError(governanceFailure(failure));
    } finally {
      setUploading(false);
    }
  }

  return (
    <DocumentComposer
      key={recoveryId}
      workspaceId={workspaceId}
      parentId={folder?.id}
      draftKey={draftKey}
      standIn={standIn}
      location={[{ label: "My Space", href: homeHref }, ...(folder?.label ? [{ label: folder.label }] : [])]}
      untitledLabel="New document"
      metadataTitle={undefined}
      initialTitle={seedTitle ?? ""}
      initialMarkdown=""
      currentRevisionId={null}
      submitLabel="Create document"
      busyLabel="Creating…"
      cancelHref={cancelHref ?? homeHref}
      conflictHref={null}
      onSubmit={({ title, markdown }) => create({ title, markdown })}
      blocked={uploading}
      footer={({ busy, clearDrafts }) => (
        <div className="space-y-2 border-t border-kh-border pt-4">
          {/* The button takes focus, so keyboard users see the one focus ring;
              the file input is only the picker it opens. */}
          <p className="text-body text-kh-text-muted">
            <Button
              type="button"
              variant="link"
              disabled={uploading || busy || !confirmed}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload .md
            </Button>{" "}
            to {folder ? (folder.label ? `the folder “${folder.label}”` : "that folder") : "Notes"} in {workspaceName} instead.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown"
            hidden
            tabIndex={-1}
            aria-hidden="true"
            disabled={uploading || busy || !confirmed}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file, clearDrafts);
            }}
          />
          <GovernanceError error={uploadError} />
        </div>
      )}
    />
  );
}
