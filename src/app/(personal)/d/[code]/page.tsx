import { Suspense } from "react";
import KnowledgeDocumentPage from "@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/page";
import { DocumentSkeleton } from "@/components/knowledge/knowledge-skeletons";
import { personalDocumentParams } from "@/server/personal-routes";

export default async function PersonalDocumentPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ includeArchived?: string; revision?: string; graph?: string }>;
}) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  // Resolve access before streaming a skeleton commits a 200 response.
  const scope = await personalDocumentParams(code, query.includeArchived === "true");
  return (
    <Suspense key={code} fallback={<DocumentSkeleton />}>
      <KnowledgeDocumentPage params={Promise.resolve(scope)} searchParams={searchParams} />
    </Suspense>
  );
}
