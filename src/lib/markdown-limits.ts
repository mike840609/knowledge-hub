// Vercel caps a Function request body at 4.5 MB. A save is a JSON body, so
// 3.5 MiB of Markdown leaves room for JSON escaping and the surrounding fields.
export const MAX_TITLE_LENGTH = 512;
export const MAX_MARKDOWN_BYTES = 3.5 * 1024 * 1024;
const encoder = new TextEncoder();

export function markdownBytes(markdown: string): number {
  return encoder.encode(markdown).byteLength;
}

export function markdownTooLarge(markdown: string): boolean {
  return markdownBytes(markdown) > MAX_MARKDOWN_BYTES;
}

export function formatBytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// An Agent Documents file travels as JSON in both directions (pull response, upload request), under Vercel's 4.5 MB.
// Measured as the UTF-8 bytes of JSON.stringify(documentMarkdownFile(revision)); YAML and JSON escaping can both grow it.
export const MAX_DOCUMENT_FILE_JSON_BYTES = 4 * 1024 * 1024;
