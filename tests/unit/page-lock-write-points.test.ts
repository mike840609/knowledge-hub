import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertDocumentUnlocked, isDocumentLocked } from "@/modules/knowledge/domain/document-lock";
import { DocumentLockedError } from "@/modules/knowledge/domain/errors";
import { toWorkspaceErrorResponse } from "@/server/http-error-response";
import { transientSaveFailure, GovernanceRequestError } from "@/components/workspaces/governance-error";
import { parseLockInput } from "@/server/authoring-input";

/**
 * Page lock design, "What a lock blocks": every Knowledge write that takes a document's row lock checks the page
 * lock on that row, so a new write path cannot forget it. The allowed ones are named here with their reason.
 */
function filesUnder(root: string): string[] {
  return readdirSync(root).flatMap((name) => {
    const full = path.join(root, name);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const ALLOWED: Record<string, string> = {
  // Reads the original to copy it; the copy starts unlocked.
  "duplicate-document.ts": "duplicate is allowed on a locked page",
  // Locking and unlocking are always open to an editor.
  "set-document-lock.ts": "the lock itself",
};

describe("page lock write points", () => {
  const application = filesUnder(path.join("src", "modules", "knowledge", "application"));
  const lockers = application.filter((file) => /\.documents\.lockById\(/.test(readFileSync(file, "utf8")));

  it("finds the document-row writers this was written against", () => {
    expect(lockers.map((file) => path.basename(file)).sort()).toEqual([
      "create-revision.ts",
      "duplicate-document.ts",
      "set-document-icon.ts",
      "set-document-lifecycle.ts",
      "set-document-lock.ts",
      "tree-transaction.ts",
    ]);
  });

  it("has every one that is not allowed check the lock", () => {
    for (const file of lockers) {
      if (ALLOWED[path.basename(file)]) continue;
      expect(readFileSync(file, "utf8"), file).toMatch(/assertDocumentUnlocked\(|if \(isDocumentLocked\(document\)\) throw new DocumentLockedError\(\)/);
    }
  });

  it("checks a document node's own move and reorder", () => {
    for (const name of ["move-tree-node.ts", "reorder-tree-node.ts"]) {
      const source = readFileSync(path.join("src", "modules", "knowledge", "application", "internal", name), "utf8");
      expect(source, name).toMatch(/await assertNodeDocumentUnlocked\(repositories, node\)/);
    }
  });

  it("archives only an unlocked page, and restores without asking (an archived page is never locked)", () => {
    const source = readFileSync(path.join("src", "modules", "knowledge", "application", "internal", "set-document-lifecycle.ts"), "utf8");
    expect(source.match(/assertDocumentUnlocked\(/g)).toHaveLength(1);
    expect(source.indexOf("assertDocumentUnlocked(")).toBeLessThan(source.indexOf("export async function restoreDocumentInTransaction"));
  });
});

describe("the page lock rule", () => {
  it("is locked exactly when it has a lock time", () => {
    expect(isDocumentLocked({ lockedAt: null })).toBe(false);
    expect(isDocumentLocked({})).toBe(false);
    expect(isDocumentLocked({ lockedAt: new Date() })).toBe(true);
    expect(() => assertDocumentUnlocked({ lockedAt: null })).not.toThrow();
    expect(() => assertDocumentUnlocked({ lockedAt: new Date() })).toThrow(DocumentLockedError);
  });

  it("refuses with 409 DOCUMENT_LOCKED in the repo's error body", () => {
    expect(toWorkspaceErrorResponse(new DocumentLockedError())).toEqual({
      status: 409,
      body: { error: { code: "DOCUMENT_LOCKED", message: "This page is locked. Unlock it to make changes." } },
    });
  });

  it("is not a failure an autosave retries on its own", () => {
    expect(transientSaveFailure(new GovernanceRequestError({ code: "DOCUMENT_LOCKED", message: "locked" }, 409))).toBe(false);
  });

  it("takes exactly a boolean `locked` on the lock route", () => {
    expect(parseLockInput({ locked: true })).toBe(true);
    expect(parseLockInput({ locked: false })).toBe(false);
    for (const body of [null, [], {}, { locked: "true" }, { locked: 1 }, { locked: true, lockedBy: "someone" }]) {
      expect(() => parseLockInput(body), JSON.stringify(body)).toThrow(/locked|JSON object/);
    }
  });
});
