import WorkspacePage from "@/app/w/[workspaceId]/sources/import/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/sources/import/page";
export default personalPage(WorkspacePage);
