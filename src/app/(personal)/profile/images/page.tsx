import WorkspacePage from "@/app/w/[workspaceId]/profile/images/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/profile/images/page";
export default personalPage(WorkspacePage);
