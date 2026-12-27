import { UNTITLED } from "@/lib/authored-title";
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { toWorkspaceErrorResponse } from "@/server/http-error-response";
import { getSearchPageModel } from "@/server/search-read";

const PRIVATE_NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  try {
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
        // An untitled one without text has nothing but this to be told by.
        ...(hit.title === UNTITLED && !hit.snippet.trim() ? { untitled: { hint: "", editedAt: new Date(hit.updatedAt).toISOString() } } : {}),
        snippet: hit.snippet,
        snippetClipped: hit.snippetClipped,
      })) ?? [],
      tooLong: model.result?.tooLong ?? false,
      timedOut: model.timedOut,
    }, { headers: PRIVATE_NO_STORE });
  } catch (error) {
    unstable_rethrow(error);
    const mapped = toWorkspaceErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status, headers: PRIVATE_NO_STORE });
  }
}
