import WorkspacePage, { generateMetadata as workspaceMetadata } from "@/app/w/[workspaceId]/shares/[token]/page";
import { personalPage } from "@/server/personal-routes";

export const generateMetadata = personalPage(workspaceMetadata);
export default personalPage(WorkspacePage);
