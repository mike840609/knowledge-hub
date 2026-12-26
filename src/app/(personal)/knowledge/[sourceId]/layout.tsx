import type { ReactNode } from "react";
import SourceLayout from "@/app/w/[workspaceId]/knowledge/[sourceId]/layout";
import { personalWorkspaceId } from "@/server/personal-routes";

export default async function Layout({ params, children }: { params: Promise<{ sourceId: string }>; children: ReactNode }) {
  const workspaceId = await personalWorkspaceId();
  return <SourceLayout params={Promise.resolve({ ...await params, workspaceId })}>{children}</SourceLayout>;
}
