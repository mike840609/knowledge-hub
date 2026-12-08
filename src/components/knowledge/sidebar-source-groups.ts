import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";

export type SourceGroupKind = "notes" | "agent" | "synced";

type Classified = Pick<SourceView, "ownership" | "sourceRole">;

/** The group a Source belongs to: role first, then ownership, otherwise Notes. Never read from the name. */
export function sourceGroupKind(source: Classified): SourceGroupKind {
  if (source.sourceRole === "AGENT_DOCUMENTS") return "agent";
  return source.ownership === "SOURCE_MANAGED" ? "synced" : "notes";
}

/** The Hub's own default `Notes` Source: by name, and never the agent one (a renamed Agent Documents is not Notes). */
export function isNotesSource(source: Pick<SourceView, "sourceType" | "name" | "status" | "sourceRole">): boolean {
  return source.sourceType === "HUB" && source.name === "Notes" && source.status === "ACTIVE" && source.sourceRole !== "AGENT_DOCUMENTS";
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
