import WorkspacePage from "@/app/w/[workspaceId]/profile/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/profile/page";
export default personalPage(WorkspacePage);
