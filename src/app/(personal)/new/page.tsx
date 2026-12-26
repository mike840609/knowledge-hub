import WorkspacePage from "@/app/w/[workspaceId]/knowledge/new/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/knowledge/new/page";
export default personalPage(WorkspacePage);
