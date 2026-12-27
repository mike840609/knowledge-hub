import { describe, expect, it } from "vitest";
import { groupSources, isNotesSource, sourceGroupKind } from "@/components/knowledge/sidebar-source-groups";
import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";

let n = 0;
const src = (over: Partial<SourceView>): SourceView => ({
  id: `s${++n}`, workspaceId: "w", name: "X", sourceType: "HUB", status: "ACTIVE", ownership: "HUB_MANAGED", sourceRole: null, syncVersion: 0, ...over,
});
const notes = src({ name: "Notes", sourceRole: "NOTES" });
const agent = src({ name: "Agent Documents", sourceRole: "AGENT_DOCUMENTS" });
const synced = src({ name: "Sample wiki", sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED" });
const groups = (list: SourceView[]) => groupSources(list, (s) => s).map((g) => [g.kind, g.heading, g.items.map((s) => s.name)]);

describe("sidebar source groups", () => {
  it("classifies by role, then ownership, otherwise Notes", () => {
    expect(sourceGroupKind(notes)).toBe("notes");
    expect(sourceGroupKind(agent)).toBe("agent");
    expect(sourceGroupKind(synced)).toBe("synced");
    // a role wins over ownership; a missing role field (older payloads) is not the agent Source
    expect(sourceGroupKind({ ownership: "SOURCE_MANAGED", sourceRole: "AGENT_DOCUMENTS" })).toBe("agent");
    expect(sourceGroupKind({ ownership: "HUB_MANAGED" })).toBe("notes");
  });

  it("orders Notes, Agent, Synced whatever the input order, and keeps the order inside a group", () => {
    const other = src({ name: "Team wiki" });
    expect(groups([synced, other, agent, notes])).toEqual([
      ["notes", null, ["Team wiki", "Notes"]],
      ["agent", "Agent", ["Agent Documents"]],
      ["synced", "Synced folders", ["Sample wiki"]],
    ]);
  });

  it("leaves out empty groups, and gives the Notes group no heading", () => {
    expect(groups([notes])).toEqual([["notes", null, ["Notes"]]]);
    expect(groups([])).toEqual([]);
    expect(groups([synced])).toEqual([["synced", "Synced folders", ["Sample wiki"]]]);
  });

  it("does not follow a rename: Agent Documents named Notes stays Agent and is not the Notes Source", () => {
    const renamed = src({ name: "Notes", sourceRole: "AGENT_DOCUMENTS" });
    expect(sourceGroupKind(renamed)).toBe("agent");
    expect(isNotesSource(renamed)).toBe(false);
    expect(isNotesSource(notes)).toBe(true);
    expect(isNotesSource(src({ name: "My notes", sourceRole: "NOTES" }))).toBe(true);
    expect(isNotesSource(src({ name: "Notes" }))).toBe(false);
    // and a Hub Source merely called "Agent Documents" is an ordinary Source
    expect(sourceGroupKind(src({ name: "Agent Documents" }))).toBe("notes");
    expect(isNotesSource(src({ name: "Notes", sourceRole: "NOTES", status: "ARCHIVED" }))).toBe(false);
  });

  it("never adds, drops or duplicates a Source", () => {
    const kinds = [notes, agent, synced, src({}), src({ sourceType: "FOLDER_SYNC", ownership: "SOURCE_MANAGED" }), src({ status: "ARCHIVED" })];
    for (let seed = 1; seed <= 200; seed++) {
      let x = seed;
      const list = Array.from({ length: seed % 9 }, () => kinds[(x = (x * 1103515245 + 12345) % 2147483648) % kinds.length]);
      const out = groupSources(list, (s) => s).flatMap((g) => g.items);
      expect(out.map((s) => s.id).sort()).toEqual(list.map((s) => s.id).sort());
    }
  });
});
