import WorkspacePage from "@/app/w/[workspaceId]/tasks/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/tasks/page";
export default personalPage(WorkspacePage);
