import WorkspacePage from "@/app/w/[workspaceId]/agent-context/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/agent-context/page";
export default personalPage(WorkspacePage);
