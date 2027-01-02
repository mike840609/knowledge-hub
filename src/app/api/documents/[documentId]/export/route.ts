import { workspaceHttp } from "@/server/workspace-http";
import { documentExport } from "@/server/knowledge-export";
import { exportMarkdown } from "@/lib/markdown-export";

const attachment = (title: string, extension: "md" | "zip") =>
  `attachment; filename="document.${extension}"; filename*=UTF-8''${encodeURIComponent(`${title.replace(/[\x00-\x1f/\\]/g, "_")}.${extension}`).replace(/'/g, "%27")}`;

/** The document as Markdown. With `?images=1` a ZIP that holds the images it shows as well, where it shows any. */
export async function GET(request: Request, context: { params: Promise<{ documentId: string }> }) {
  return workspaceHttp(async (s, c) => {
    const document = await s.queries.getDocument(c, (await context.params).documentId, { includeArchived: true });
    const revision = document.currentRevision;
    const zip = new URL(request.url).searchParams.get("images") === "1" ? await documentExport(s.images, c, document) : null;
    return zip
      ? new Response(zip, { headers: { "Content-Type": "application/zip", "Content-Disposition": attachment(revision.title, "zip") } })
      : new Response(exportMarkdown(revision), { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": attachment(revision.title, "md") } });
  });
}
