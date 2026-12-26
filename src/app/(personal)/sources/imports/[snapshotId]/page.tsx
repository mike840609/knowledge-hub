import WorkspacePage from "@/app/w/[workspaceId]/sources/imports/[snapshotId]/page";
import { personalPage } from "@/server/personal-routes";

export { metadata } from "@/app/w/[workspaceId]/sources/imports/[snapshotId]/page";
export default personalPage(WorkspacePage);
