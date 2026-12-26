import WorkspacePage from "@/app/w/[workspaceId]/knowledge/[sourceId]/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/knowledge/[sourceId]/page";
export default personalPage(WorkspacePage);
