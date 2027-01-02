import { redirectExpiredSession } from "@/server/private-page";
import { redirectPersonalBookmark } from "@/server/personal-routes";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { foreignHubShareRedirect, REQUEST_PATH_HEADER } from "@/lib/share-paths";
import { applicationServices } from "@/server/composition";
import { getWorkspaceKnowledgeSources, getWorkspaceShellModel } from "@/server/knowledge-read";

/** A page names itself; the tab reads `Page · Knowledge Hub`. A page named by its content uses `TabTitle`. */
export const metadata: Metadata = { title: { template: "%s · Knowledge Hub", default: "Knowledge Hub" } };

export default async function WorkspaceLayout({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string }>;
  children: ReactNode;
}) {
  const { workspaceId } = await params;
  const [model, sources] = await Promise.all([
    getWorkspaceShellModel(workspaceId),
    getWorkspaceKnowledgeSources(workspaceId),
  ]).catch(redirectExpiredSession);
  if (!model) {
    // A share's Hub reader URL copied from another person's Workspace opens in the caller's own; every other foreign path is a 404.
    const { personalWorkspace } = await applicationServices().establishTrustedCaller().catch(redirectExpiredSession);
    const own = foreignHubShareRedirect((await headers()).get(REQUEST_PATH_HEADER), personalWorkspace.id);
    if (own && personalWorkspace.id !== workspaceId) redirect(own);
    notFound();
  }
  if (model.workspace.type === "PERSONAL") {
    await redirectPersonalBookmark(workspaceId, (await headers()).get(REQUEST_PATH_HEADER));
  }
  return <AppShell key={workspaceId} model={model} sources={sources}>{children}</AppShell>;
}
