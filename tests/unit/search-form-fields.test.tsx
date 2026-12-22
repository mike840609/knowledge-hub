// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchForm } from "@/components/search/search-form";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: navigation.replace }) }));

const props = {
  workspaceId: "ws", q: "needle", scope: "workspace" as const,
  sourceId: "src-1", includeArchived: true,
  sources: [{ id: "src-1", name: "Runbooks" } as never],
  filters: { path: "docs/runbooks", from: "2026-01-01", to: "2026-02-01", sort: "newest" as const, offset: "480" },
};
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  navigation.replace.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const field = (name: string) => host.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) => act(async () => {
  field(name).value = value;
  field(name).dispatchEvent(new Event("input", { bubbles: true }));
});
const sent = () => new URLSearchParams(navigation.replace.mock.lastCall![0].split("?")[1]);

const base = props;

describe("search form fields", () => {
  // Catches server markup that needs JavaScript: a field left out of the form, or a filter panel forced open.
  it("submits every field as a plain GET, with every panel closed", () => {
    host.innerHTML = renderToStaticMarkup(<SearchForm {...props} />);
    expect([...host.querySelectorAll("details")].map((panel) => panel.open)).toEqual([false, false, false]);
    const form = host.querySelector("form")!;
    expect(form.getAttribute("action")).toBe("/w/ws/search");
    expect(form.method).toBe("get");
    expect(Object.fromEntries(new FormData(form))).toEqual({
      q: "needle", path: "docs/runbooks", from: "2026-01-01", to: "2026-02-01",
      sort: "newest", offset: "480", scope: "workspace", source: "src-1", archived: "1",
    });
    host.replaceChildren();
  });

  // Without a submit button a form with several text fields ignores Enter.
  it("keeps a submit button for Enter, out of sight and out of the tab order, and shows one without JavaScript", () => {
    host.innerHTML = renderToStaticMarkup(<SearchForm {...props} />);
    const button = host.querySelector<HTMLButtonElement>("form button[type=submit]")!;
    expect(button.className).toContain("sr-only");
    expect(button.tabIndex).toBe(-1);
    expect(host.querySelector("noscript")!.innerHTML).toContain("Search");
    host.replaceChildren();
  });

  it("says which panels hold a filter in force", () => {
    host.innerHTML = renderToStaticMarkup(<SearchForm {...props} filters={{ path: "docs" }} includeArchived={false} />);
    expect([...host.querySelectorAll("summary")].map((summary) => summary.textContent)).toEqual(["Updated", "Path, applied", "Display"]);
    host.innerHTML = renderToStaticMarkup(<SearchForm {...props} filters={{ to: "2026-02-01" }} />);
    expect([...host.querySelectorAll("summary")].map((summary) => summary.textContent)).toEqual(["Updated, applied", "Path", "Display, changed"]);
    host.replaceChildren();
  });

  it("offers a scope only where there is another one to choose", () => {
    const scope = (extra: Partial<Parameters<typeof SearchForm>[0]>) => {
      host.innerHTML = renderToStaticMarkup(<SearchForm {...props} {...extra} />);
      const found = host.querySelector('[name="scope"]') !== null;
      host.replaceChildren();
      return found;
    };
    expect(scope({})).toBe(true);
    expect(scope({ teamsEnabled: false })).toBe(false);
    expect(scope({ teamsEnabled: false, scope: "all" })).toBe(true);
  });

  it("keeps a panel open while its filter applies", async () => {
    await act(async () => root.render(<SearchForm {...props} />));
    const panel = field("path").closest("details")!;
    await act(async () => panel.querySelector("summary")!.click());
    await act(async () => root.render(<SearchForm {...props} filters={{ ...props.filters, path: "guides" }} />));
    expect(panel.open).toBe(true);
  });

  // Catches a removed filter coming back: the field kept its value and the next keystroke sent it again.
  it("empties a field whose filter was removed by a link", async () => {
    await act(async () => root.render(<SearchForm {...props} />));
    await type("path", "guides");
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(sent().get("path")).toBe("guides");
    await act(async () => root.render(<SearchForm {...props} filters={{ ...props.filters, path: "guides" }} />));
    await act(async () => root.render(
      <SearchForm {...props} q="other" sourceId={null} includeArchived={false} filters={{ offset: "480" }} />,
    ));
    expect(["q", "path", "from", "source", "sort"].map((name) => field(name).value)).toEqual(["other", "", "", "", "relevance"]);
    expect(field("archived").checked).toBe(false);
  });

  // Catches the opposite: an answer to an earlier keystroke overwriting what the reader has typed since.
  // Without team workspaces the form has no scope field, which the page still answers with.
  it.each([true, false])("never overwrites newer typing with a late answer to the reader's own search (teams: %s)", async (teamsEnabled) => {
    const props = { ...base, teamsEnabled };
    await act(async () => root.render(<SearchForm {...props} />));
    const form = host.querySelector("form")!;
    await type("q", "a");
    await act(async () => form.requestSubmit());
    await type("q", "ab");
    await act(async () => form.requestSubmit());
    await type("q", "abc");
    await act(async () => root.render(<SearchForm {...props} q="a" />));
    expect(field("q").value).toBe("abc");
    await act(async () => root.render(<SearchForm {...props} q="ab" />));
    expect(field("q").value).toBe("abc");
  });
});
