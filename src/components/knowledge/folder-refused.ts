/** Refusals of a create that are about the folder it named, or the Source that folder is in. The default Source gives none. */
const FOLDER_CODES: ReadonlySet<string> = new Set(["INVALID_PARENT", "TREE_NODE_NOT_FOUND", "SOURCE_ARCHIVED", "SOURCE_MANAGED_READ_ONLY"]);

/** Whether asking again in that folder can only be refused again. */
export function folderRefused({ code }: { code: string }): boolean {
  return FOLDER_CODES.has(code);
}
