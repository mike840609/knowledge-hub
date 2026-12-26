import WorkspacePage from "@/app/w/[workspaceId]/knowledge/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/knowledge/page";
export default personalPage(WorkspacePage);
