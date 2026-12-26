import WorkspacePage from "@/app/w/[workspaceId]/profile/articles/page";
import { personalPage } from "@/server/personal-routes";

export { generateMetadata } from "@/app/w/[workspaceId]/profile/articles/page";
export default personalPage(WorkspacePage);
