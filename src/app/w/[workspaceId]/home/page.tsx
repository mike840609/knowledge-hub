import { documentPath } from "@/lib/hub-paths";
import { getHomePreferences } from "@/server/onboarding-progress";
import { getWorkspaceShellModel } from "@/server/knowledge-read";
import { getSourceListModel } from "@/server/source-read";
import { freshnessThreshold, knowledgeFreshness } from "@/modules/personal/application/knowledge-freshness";
import { resolveAuthoredTitle } from "@/lib/authored-title";
import { documentsForHome } from "@/lib/home-continue";
import { applicationServices } from "@/server/composition";
import { PersonalHome } from "@/components/knowledge/personal-home";
import { notFound } from "next/navigation";
import { FirstUseGuidance } from "@/components/knowledge/first-use-guidance";
import { getHomeOnboardingState } from "@/server/onboarding-state";
import { unreadHomeNotices } from "@/server/home-notices";
import { latestHomeTasks } from "@/server/home-tasks";
export const metadata = { title: "Home" };

export default async function PersonalHomePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const s = applicationServices();
  const { caller } = await s.establishTrustedCaller();
  const shell = await getWorkspaceShellModel(workspaceId);
  if (shell?.access.workspace.type !== "PERSONAL") notFound();

  // Only read Home data after the workspace gate. The services apply their
  // own visibility checks and none needs the results of the other reads.
  const [{ freshness, enrolment, progress }, items, summaries, folderModel, notices, tasks] = await Promise.all([
    getHomePreferences(s.personalPreferences, caller, workspaceId),
    s.personal.list(caller, workspaceId),
    s.queries.listDocumentSummaries(caller, workspaceId, { includeArchived: true }),
    getSourceListModel(workspaceId),
    unreadHomeNotices(s.reviews, caller),
    latestHomeTasks(s.taskResults, caller, workspaceId),
  ]);
  const allDocuments = summaries.map(doc => ({ ...doc, updatedAt: doc.updatedAt.toISOString() }));
  const activeDocuments = allDocuments.filter(doc => doc.status === "ACTIVE" && doc.sourceStatus === "ACTIVE");
  const drafts = items.filter(item => item.key.startsWith("draft:") && item.value).map(item => ({
    key: item.key,
    title: resolveAuthoredTitle({
      metadataTitle: undefined, markdown: String(item.value?.markdown ?? ""), typedTitle: String(item.value?.title ?? ""),
    }).title || "Untitled draft",
    sourceId: "sourceId" in item ? String(item.sourceId) : null,
    updatedAt: item.updatedAt,
  }));
  const homeDocuments = documentsForHome(allDocuments, drafts);
  const folderIds = new Set(folderModel?.items.filter(item => item.source.sourceType === "FOLDER_SYNC").map(item => item.source.id));
  // An empty document is neither added nor anything to read.
  const firstReadableDocument = activeDocuments.find(doc => folderIds.has(doc.sourceId)) ?? activeDocuments.find(doc => !doc.emptyRevisionId);
  // Only a potentially empty workspace needs the additional preview / archive check.
  const hasContent = allDocuments.length > 0 || items.some(item => !item.key.startsWith("prefs:"))
    || (folderModel?.items.length ?? 0) > 0 || progress.read || progress.search || progress.context;
  const [profile, locations] = await Promise.all([
    hasContent ? null : s.personalProfile.get(caller, workspaceId),
    s.unitOfWork.read(r => r.entries.findByDocumentIds(activeDocuments.map(d => d.documentId))),
  ]);
  const onboarding = await getHomeOnboardingState(s.personalPreferences, caller, workspaceId,
    hasContent || Boolean(profile && (profile.counts.archived > 0 || profile.sync.pending > 0)), enrolment);
  const guidance = (
    <FirstUseGuidance
      key={onboarding.version}
      workspaceId={workspaceId}
      initial={onboarding}
      imported={folderIds.size > 0}
      progress={progress}
      firstDocumentHref={firstReadableDocument ? documentPath(workspaceId, firstReadableDocument.sourceId, firstReadableDocument.documentId) : undefined}
    />
  );
  const paths = new Map(locations.map(entry => [entry.documentId, entry.sourcePath]));
  const sourceNames = new Map(folderModel?.items.map(item => [item.source.id, item.source.name]) ?? []);
  return (
    <PersonalHome
      guidanceDismissed={onboarding.value.dismissed}
      slots={{ guidance }}
      workspaceId={workspaceId}
      documents={homeDocuments.map(doc => ({ ...doc, sourceName: sourceNames.get(doc.sourceId), sourcePath: paths.get(doc.documentId) }))}
      drafts={drafts}
      reminders={knowledgeFreshness(folderModel?.items ?? [], freshnessThreshold(freshness.value), new Date())}
      notices={notices}
      tasks={tasks}
    />
  );
}
