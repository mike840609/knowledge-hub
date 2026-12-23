// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useTabTitle } from "@/components/knowledge/use-tab-title";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The tab names the document page (docs/superpowers/specs/2026-11-20-links-and-paste-design.md §2), even when the
 * framework commits its own `<title>` after the page has mounted: Next streams the root layout's metadata, and React
 * writes it into the first `<title>` it finds, or puts a new one in front (`mountHoistable`).
 */
function Tab({ name }: { name: string }) {
  useTabTitle(name);
  return null;
}

let root: Root | null = null;
const render = (name: string) => act(() => (root ??= createRoot(document.body.appendChild(document.createElement("div")))).render(<Tab name={name} />));
const unmount = () => act(() => { root?.unmount(); root = null; });
const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 0)));
/** What React does to the first `<title>` when the metadata's `<title>` commits after the page. */
const frameworkRewrites = (text: string) => { document.querySelector("title")!.textContent = text; };
/** What React does when that `<title>` is a new element: it goes in front of the head's first one. */
const frameworkInsertsInFront = (text: string) => {
  const element = document.createElement("title");
  element.textContent = text;
  document.head.insertBefore(element, document.head.querySelector("title"));
};

beforeEach(() => { document.head.innerHTML = "<title>Knowledge Hub</title>"; });
afterEach(async () => { await unmount(); document.head.innerHTML = ""; document.body.innerHTML = ""; });

it("names the tab after the page when it opens", async () => {
  await render("Meeting notes");
  expect(document.title).toBe("Meeting notes · Knowledge Hub");
});

it("keeps the name when the framework rewrites the title after the page opened", async () => {
  await render("Meeting notes");
  frameworkRewrites("Knowledge Hub");
  await settle();
  expect(document.title).toBe("Meeting notes · Knowledge Hub");
});

it("keeps the name when the framework puts a new title in front", async () => {
  await render("Meeting notes");
  frameworkInsertsInFront("Knowledge Hub");
  await settle();
  expect(document.title).toBe("Meeting notes · Knowledge Hub");
});

it("keeps the name when the title the framework rewrites was streamed into the body", async () => {
  // A `<title>` the server sends after the head has gone out lands where the stream is, in the body.
  document.head.innerHTML = "";
  document.body.innerHTML = "<div hidden><title>Knowledge Hub</title></div>";
  await render("Meeting notes");
  frameworkRewrites("Knowledge Hub");
  await settle();
  expect(document.title).toBe("Meeting notes · Knowledge Hub");
});

it("takes the app's name from a title that arrives after the page opened", async () => {
  document.head.innerHTML = "";
  await render("Meeting notes");
  frameworkInsertsInFront("Knowledge Hub");
  await settle();
  expect(document.title).toBe("Meeting notes · Knowledge Hub");
  await unmount();
  expect(document.title).toBe("Knowledge Hub");
});

it("follows the name as it changes", async () => {
  await render("Meeting notes");
  await render("Meeting notes, revised");
  expect(document.title).toBe("Meeting notes, revised · Knowledge Hub");
});

it("gives the tab back to the app's name when the page is left, and lets go of it", async () => {
  await render("Meeting notes");
  await unmount();
  expect(document.title).toBe("Knowledge Hub");
  frameworkRewrites("Graph · Knowledge Hub");
  await settle();
  expect(document.title).toBe("Graph · Knowledge Hub");
});
