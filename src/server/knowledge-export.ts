import { setImmediate } from "node:timers/promises";
import { mentionsUpload } from "@/lib/image-sizes";
import { exportMarkdown, exportName } from "@/lib/markdown-export";
import { imageAssetId } from "@/lib/note-images";
import type { CallerContext } from "@/modules/identity/domain/caller-context";
import type { KnowledgeQueryService, KnowledgeTreeItem } from "@/modules/knowledge/application/knowledge-query-service";
import { replaceImageAddresses } from "@/modules/knowledge/domain/recovered-images";
import type { NoteImageService } from "@/modules/sources/application/note-image-service";
import { exportZip, type ExportFile } from "@/server/export-zip";
import { DomainError } from "@/shared/domain/errors";

type Images = Pick<NoteImageService, "sizes" | "download">;
type ManifestEntry = { documentId: string; sourceId: string; path: string; status: string; revisionNo: number; imagesNotIncluded?: string[] };
/** `front` is what the file says before the text. */
type ExportDocument = { entry: ManifestEntry; front: string; markdown: string };

/** However the rest of its address is written, an upload is named by its id. */
const UPLOAD_ID = /[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;
const NOTE = "Not included: drafts, version history, files of synced folders and images from other places. " +
  "Only the addresses of the images in this file were changed. imagesNotIncluded names the uploaded images that could not be read.";

/** Every document of a My Space as Markdown, with the uploaded images they show. */
export async function workspaceExport({ queries, images }: { queries: KnowledgeQueryService; images: Images }, caller: CallerContext, workspaceId: string) {
  const sources = await queries.listSources(caller, workspaceId, { includeArchived: true });
  const documents: ExportDocument[] = [];
  let bytes = 0;
  for (const source of sources) {
    let nodesById: Map<string, KnowledgeTreeItem> | null = null;
    await queries.visitSourceCurrentRevisions(
      caller,
      source.id,
      (tree, batch) => {
        if (!nodesById) {
          nodesById = new Map(tree.map((node) => [node.id, node]));
        }
        for (const { node, revision } of batch) {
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
          const path = [exportName(source.name, source.id), ...folders.reverse(), `${exportName(revision.title, node.documentId)}.md`].join("/");
          const document = toExport({ documentId: node.documentId, sourceId: source.id, path, status: node.status, revisionNo: revision.revisionNo }, revision);
          bytes += Buffer.byteLength(document.front) + Buffer.byteLength(document.markdown);
          if (bytes > 64 * 1024 * 1024 || documents.length >= 9999) {
            throw new DomainError("VALIDATION_ERROR", "Workspace export exceeds 64 MiB or 9,999 documents. Download individual documents instead.");
          }
          documents.push(document);
        }
      },
      { includeArchived: true },
    );
  }
  return (await archive(caller, images, documents, "Current saved versions, including archived documents, and the uploaded images they show.")).body;
}

/** One document with its uploaded images, or null where it shows none. */
export async function documentExport(images: Images, caller: CallerContext, document: Awaited<ReturnType<KnowledgeQueryService["getDocument"]>>) {
  const { documentId, sourceId, status, currentRevision: revision } = document;
  const path = `${exportName(revision.title, documentId)}.md`;
  const exported = toExport({ documentId, sourceId, path, status, revisionNo: revision.revisionNo }, revision);
  const zip = await archive(caller, images, [exported], "The current saved version and the uploaded images it shows.");
  return zip.images || exported.entry.imagesNotIncluded ? zip.body : null;
}

const toExport = (entry: ManifestEntry, revision: { title: string; markdown: string; metadata: Record<string, unknown> }): ExportDocument =>
  ({ entry, front: exportMarkdown({ ...revision, markdown: "" }), markdown: revision.markdown });

/**
 * The documents, then every image they show, once, then the list of both. Which images can be read is settled first, so
 * that the others keep their address. Each is judged again and read when it is its turn to be sent.
 */
async function archive(caller: CallerContext, images: Images, documents: readonly ExportDocument[], note: string) {
  const mentioned = documents.map(({ markdown }) => markdown.includes("![") ? markdown.match(UPLOAD_ID) ?? [] : []);
  const sizes = await images.sizes(caller, [...new Set(mentioned.flat())]);
  const packed = new Map<string, { path: string; bytes: number }>();
  const files: ExportFile[] = [];
  for (const [index, { entry, front, markdown }] of documents.entries()) {
    if (!mentioned[index].length) {
      files.push({ path: entry.path, content: front + markdown });
      continue;
    }
    // Reading a long text takes a while, so others have their turn between two of them.
    await setImmediate();
    const notIncluded = new Set<string>();
    const up = "../".repeat(entry.path.split("/").length - 1);
    const offline = replaceImageAddresses(markdown, address => {
      const id = imageAssetId(address) ?? "";
      const bytes = sizes.get(id);
      if (bytes !== undefined) {
        const path = `images/${id}.webp`;
        packed.set(id, { path, bytes });
        return up + path;
      }
      if (mentionsUpload(address)) notIncluded.add(address);
    });
    if (notIncluded.size) entry.imagesNotIncluded = [...notIncluded];
    files.push({ path: entry.path, content: front + offline });
  }
  for (const [id, { path, bytes }] of packed) files.push({ path, size: bytes, read: () => images.download(caller, id) });
  const manifest = { format: 2, documents: documents.map(({ entry }) => entry), images: [...packed.values()], note: `${note} ${NOTE}` };
  return { body: exportZip([...files, { path: "manifest.json", content: JSON.stringify(manifest, null, 2) }]), images: packed.size };
}
