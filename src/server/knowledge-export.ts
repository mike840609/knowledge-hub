import { posix } from "node:path";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { KnowledgeQueryService, KnowledgeTreeItem } from "@/modules/knowledge/application/knowledge-query-service";
import { remapImageDestinations } from "@/modules/knowledge/domain/recovered-images";
import { exportMarkdown, exportName } from "@/lib/markdown-export";
import { ExportZip, MAX_EXPORT_PATH_BYTES } from "@/server/export-zip";

export async function workspaceExport(
  queries: KnowledgeQueryService,
  caller: CallerContext,
  workspaceId: string,
  { includeImages = true }: { includeImages?: boolean } = {},
) {
  const sources = await queries.listSources(caller, workspaceId, { includeArchived: true });
  const zip = new ExportZip();
  const documents: { documentId: string; sourceId: string; path: string; originalPath?: string; status: string; revisionNo: number }[] = [];
  let originalPathBytes = 0;
  const images = new Map<string, { assetId: string; path: string; sizeBytes: number }>();
  let unavailableImageCount = 0;
  const visitImage = (assetId: string, bytes: Uint8Array) => {
    const path = `assets/${assetId}.webp`;
    zip.add({ path, content: bytes });
    images.set(assetId, { assetId, path, sizeBytes: bytes.byteLength });
  };
  for (const source of sources) {
    const directory = exportName(source.name, source.id);
    let nodesById: Map<string, KnowledgeTreeItem> | null = null;
    await queries.visitSourceCurrentRevisions(
      caller,
      source.id,
      (tree, batch) => {
        if (!nodesById) {
          nodesById = new Map(tree.map((node) => [node.id, node]));
        }
        for (const { node, revision, imageIds } of batch) {
          const folders: string[] = [];
          let parent = node.parentId;
          const visited = new Set<string>();
          while (parent && !visited.has(parent)) {
            visited.add(parent);
            const folder = nodesById.get(parent);
            if (!folder) break;
            folders.push(exportName(folder.label, folder.id));
            parent = folder.parentId;
          }
          const filename = `${exportName(revision.title, node.documentId)}.md`;
          const fullPath = [directory, ...folders.reverse(), filename].join("/");
          const bytes = Buffer.byteLength(fullPath);
          // Every ordinary folder ends in its UUID. The reserved "_deep" directory
          // cannot collide, and the document UUID still disambiguates equal titles.
          const compact = bytes > MAX_EXPORT_PATH_BYTES;
          const path = compact ? `${directory}/_deep/${filename}` : fullPath;
          // Keep the original hierarchy without collecting an unbounded manifest.
          if (compact) {
            originalPathBytes += bytes;
            zip.assertRoomFor(originalPathBytes);
          }
          const unavailable = new Set<string>();
          const markdown = includeImages ? remapImageDestinations(revision.markdown, id => {
            const image = imageIds.has(id) && images.get(id);
            if (image) return posix.relative(posix.dirname(path), image.path);
            unavailable.add(id);
          }, zip.remainingBytes) : revision.markdown;
          unavailableImageCount += unavailable.size;
          zip.add({ path, content: exportMarkdown({ ...revision, markdown }) });
          documents.push({
            documentId: node.documentId, sourceId: source.id, path, status: node.status, revisionNo: revision.revisionNo,
            ...(compact ? { originalPath: fullPath } : {}),
          });
        }
      },
      { includeArchived: true, visitImage: includeImages ? visitImage : undefined },
    );
  }
  zip.add({
    path: "manifest.json",
    content: JSON.stringify(
      {
        format: 1,
        documents,
        ...(includeImages ? { images: [...images.values()], unavailableImageCount } : {}),
        note: includeImages
          ? "Current saved revisions, including archived documents, with uploaded images. Unavailable images keep their original links. Drafts, revision history and external files are excluded."
          : "Current saved revisions, including archived documents. Drafts, revision history and attachment binaries are not included. Original Markdown links are preserved.",
      },
      null,
      2,
    ),
  });
  return zip.finish();
}
