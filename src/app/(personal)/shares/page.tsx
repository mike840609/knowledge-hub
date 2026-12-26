import WorkspacePage from "@/app/w/[workspaceId]/shares/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/shares/page";
export default personalPage(WorkspacePage);
