import type { ReactNode } from "react";
import WorkspaceLayout from "@/app/w/[workspaceId]/layout";
import { personalWorkspaceId } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/layout";
export const dynamic = "force-dynamic";

export default async function PersonalLayout({ children }: { children: ReactNode }) {
  const workspaceId = await personalWorkspaceId();
  return <WorkspaceLayout params={Promise.resolve({ workspaceId })}>{children}</WorkspaceLayout>;
}
