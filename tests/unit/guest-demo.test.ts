import { describe, expect, it } from "vitest";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { linkLookupKey } from "@/modules/knowledge/domain/link-graph";
import { connections } from "@/app/demo/connections";
import { LIFETIME, MAX_BYTES, MAX_DOCUMENTS, newWorkspace, noteError, restoreWorkspace } from "@/app/demo/workspace";

describe("guest workspace", () => {
  const now = Date.UTC(2026, 0, 1);

  it("isolates the sample and restores edits without renewing the 24 hour deadline", () => {
    const workspace = newWorkspace(now);
    workspace.notes[0].title = "Guest edit";
    expect(newWorkspace(now).notes[0].title).not.toBe("Guest edit");
    const stored = JSON.stringify(workspace);
    expect(restoreWorkspace(stored, now + LIFETIME - 1)).toEqual(workspace);
    expect(restoreWorkspace(stored, now + 24 * 3600 * 1000)).toBeNull();
    expect(restoreWorkspace(stored, now - 1)).toBeNull();
  });

  it("rejects corrupt, empty and oversized stored workspaces", () => {
    const workspace = newWorkspace(now);
    expect(restoreWorkspace("invalid", now)).toBeNull();
    for (const notes of [[], [null], [{}], Array(MAX_DOCUMENTS + 1).fill(workspace.notes[0])]) {
      expect(restoreWorkspace(JSON.stringify({ ...workspace, notes }), now)).toBeNull();
    }
  });

  it("measures Markdown in UTF-8 bytes and requires a title", () => {
    const note = newWorkspace(now).notes[0];
    expect(noteError({ ...note, title: " " })).toBeTruthy();
    expect(noteError({ ...note, body: "a".repeat(MAX_BYTES) })).toBeNull();
    expect(noteError({ ...note, body: "文".repeat(Math.ceil(MAX_BYTES / 3)) })).toBeTruthy();
  });

  it("lets visitors reach every sample note from the start page and follow a backlink home", () => {
    const { notes } = newWorkspace(now);
    const { links, backlinks } = connections(notes);
    const reachable = new Set([0]);
    for (const index of reachable) {
      for (const link of extractDocumentLinks(notes[index].body)) {
        const result = links[index][linkLookupKey(link.kind, link.target)];
        expect(result?.status, link.target).toBe("RESOLVED");
        if (result?.status === "RESOLVED") reachable.add(Number(result.basePath.slice("#doc-".length)));
      }
    }
    expect(reachable.size).toBe(notes.length);
    for (const [index, note] of notes.entries()) {
      expect(backlinks[index].size, note.title).toBeGreaterThan(0);
      expect(noteError(note)).toBeNull();
    }
  });

  it("keeps links in the demo and updates the graph and backlinks when a target changes", () => {
    const { notes } = newWorkspace(now);
    notes.push({ title: "New page", folder: "My notes", body: "[[Launch plan]] and [[Launch plan|another link]]" });
    const from = notes.length - 1;
    const to = notes.findIndex((note) => note.title === "Launch plan");
    const { graph, links, backlinks } = connections(notes);
    expect(graph.nodes.every((node) => node.href === `#doc-${node.id}`)).toBe(true);
    expect(graph.edges).toContainEqual({ from: String(from), to: String(to), count: 2 });
    expect(links[from]["WIKI:launch plan"]).toMatchObject({ basePath: `#doc-${to}` });
    expect(links[from]["WIKI:launch plan"]).not.toHaveProperty("documentId");
    expect(backlinks[to].has(from)).toBe(true);
    notes[to].title = "Revised plan";
    expect(connections(notes).backlinks[to].has(from)).toBe(false);
  });
});
