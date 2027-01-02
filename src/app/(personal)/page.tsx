import { redirectExpiredSession } from "@/server/private-page";
import PersonalHomePage from "@/app/w/[workspaceId]/home/page";
import { redirect } from "next/navigation";
import { applicationServices } from "@/server/composition";
import { urlMode } from "@/lib/hub-paths";
import { isSharedReturn } from "@/lib/auth-paths";

// Home shares a route segment with the layout, so Next skips its title template here.
export const metadata = { title: { absolute: "Home · Knowledge Hub" } };
export const dynamic = "force-dynamic";
export default async function HomePage({ searchParams }: { searchParams: Promise<{ returnTo?: string | string[]; includeArchived?: string | string[] }> }) {
  const services = applicationServices();
  const { personalWorkspace } = await services.establishTrustedCaller().catch(redirectExpiredSession);
  const { returnTo, includeArchived } = await searchParams;
  // Only a shared page (to comment, signed in) or its opening route may continue a login; each
  // rechecks link validity, and the opening route document access.
  if (typeof returnTo === "string" && isSharedReturn(returnTo)) redirect(returnTo);
  if (urlMode() !== "personal") {
    const suffix = includeArchived === "true" ? "?includeArchived=true" : "";
    redirect(`/w/${personalWorkspace.id}/home${suffix}`);
  }
  return <PersonalHomePage params={Promise.resolve({ workspaceId: personalWorkspace.id })} />;
}
