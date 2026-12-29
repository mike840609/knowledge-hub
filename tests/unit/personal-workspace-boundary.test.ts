import { afterEach, expect, it, vi } from "vitest";
import { urlMode } from "@/lib/hub-paths";
import { evaluatePersonalCapabilities, evaluateWorkspaceCapabilities } from "@/modules/workspaces/application/workspace-authorization";

afterEach(() => vi.unstubAllEnvs());

it("ignores retired deployment settings", () => {
  vi.stubEnv("KM_TEAM_WORKSPACES_ENABLED", "true");
  vi.stubEnv("KM_COMPACT_URLS_ENABLED", "true");
  expect(urlMode()).toBe("personal");
});

it.each([
  ["TEAM", null, "DIRECT", "OWNER", false],
  ["TEAM", null, "SYSTEM_PERSONAL", "OWNER", false],
  ["PERSONAL", "someone-else", "SYSTEM_PERSONAL", "OWNER", false],
  ["PERSONAL", "me", null, null, false],
  ["PERSONAL", "me", "DIRECT", "OWNER", false],
  ["PERSONAL", "me", "SYSTEM_PERSONAL", "EDITOR", false],
  ["PERSONAL", "me", "SYSTEM_PERSONAL", "OWNER", true],
])("checks %s ownership (%s) and membership (%s %s)", async (workspaceType, personalOwnerUserId, membershipSource, role, allowed) => {
  const workspace = { id: "space", workspaceType, personalOwnerUserId } as NonNullable<Parameters<typeof evaluatePersonalCapabilities>[2]>;
  const findForAccess = vi.fn().mockResolvedValue({ workspace, role, membershipSource });
  const repositories = { workspaces: { findForAccess } };
  const caller = { identity: { id: "me" } } as Parameters<typeof evaluateWorkspaceCapabilities>[1];
  const capabilities = await evaluateWorkspaceCapabilities(repositories, caller, "space");
  expect(findForAccess).toHaveBeenCalledExactlyOnceWith("me", { workspaceId: "space" });
  const locked = await evaluatePersonalCapabilities({ find: vi.fn().mockResolvedValue({ role, membershipSource }) }, caller, workspace);
  expect(capabilities).toEqual(locked);
  expect(capabilities.has("document.read")).toBe(allowed);
  expect(capabilities.has("document.write")).toBe(allowed);
});

it("does not consult storage for another workspace on a scoped request", async () => {
  const find = vi.fn();
  const repositories = { workspaces: { findForAccess: find } };
  const caller = { identity: { id: "me" }, personalWorkspaceOnly: "mine" } as Parameters<typeof evaluateWorkspaceCapabilities>[1];
  expect(await evaluateWorkspaceCapabilities(repositories, caller, "other")).toEqual(new Set());
  expect(find).not.toHaveBeenCalled();
});
