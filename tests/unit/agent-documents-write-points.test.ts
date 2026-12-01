import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Agent Documents spec §4.5: the rules a pull relies on live in the shared revision writers. A new writer
 * that could reach a HUB_MANAGED Source without them would store a revision that no longer pulls or re-uploads.
 */
function filesUnder(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = path.join(root, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("revision writers and the Agent Documents rules", () => {
  const writers = filesUnder("src")
    .filter((file) => !file.includes(`${path.sep}infrastructure${path.sep}`))
    .filter((file) => /\.revisions\.insert(Many)?\(/.test(readFileSync(file, "utf8")));

  it("finds exactly the known writers", () => {
    expect(writers.map((file) => path.basename(file)).sort()).toEqual([
      "create-document.ts",
      "create-revision.ts",
      "source-knowledge-projection-service.ts",
    ]);
  });

  it("has the two Hub writers apply the rules; the folder-sync projection writes SOURCE_MANAGED only", () => {
    for (const file of writers) {
      const source = readFileSync(file, "utf8");
      if (path.basename(file) === "source-knowledge-projection-service.ts") {
        expect(source, file).not.toContain("applyAgentDocumentsRules");
        continue;
      }
      expect(source, file).toMatch(/sourceRole === "AGENT_DOCUMENTS"[^\n]*applyAgentDocumentsRules\(/);
    }
  });
});
