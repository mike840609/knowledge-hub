import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";

export function linkSignature(markdown: string) {
  return JSON.stringify(extractDocumentLinks(markdown).map(({ kind, target, fragment }) => [kind, target, fragment]));
}
