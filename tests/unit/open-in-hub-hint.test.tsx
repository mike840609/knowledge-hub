import { urlCode } from "../fixtures/url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const navigation = vi.hoisted(() => ({ pathname: "/s/abc", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

import { OpenInHubHint } from "@/components/knowledge/open-in-hub-hint";

const DOCUMENT_ID = "0199f300-0000-7000-8000-0000000000aa";

function hintHref(): string | null {
  const html = renderToStaticMarkup(<OpenInHubHint />);
  return /href="([^"]*)"/.exec(html)?.[1]?.replaceAll("&amp;", "&") ?? null;
}

beforeEach(() => {
  navigation.pathname = "/s/abc";
  navigation.search = "";
});

describe("OpenInHubHint", () => {
  it("links a share page to its open route", () => {
    expect(hintHref()).toBe("/s/abc/open");
    expect(renderToStaticMarkup(<OpenInHubHint />)).toContain("If this was shared with you, open it in the Hub");
  });

  it("keeps the folder document a page names", () => {
    navigation.search = `d=${DOCUMENT_ID}`;
    expect(hintHref()).toBe(`/s/abc/open?d=${urlCode(DOCUMENT_ID)}`);
  });

  it("carries nothing else of the query", () => {
    navigation.search = "x=1";
    expect(hintHref()).toBe("/s/abc/open");
  });

  it("is not shown on the open route's own not-found, where it would link to itself", () => {
    navigation.pathname = "/s/abc/open";
    expect(renderToStaticMarkup(<OpenInHubHint />)).toBe("");
    navigation.search = `d=${DOCUMENT_ID}`;
    expect(renderToStaticMarkup(<OpenInHubHint />)).toBe("");
  });

  it("renders nothing outside a share path", () => {
    navigation.pathname = "/elsewhere";
    expect(renderToStaticMarkup(<OpenInHubHint />)).toBe("");
  });
});

it("preserves a named share's document and discussion using the short grant", () => {
  navigation.pathname = "/s/6f1c2c9e-4c5e-4b8a-9d2e-3a1b2c3d4e5f";
  navigation.search = `d=${DOCUMENT_ID}&thread=${DOCUMENT_ID}&other=1`;
  expect(hintHref()).toBe(`/s/bxwsnkxeS4qdLjobLD1OXw/open?d=${urlCode(DOCUMENT_ID)}&thread=${DOCUMENT_ID}`);
});

it.each(["d=", "d=junk", `d=${DOCUMENT_ID}&d=${DOCUMENT_ID}`, "d=bad&thread=" + DOCUMENT_ID])(
  "keeps the same neutral hint on malformed selections without choosing an article: %s",
  search => {
    navigation.search = search;
    expect(hintHref()).toBe("/s/abc/open?d=");
    expect(renderToStaticMarkup(<OpenInHubHint />)).toContain("If this was shared with you, open it in the Hub");
  },
);
