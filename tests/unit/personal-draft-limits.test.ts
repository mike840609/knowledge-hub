import { expect, it } from "vitest";
import { PersonalService } from "@/modules/personal/application/personal-service";
import { parseCreateDocumentInput } from "@/server/authoring-input";

const userId = "0199f500-0000-7000-8000-0000000005a2";
const workspaceId = "0199f500-0000-7000-8000-0000000005a1";
const caller = { identity: { id: userId }, validatedExternalGroupIds: [] } as never;
const repositories = {
  workspaceMemberships: { find: async () => ({ membershipSource: "SYSTEM_PERSONAL", role: "OWNER" }) },
  workspaces: { findById: async () => ({ workspaceType: "PERSONAL", personalOwnerUserId: userId }) },
};
const uow = {
  run: async (work: (repositories: unknown) => unknown) => work(repositories),
  read: async (work: (repositories: unknown) => unknown) => work(repositories),
};

it("rejects the same 2M-CJK draft that publishing rejects", async () => {
  const service = new PersonalService({ put: async () => true } as never, {} as never, uow as never);
  const markdown = "中".repeat(2_000_000);
  await expect(service.put(caller, workspaceId, "draft:new", { title: "Draft", markdown, baseRevisionId: null }, 0))
    .rejects.toMatchObject({ code: "DRAFT_TOO_LARGE" });
  expect(() => parseCreateDocumentInput({ title: "Draft", markdown })).toThrow("Markdown is too large");
});
