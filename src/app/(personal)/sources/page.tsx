import WorkspacePage from "@/app/w/[workspaceId]/sources/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/sources/page";
export default personalPage(WorkspacePage);
