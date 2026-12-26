import DraftRecoveryPage from "@/app/w/[workspaceId]/knowledge/drafts/[sourceId]/[documentId]/page";
import { personalDocumentParams } from "@/server/personal-routes";

export default async function PersonalDraftPage({ params }: { params: Promise<{ code: string }> }) {
  return <DraftRecoveryPage params={personalDocumentParams((await params).code, true)} />;
}
