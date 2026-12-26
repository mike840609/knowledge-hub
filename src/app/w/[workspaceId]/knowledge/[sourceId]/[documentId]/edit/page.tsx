import { readingQuery } from "@/lib/private-return";
import { redirect } from "next/navigation";

/** Keep the original scope so the destination can validate the source and workspace. */
export default async function EditDocumentPage({ params, searchParams }: {
  params: Promise<{ workspaceId: string; sourceId: string; documentId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId, sourceId, documentId } = await params;
  const query = readingQuery((await searchParams) ?? {});
  redirect(`/w/${workspaceId}/knowledge/${sourceId}/${documentId}${query}`);
}
