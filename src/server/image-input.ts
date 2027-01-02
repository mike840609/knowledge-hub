import { DomainError } from "@/shared/domain/errors";

const LONGEST_LIST = 10_000;

/** The named lists of ids in a JSON body. The services decide how many are too many, and what an id may be used for. */
export async function requestIds<Field extends string>(request: Request, ...fields: Field[]): Promise<Record<Field, string[]>> {
  const body: unknown = await request.json().catch(() => null);
  const ids = {} as Record<Field, string[]>;
  for (const field of fields) {
    const list = body && typeof body === "object" ? (body as Record<string, unknown>)[field] : undefined;
    if (!Array.isArray(list) || list.length > LONGEST_LIST || !list.every(id => typeof id === "string")) {
      throw new DomainError("INVALID_REQUEST", `Provide ${field} as a list of image ids.`);
    }
    ids[field] = list;
  }
  return ids;
}

/** The document or folder an image is for, as the address names it. */
export function imageDestination(request: Request, workspaceId: string) {
  const params = new URL(request.url).searchParams;
  return { workspaceId, documentId: params.get("documentId") ?? undefined, parentId: params.get("parentId") ?? undefined };
}
