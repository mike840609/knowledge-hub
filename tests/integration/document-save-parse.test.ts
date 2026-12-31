import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Pool } from "mariadb";
import { databaseConfig } from "@/infrastructure/database/mariadb/config";
import { createDatabasePool } from "@/infrastructure/database/mariadb/pool";
import { MariaDbUnitOfWork } from "@/infrastructure/database/mariadb/transaction";
import { callerFromIdentity } from "@/modules/identity/domain/caller-context";
import { HubKnowledgeCommandServiceImpl } from "@/modules/knowledge/application/hub-knowledge-command-service";
import { KnowledgeQueryServiceImpl } from "@/modules/knowledge/application/knowledge-query-service";
import { extractDocumentLinks } from "@/modules/knowledge/domain/document-links";
import { ensureDefaultHubSource } from "@/modules/sources/application/ensure-default-hub-source";
import { PersonalWorkspaceService } from "@/modules/workspaces/application/personal-workspace-service";
import * as parser from "@/shared/markdown/parse";
import { uuidv7 } from "@/shared/ids/uuidv7";

const injected = vi.hoisted(() => ({ services: null as unknown }));
vi.mock("@/server/composition", () => ({ applicationServices: () => injected.services }));

import { PATCH } from "@/app/api/documents/[documentId]/route";

/**
 * List read batching design, "Writes": a save reads the new text for its headings and for its links. Parsing is most of
 * what a save costs, so both are read from one parse, and the one for the links is not made while the Source is locked.
 * The pictures a page shows are found in that parse too.
 */
let pool: Pool;
let hub: HubKnowledgeCommandServiceImpl;
let sourceId: string;
const identity = { id: uuidv7(), emp_id: `SAVE-${uuidv7()}`, name: "Writer", org_code: "SAVE" };
const caller = callerFromIdentity(identity);
const CHART = uuidv7();
beforeAll(async () => {
  pool = createDatabasePool(databaseConfig("test"));
  const unitOfWork = new MariaDbUnitOfWork(pool);
  await unitOfWork.run(r => r.users.upsertIdentity(identity));
  const { workspace } = await new PersonalWorkspaceService(unitOfWork).ensurePersonalWorkspace(identity.id);
  sourceId = await ensureDefaultHubSource(unitOfWork, caller, workspace.id);
  hub = new HubKnowledgeCommandServiceImpl(unitOfWork);
  injected.services = { establishTrustedCaller: async () => ({ caller }), hub, queries: new KnowledgeQueryServiceImpl(unitOfWork) };
});
afterAll(async () => { await pool.end(); });

const indexed = async (documentId: string) => (await pool.query<Array<{ link_kind: string; target_text: string; line_no: number }>>(
  "SELECT link_kind, target_text, line_no FROM knowledge_document_links WHERE document_id = ? ORDER BY ordinal", [documentId],
)).map(({ link_kind, target_text, line_no }) => [link_kind, target_text, Number(line_no)]);
const linksOf = (markdown: string) => extractDocumentLinks(markdown).map(({ kind, target, line }) => [kind, target, line]);

describe("autosaving a page", () => {
  it.each([
    ["a page with headings and links", (n: number) => `# Plan ${n}\n\nSee [[Weekly note ${n}]] and [notes](./notes-${n}.md).\n\n## Next\n\n[[Other]]`],
    ["a page with pictures", (n: number) => `# Plan ${n}\n\n![Chart](/api/assets/${CHART}) beside [[Weekly note ${n}]] and [notes](./notes-${n}.md).\n\n## Next`],
    // The links are read from a tree whose HTML has been put together, which the headings must not see and the next reader must not find.
    ["a page with a toggle list", (n: number) => `# Plan ${n}\n\n<details><summary>More <a href="./inside-${n}.md">inside</a></summary>\n\n[[Kept ${n}]]\n\n</details>\n\n## Next`],
  ])("parses %s once", async (_name, text) => {
    const { documentId, revisionId } = await hub.createDocument(caller, { sourceId, parentId: null, title: "Plan", markdown: text(0), metadata: {} });
    let expectedCurrentRevisionId = revisionId;
    const save = async (n: number) => {
      const body = { title: "Plan", markdown: text(n), autosave: true, expectedCurrentRevisionId };
      const response = await PATCH(new Request("http://hub.test/api", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ documentId }) });
      expect(response.status).toBe(200);
      const saved = await response.json() as { revisionId: string; headingAliases?: [string, string][] };
      expectedCurrentRevisionId = saved.revisionId;
      return saved;
    };
    await save(1);
    const parse = vi.spyOn(parser, "parseMarkdown");
    const saved = await save(2);
    expect(parse.mock.calls.map(([markdown]) => markdown)).toEqual([text(2)]);
    expect(saved.headingAliases).toEqual([["plan-0", "plan-2"], ["plan-1", "plan-2"]]);
    expect(await indexed(documentId)).toEqual(linksOf(text(2)));
    expect(linksOf(text(2)).length).toBeGreaterThan(1);
  });
});
