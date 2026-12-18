export const EXPORT_TOKEN_HEADER = "x-linkwell-export-token";
// ponytail: x-knowledge-hub-export-token kept for CLIs older than the Linkwell rename; drop with them.
export const LEGACY_EXPORT_TOKEN_HEADER = "x-knowledge-hub-export-token";

/** The new header wins; an empty or absent one falls back to the legacy header. */
export function readExportToken(headers: Headers): string | null {
  return headers.get(EXPORT_TOKEN_HEADER) || headers.get(LEGACY_EXPORT_TOKEN_HEADER);
}
