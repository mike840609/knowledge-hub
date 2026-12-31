import KnowledgeDocumentPage from "@/app/w/[workspaceId]/knowledge/[sourceId]/[documentId]/page";
import { personalDocumentParams } from "@/server/personal-routes";

type PersonalDocumentPageProps = {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ includeArchived?: string; revision?: string; graph?: string; thread?: string | string[] }>;
};

/** Not async, as the page it hands over to is not: that one's loading screen has to be here first. */
export default function PersonalDocumentPage({ params, searchParams }: PersonalDocumentPageProps) {
  const scope = documentScope({ params, searchParams });
  // The document says what is wrong with its address. It may ask in a later turn, until when nobody has.
  scope.catch(() => {});
  return <KnowledgeDocumentPage params={scope} searchParams={searchParams} />;
}

async function documentScope({ params, searchParams }: PersonalDocumentPageProps) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  return personalDocumentParams(code, query.includeArchived === "true");
}
