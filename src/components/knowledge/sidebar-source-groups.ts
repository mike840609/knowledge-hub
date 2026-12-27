import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";

export type SourceGroupKind = "notes" | "agent" | "synced";

type Classified = Pick<SourceView, "ownership" | "sourceRole">;

/** The group a Source belongs to: role first, then ownership, otherwise Notes. Never read from the name. */
export function sourceGroupKind(source: Classified): SourceGroupKind {
  if (source.sourceRole === "AGENT_DOCUMENTS") return "agent";
  return source.ownership === "SOURCE_MANAGED" ? "synced" : "notes";
}

/** The Hub's own default Source, "Notes" until somebody renames it: by its role, as the server finds it. */
export function isNotesSource(source: Pick<SourceView, "status" | "sourceRole">): boolean {
  return source.sourceRole === "NOTES" && source.status === "ACTIVE";
}

export const SOURCE_GROUP_HEADINGS: Record<SourceGroupKind, string | null> = {
  notes: null, // the section is already named Notes; a heading would repeat it
  agent: "Agent",
  synced: "Synced folders",
};

const ORDER: SourceGroupKind[] = ["notes", "agent", "synced"];

/** Groups in a fixed order; order inside a group is the input's. Empty groups are left out. */
export function groupSources<T>(items: T[], sourceOf: (item: T) => Classified): { kind: SourceGroupKind; heading: string | null; items: T[] }[] {
  return ORDER
    .map((kind) => ({ kind, heading: SOURCE_GROUP_HEADINGS[kind], items: items.filter((item) => sourceGroupKind(sourceOf(item)) === kind) }))
    .filter((group) => group.items.length > 0);
}
