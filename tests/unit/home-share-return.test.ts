import PersonalHomePage from "@/app/w/[workspaceId]/home/page";
import { beforeEach, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ authenticate: vi.fn() }));
vi.mock("@/server/composition", () => ({ applicationServices: () => ({ establishTrustedCaller: fixture.authenticate }) }));
vi.mock("next/navigation", () => ({ redirect: (destination: string) => { throw new Error(`redirect:${destination}`); } }));
import HomePage from "@/app/(personal)/page";

beforeEach(() => {
  fixture.authenticate.mockReset().mockResolvedValue({ caller: { personalWorkspaceOnly: "personal" }, personalWorkspace: { id: "personal" } });
});

it("continues to the shared document after authentication", async () => {
  await expect(HomePage({ searchParams: Promise.resolve({ returnTo: "/s/share-token/open" }) })).rejects.toThrow("redirect:/s/share-token/open");
});

it("continues to the shared page itself, to comment signed in", async () => {
  await expect(HomePage({ searchParams: Promise.resolve({ returnTo: "/s/share-token" }) })).rejects.toThrow("redirect:/s/share-token");
});

it("does not continue if authentication fails", async () => {
  fixture.authenticate.mockRejectedValue(new Error("not signed in"));
  await expect(HomePage({ searchParams: Promise.resolve({ returnTo: "/s/share-token/open" }) })).rejects.toThrow("not signed in");
});

it.each([undefined, "https://evil.test", "//evil.test", "/\\evil.test", "/s/../open", "/s/%2e%2e/open", "/s/token/open?returnTo=https://evil.test", "/w/other/home", "/s/token/", "/s/token/other", "/s/token?x=1", "/s//evil.test", "/s/", ["/s/token/open", "//evil.test"]])("falls back to the ordinary home for invalid continuation %j", async returnTo => {
  await expect(HomePage({ searchParams: Promise.resolve({ returnTo }) })).resolves.toMatchObject({ type: PersonalHomePage });
});

const documentId = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";

it.each([`/s/share-token?d=${documentId}`, `/s/share-token/open?d=${documentId}`])("continues to a document of a shared folder: %s", async returnTo => {
  await expect(HomePage({ searchParams: Promise.resolve({ returnTo }) })).rejects.toThrow(`redirect:${returnTo}`);
});

it.each(["/s/share-token?d=x", `/s/share-token?d=${documentId}&e=1`, `/s/share-token/d/${documentId}`, `/s/share-token?d=${documentId}#x`])("does not continue to a malformed folder document %j", async returnTo => {
  await expect(HomePage({ searchParams: Promise.resolve({ returnTo }) })).resolves.toMatchObject({ type: PersonalHomePage });
});

it("keeps the signed-in owner on Home when using scoped addresses", async () => {
  vi.stubEnv("KM_COMPACT_URLS_ENABLED", "shares");
  try {
    await expect(HomePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/w/personal/home");
  } finally {
    vi.unstubAllEnvs();
  }
});
