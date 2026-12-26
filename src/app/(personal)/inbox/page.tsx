import WorkspacePage from "@/app/w/[workspaceId]/inbox/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/inbox/page";
export default personalPage(WorkspacePage);
