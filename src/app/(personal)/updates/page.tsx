import WorkspacePage from "@/app/w/[workspaceId]/updates/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/updates/page";
export default personalPage(WorkspacePage);
