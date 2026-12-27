import { documentPath, workspacePath } from "@/lib/hub-paths";
import { FileText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import Link from "next/link";
import { redirect } from "next/navigation";
import { findFirstReadableDocument, findNearestReadableDocument } from "@/lib/knowledge-navigation";
import { getKnowledgeExplorerModel } from "@/server/knowledge-read";
import { buttonClasses } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";
import { RefreshOnArrival } from "@/components/shell/refresh-on-arrival";

export const metadata = { title: "Knowledge" };

export default async function SourceKnowledgePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string; sourceId: string }>;
  searchParams?: Promise<{ includeArchived?: string; near?: string }>;
}) {
  const { workspaceId, sourceId } = await params;
  const query = await searchParams;
  const includeArchived = query?.includeArchived === "true";
  const archivedSuffix = includeArchived ? "?includeArchived=true" : "";
  const model = await getKnowledgeExplorerModel(workspaceId, sourceId, { includeArchived });
  if (!model) {
    return (
      <div className="flex min-h-full flex-col justify-center">
        <StatusMessage
          title="Not found or no access"
          description="This content does not exist or you do not have access to it."
        />
      </div>
    );
  }
  // `near` is a document archived a moment ago: only the tree with archived ones knows where it stood. It is a
  // navigation input, looked up in what this reader may list anyway.
  const near = typeof query?.near === "string" ? query.near : null;
  const around = near === null ? null : includeArchived ? model : await getKnowledgeExplorerModel(workspaceId, sourceId, { includeArchived: true });
  const first = (near !== null && around ? findNearestReadableDocument(around.tree, near) : undefined) ?? findFirstReadableDocument(model.tree);
  if (first) redirect(`${documentPath(workspaceId, sourceId, first.documentId)}${archivedSuffix}`);
  return (
    <div className="flex min-h-full flex-col justify-center">
      <RefreshOnArrival pathname={workspacePath(workspaceId, `/knowledge/${sourceId}`)} />
      <EmptyState
        icon={FileText}
        title="No readable documents in this source"
        description={model.source.sourceType === "FOLDER_SYNC" ? "Your saved folder documents appear here after you review and apply an import. Open Sources to check the folder status or review a pending preview." : "This source has no saved documents to read. Open Sources to check its contents, or create a document from the workspace."}
        action={
          <Link
            className={buttonClasses({ variant: "secondary", size: "lg" })}
            href={workspacePath(workspaceId, "/sources")}
          >
            Go to Sources
          </Link>
        }
      />
    </div>
  );
}
