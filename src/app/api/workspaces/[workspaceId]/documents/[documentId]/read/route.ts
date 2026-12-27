import { workspacePath } from "@/lib/hub-paths";
import { recordOnboardingStep } from "@/server/onboarding-progress";
import { revalidatePath } from "next/cache";
import { workspaceHttp, requestFields } from "@/server/workspace-http";
export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string; documentId: string }> },
) {
  return workspaceHttp(async (s, caller) => {
    const { workspaceId, documentId } = await context.params;
    const { revisionId, opened } = await requestFields(request, ["revisionId"], ["opened"]);
    await s.documentReadProgress.markRead(caller, {
      workspaceId,
      documentId,
      revisionId,
    });
    // A version saved by the page being written, and one with nothing in it, are no reading.
    if (opened) await recordOnboardingStep(s.personalPreferences, caller, workspaceId, "read");
    revalidatePath(workspacePath(workspaceId, "/home"));
    revalidatePath(workspacePath(workspaceId, "/updates"));
  }, 204);
}
