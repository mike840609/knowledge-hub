import WorkspacePage from "@/app/w/[workspaceId]/graph/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/graph/page";
export default personalPage(WorkspacePage);
