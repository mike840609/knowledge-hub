import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/server/share-read", () => ({ getShared: async () => ({ kind: "DOCUMENT", title: "Shared", metadata: {}, markdown: "Shared body", pageIcon: "📌", sharedByName: "Owner", updatedAt: "2026-10-13", expiresAt: "2026-10-20", revisionId: "revision" }) }));
vi.mock("@/components/knowledge/save-share-button", () => ({ SaveShareButton: () => null }));
vi.mock("@/components/knowledge/shared-review-panel", () => ({ SharedReviewPanel: ({ children, signInHref, brand, actions }: { children: React.ReactNode; signInHref: string; brand: React.ReactNode; actions: React.ReactNode }) => <div data-sign-in={signInHref}><div data-bar="">{brand}{actions}</div>{children}</div> }));
vi.mock("@/components/knowledge/markdown-renderer", () => ({ MarkdownRenderer: ({ afterTitle }: { afterTitle?: React.ReactNode }) => <>{afterTitle}</> }));
vi.mock("@/components/ui/timestamp", () => ({ Timestamp: () => null }));
import SharedDocumentPage from "@/app/s/[token]/page";

// An entry link by the name assistive technology reads, whatever spans and icons shorten what is shown.
const entryLinks = (html: string) => [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)].filter(link => ["Open in Knowledge Hub", "Get started"].includes(link[2].replace(/<[^>]+>/g, "")));

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

it("navigates both entry buttons to the company gateway with native links", async () => {
  vi.stubEnv("KM_PUBLIC_ORIGIN", "https://hub.example.com/");
  const html = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  const links = entryLinks(html);
  expect(links).toHaveLength(2);
  expect(links.map(link => link[1])).toEqual(["https://hub.example.com/?returnTo=%2Fs%2Fshare-token%2Fopen", "https://hub.example.com/?returnTo=%2Fs%2Fshare-token%2Fopen"]);
  expect(links.every(link => !link[0].includes("data-next"))).toBe(true);
});

it("keeps the document-opening flow when no company gateway is configured", async () => {
  vi.stubEnv("KM_PUBLIC_ORIGIN", "");
  const html = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  const links = entryLinks(html);
  expect(links.map(link => link[1])).toEqual(["/s/share-token/open", "/s/share-token/open"]);
});

it("signs a reader in to comment and brings them back to the shared page", async () => {
  vi.stubEnv("KM_PUBLIC_ORIGIN", "https://hub.example.com/");
  const html = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  expect(html).toContain('data-sign-in="https://hub.example.com/?returnTo=%2Fs%2Fshare-token"');
  vi.stubEnv("KM_PUBLIC_ORIGIN", "");
  const local = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  expect(local).toContain('data-sign-in="/?returnTo=%2Fs%2Fshare-token"');
});

it("returns to the linked discussion after signing in to reply, ignoring invalid or repeated ids", async () => {
  vi.stubEnv("KM_PUBLIC_ORIGIN", "https://hub.example.com/");
  const id = "0192f3a4-5b6c-7d8e-9f01-abcdef012345";
  for (const thread of [id, "invalid", [id, id]]) {
    const html = renderToStaticMarkup(await SharedDocumentPage({
      params: Promise.resolve({ token: "share-token" }),
      searchParams: Promise.resolve({ thread }),
    }));
    const open = thread === id ? `/s/share-token/open?thread=${id}` : "/s/share-token/open";
    expect(html).toContain(`href="https://hub.example.com/?returnTo=${encodeURIComponent(open)}"`);
    const target = thread === id ? `/s/share-token?thread=${id}` : "/s/share-token";
    expect(html).toContain(`data-sign-in="https://hub.example.com/?returnTo=${encodeURIComponent(target)}"`);
  }
});

it("puts the brand and both page actions in the pinned bar, ahead of the title", async () => {
  const html = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  const bar = html.match(/<div data-bar="">(.*?)<\/div>/)![1];
  expect(bar).toContain("Knowledge Hub");
  expect(bar.replace(/<[^>]+>/g, "")).toContain("Open in Knowledge Hub");
});

it("shows the document's page icon above the title", async () => {
  const html = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  const icon = html.indexOf("📌");
  expect(icon).toBeGreaterThan(-1);
  expect(icon).toBeLessThan(html.indexOf("<h1"));
});

it("says the link's expiry quietly, and with emphasis and how soon in its last three days", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-10T00:00:00Z"));
  const quiet = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  expect(quiet).toMatch(/<span>Link expires (?!.*\(in)/);
  vi.setSystemTime(new Date("2026-10-18T00:00:00Z"));
  const soon = renderToStaticMarkup(await SharedDocumentPage({ params: Promise.resolve({ token: "share-token" }) }));
  expect(soon).toContain('<span class="font-medium text-kh-warning">Link expires  (in 2 days)</span>');
});
