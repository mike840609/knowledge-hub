import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ReaderLink } from "@/components/knowledge/reader-link";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) =>
    <a href={href} data-client-navigation="">{children}</a>,
}));

it.each([
  "/s/bxwsnkxeS4qdLjobLD1OXw?thread=discussion",
  "/s/6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f/open",
  "/w/old/shares/bxwsnkxeS4qdLjobLD1OXw",
  "/shares/bxwsnkxeS4qdLjobLD1OXw?d=AZLzpFtsfY6fASNFZ4mrzQ",
])("uses a full document navigation to install the reader policy for %s", href => {
  const html = renderToStaticMarkup(<ReaderLink href={href} prefetch={false}>Open</ReaderLink>);
  expect(html).toBe(`<a href="${href}">Open</a>`);
});

it.each(["/shares?tab=saved", "/d/AZLzpFtsfY6fASNFZ4mrzQ", "/w/old/knowledge/source/doc"])(
  "keeps client navigation on regular pages such as %s", href => {
    expect(renderToStaticMarkup(<ReaderLink href={href}>Open</ReaderLink>)).toContain("data-client-navigation");
  },
);
