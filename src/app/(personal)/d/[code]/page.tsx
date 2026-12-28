import KnowledgeDocumentPage from "@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/page";
import { personalDocumentParams } from "@/server/personal-routes";

export default async function PersonalDocumentPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ includeArchived?: string; revision?: string; graph?: string; thread?: string | string[] }>;
}) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  const scope = await personalDocumentParams(code, query.includeArchived === "true");
  return <KnowledgeDocumentPage params={Promise.resolve(scope)} searchParams={searchParams} />;
}
