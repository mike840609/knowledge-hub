import WorkspacePage from "@/app/w/[workspaceId]/sources/[sourceId]/runs/[runId]/page";
import { personalPage } from "@/server/personal-routes";

export default personalPage(WorkspacePage);
