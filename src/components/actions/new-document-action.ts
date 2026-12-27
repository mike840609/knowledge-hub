import type { Action, ActionId } from "./action-registry";

/** The palette's last row for a search that found no document. Not in the registry: its name is the query. */
export const NEW_DOCUMENT_ID: ActionId = "create.named-document";

/** Creates a document called `title` where the palette's own "Create document" goes; null where that is not offered. */
export function newDocumentAction(actions: readonly Action[], title: string): Action | null {
  const create = actions.find((action) => action.id === "create.document");
  if (!create || create.effect.kind !== "navigate" || !title) return null;
  const [path, query] = create.effect.href.split("?");
  const parameters = new URLSearchParams({ title });
  for (const [key, value] of new URLSearchParams(query)) parameters.set(key, value);
  return { ...create, id: NEW_DOCUMENT_ID, label: `Create document “${title}”`, effect: { kind: "navigate", href: `${path}?${parameters.toString()}` } };
}
