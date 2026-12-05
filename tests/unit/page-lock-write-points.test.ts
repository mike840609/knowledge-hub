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

/** Each top-level function of a file, with its body (up to the next top-level function or the end of the file). */
function functionsOf(file: string): { name: string; body: string }[] {
  const source = readFileSync(file, "utf8");
  const starts = [...source.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)/gm)];
  return starts.map((match, index) => ({
    name: `${path.basename(file)}#${match[1]}`,
    body: source.slice(match.index, starts[index + 1]?.index),
  }));
}

/** A function that holds the document row lock, or changes the row of a document it read first. */
const writesDocumentRow = (body: string) =>
  /\.documents\.lockById\(/.test(body) ||
  (/\.documents\.findById\(/.test(body) && /\.documents\.(?:update\w*|setCurrentRevision)\(/.test(body));
const checksLock = (body: string) => /\bassertDocumentUnlocked\(/.test(body);

const ALLOWED: Record<string, string> = {
  // Reads the original to copy it; the copy starts unlocked.
  "duplicate-document.ts#duplicateDocumentInTransaction": "duplicate is allowed on a locked page",
  // Locking and unlocking are always open to an editor.
  "set-document-lock.ts#setDocumentLockInTransaction": "the lock itself",
  // An archived document is never locked (archive is refused while locked), so there is nothing to check.
  "set-document-lifecycle.ts#restoreDocumentInTransaction": "restore of an archived page",
};

describe("page lock write points", () => {
  const writers = filesUnder(path.join("src", "modules", "knowledge", "application")).flatMap(functionsOf).filter((fn) => writesDocumentRow(fn.body));

  it("finds the document-row writers this was written against", () => {
    expect(writers.map((fn) => fn.name).sort()).toEqual([
      "create-revision.ts#createRevisionInTransaction",
      "duplicate-document.ts#duplicateDocumentInTransaction",
      "set-document-icon.ts#setDocumentIconInTransaction",
      "set-document-lifecycle.ts#archiveDocumentInTransaction",
      "set-document-lifecycle.ts#restoreDocumentInTransaction",
      "set-document-lock.ts#setDocumentLockInTransaction",
      "tree-transaction.ts#assertNodeDocumentUnlocked",
    ]);
  });

  it("has every function that is not allowed check the lock", () => {
    const unchecked = writers.filter((fn) => !ALLOWED[fn.name] && !checksLock(fn.body)).map((fn) => fn.name);
    expect(unchecked).toEqual([]);
  });

  it("allows only functions that exist and write the row", () => {
    expect(Object.keys(ALLOWED).filter((name) => !writers.some((fn) => fn.name === name))).toEqual([]);
  });

  it("tells a checked writer from an unchecked one", () => {
    const unchecked = "async function f() {\n  const d = await r.documents.lockById(id);\n  await r.documents.updatePageIcon(id, null, a);\n}";
    const readThenUpdate = "async function g() {\n  const d = await r.documents.findById(id);\n  await r.documents.setCurrentRevision(id, rev, a);\n}";
    const checked = "async function h() {\n  const d = await r.documents.lockById(id);\n  assertDocumentUnlocked(d);\n}";
    const creates = "async function c() {\n  await r.documents.insertDraft(d);\n  await r.documents.setCurrentRevision(id, rev, a);\n}";
    expect([unchecked, readThenUpdate, checked, creates].map(writesDocumentRow)).toEqual([true, true, true, false]);
    expect([unchecked, readThenUpdate, checked].map(checksLock)).toEqual([false, false, true]);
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
