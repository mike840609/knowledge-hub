import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DocumentSkeleton } from "@/components/knowledge/knowledge-skeletons";
import { urlId } from "@/shared/ids/url-id";

const route = vi.hoisted(() => ({ pathname: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

const sourceId = "f81d4fae-7dec-41d0-a765-00a0c91e6bf0";
const documentId = "f81d4fae-7dec-41d0-a765-00a0c91e6bf1";

it("offers the same Markdown file on a document's compact and scoped addresses", () => {
  for (const pathname of [`/d/${urlId(documentId)}`, `/w/ws/knowledge/${sourceId}/${documentId}`]) {
    route.pathname = pathname;
    const html = renderToStaticMarkup(<DocumentSkeleton />);
    expect(html).toContain(`href="/api/documents/${documentId}/export"`);
    expect(html).toContain("Download latest Markdown");
  }
});

it("never presents a draft, source or malformed code as a document download", () => {
  for (const pathname of [`/drafts/${urlId(documentId)}`, `/w/ws/knowledge/drafts/${sourceId}/${documentId}`, `/w/ws/knowledge/${sourceId}`, "/d/not-a-code"]) {
    route.pathname = pathname;
    const html = renderToStaticMarkup(<DocumentSkeleton />);
    expect(html).toContain("JavaScript is off");
    expect(html).not.toContain("/export");
  }
});
