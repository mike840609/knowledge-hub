import Link from "next/link";
import { notFound } from "next/navigation";
import { getSourceListModel } from "@/server/source-read";
import { Database } from "lucide-react";
import { Illustration } from "@/components/knowledge/illustration";
import { WorkspaceImportLink } from "@/components/shell/workspace-import-link";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/shell/page-header";

export default async function SourceHealthOverview({params}:{params:Promise<{workspaceId:string}>}) {
  const {workspaceId}=await params;
  const model=await getSourceListModel(workspaceId);
  if(!model || model.workspace.type !== "PERSONAL") notFound();
  const sources=model.items.filter(item=>item.source.status === "ACTIVE" && item.source.sourceType === "FOLDER_SYNC");
  return <main className="kh-page pb-6">
    <PageHeader location="Sources" locationHref={`/w/${workspaceId}/sources`} title="Source health" description={sources.length ? "Choose a folder to review unresolved links and import warnings." : undefined}/>
    {sources.length ? <ul className="-mx-3 mt-6 space-y-0.5">{sources.map(({source})=><li key={source.id}><Link className="kh-focus-ring block rounded-md px-3 py-2 text-body text-kh-link hover:bg-kh-bg-hover" href={`/w/${workspaceId}/sources/${source.id}/health`}>{source.name}</Link></li>)}</ul> : null}
    {!sources.length ? <EmptyState icon={Database} illustration={<Illustration kind="sources" />} title="No synced folders yet"
      description="Unresolved links and import warnings are reviewed here, one folder at a time."
      action={<WorkspaceImportLink className={buttonClasses()} href={`/w/${workspaceId}/sources/import`}>Import folder</WorkspaceImportLink>} /> : null}
  </main>;
}
