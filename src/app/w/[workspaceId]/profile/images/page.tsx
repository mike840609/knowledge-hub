import { notFound } from "next/navigation";
import { ImageStorageView } from "@/components/personal/image-storage-view";
import { personalProfileRequest } from "@/server/personal-profile";

export const dynamic = "force-dynamic";

export const metadata = { title: "Image storage" };

export default async function ImageStoragePage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const usage = await personalProfileRequest((s, c) => s.imageStorage.usage(c, workspaceId));
  if (!usage) notFound();

  return <ImageStorageView workspaceId={workspaceId} usage={usage} />;
}
