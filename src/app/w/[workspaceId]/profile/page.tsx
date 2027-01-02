import { notFound } from "next/navigation";
import { personalProfileRequest } from "@/server/personal-profile";
import { PersonalProfileView } from "@/components/personal/personal-profile-view";

export const dynamic = "force-dynamic";

export const metadata = { title: "Insights" };

export default async function ProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { workspaceId } = await params;
  const { days } = await searchParams;
  const insights = await personalProfileRequest(async (s, c) => {
    const profile = await s.personalProfile.get(c, workspaceId, days);
    return { profile, images: await s.imageStorage.totals(c, workspaceId) };
  });
  if (!insights) notFound();

  return <PersonalProfileView {...insights} />;
}
