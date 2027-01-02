import { stringify } from "yaml";
export function exportMarkdown(input: { title: string; markdown: string; metadata: Record<string, unknown> }): string {
  return `---\n${stringify({ ...input.metadata, title: input.title })}---\n\n${input.markdown}`;
}
/**
 * The Agent Documents file as a pull returns it: exactly one newline after the closing fence, so
 * `parseGenericMarkdownText` hands the body back byte for byte (`exportMarkdown`'s blank line would
 * come back as a leading "\n"). Kept apart from `exportMarkdown`, which readers' exports rely on.
 */
export function documentMarkdownFile(input: { title: string; markdown: string; metadata: Record<string, unknown> }): string {
  return `---\n${stringify({ ...input.metadata, title: input.title })}---\n${input.markdown}`;
}
export function exportName(label: string, id: string): string {
  // A cut surrogate would encode as a different character in the ZIP name and manifest.
  const cleaned = label.normalize("NFC").replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "_").replace(/^\.+|[. ]+$/g, "")
    .slice(0, 60).replace(/[\ud800-\udbff]$/, "").replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i, "_$&");
  return `${cleaned || "Untitled"}-${id}`;
}
