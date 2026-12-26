import WorkspacePage from "@/app/w/[workspaceId]/search/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/search/page";
export default personalPage(WorkspacePage);
