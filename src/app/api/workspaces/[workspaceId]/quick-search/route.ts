import { NextResponse } from "next/server";
import { getSearchPageModel } from "@/server/search-read";

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const model = await getSearchPageModel(workspaceId, {
    q,
    scope: "workspace",
    sourceId: null,
    includeArchived: false,
    page: 1,
  }, "palette");

  return NextResponse.json({
    hits: model.result?.hits.map((hit) => ({
      documentId: hit.documentId,
      sourceId: hit.sourceId,
      title: hit.title,
      titleRank: hit.titleRank,
      pageIcon: hit.pageIcon,
      sourceName: hit.sourceName,
      folderPath: hit.folderPath,
      sourcePath: hit.sourcePath,
      snippet: hit.snippet,
      snippetClipped: hit.snippetClipped,
    })) ?? [],
    tooLong: model.result?.tooLong ?? false,
    timedOut: model.timedOut,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
