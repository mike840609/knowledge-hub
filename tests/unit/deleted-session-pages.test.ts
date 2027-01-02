import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthRequiredError, AuthUnavailableError } from "@/modules/identity/domain/identity-session-errors";
import HomePage from "@/app/(personal)/page";
import WorkspaceLayout from "@/app/w/[workspaceId]/layout";
import { personalWorkspaceId } from "@/server/personal-routes";
import { helpWorkspaceId } from "@/server/help-read";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/server/composition", () => ({ applicationServices: () => ({ establishTrustedCaller: auth }) }));
vi.mock("@/server/knowledge-read", () => ({ getWorkspaceShellModel: auth, getWorkspaceKnowledgeSources: async () => [] }));
vi.mock("@/app/w/[workspaceId]/home/page", () => ({ default: () => null }));
vi.mock("@/components/shell/app-shell", () => ({ AppShell: () => null }));
vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error("redirect:" + href); } }));

beforeEach(() => { vi.stubEnv("KM_IDENTITY_PROVIDER", "google"); auth.mockRejectedValue(new AuthRequiredError()); });
afterEach(() => { vi.unstubAllEnvs(); auth.mockReset(); });

it.each([
  ["home", () => HomePage({ searchParams: Promise.resolve({}) })],
  ["compact pages", personalWorkspaceId],
  ["bookmarks", () => WorkspaceLayout({ params: Promise.resolve({ workspaceId: "previous" }), children: null })],
  ["guides", helpWorkspaceId],
] as const)("sends a stale Google cookie from %s back to sign-in", async (_, open) => {
  await expect(open()).rejects.toThrow("redirect:/login");
});

it("preserves provider outages and company authentication errors", async () => {
  auth.mockRejectedValueOnce(new AuthUnavailableError());
  await expect(personalWorkspaceId()).rejects.toBeInstanceOf(AuthUnavailableError);
  vi.stubEnv("KM_IDENTITY_PROVIDER", "company-sso");
  await expect(personalWorkspaceId()).rejects.toBeInstanceOf(AuthRequiredError);
});
