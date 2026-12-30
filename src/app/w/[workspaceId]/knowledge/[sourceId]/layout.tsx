import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { KnowledgeLayout } from "@/components/knowledge/knowledge-layout";
import { ScriptsFirst } from "@/components/shell/scripts-first";
import { getSourceScope } from "@/server/knowledge-read";

export default async function SourceExplorerLayout({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string; sourceId: string }>;
  children: ReactNode;
}) {
  const { workspaceId, sourceId } = await params;
  // Validate the source's route scope. The document page reuses this request's
  // read for its edit permissions, and reads its own breadcrumb.
  if (!(await getSourceScope(workspaceId, sourceId, true))) notFound();
  return <KnowledgeLayout><ScriptsFirst />{children}</KnowledgeLayout>;
}
