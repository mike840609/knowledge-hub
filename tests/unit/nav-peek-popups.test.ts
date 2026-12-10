// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { popupIsOpen } from "@/components/shell/use-nav-peek";

// PR #439 critique (2026-12-10): the block editor mounts its menus at rest, hidden, with role="menu". A popup that
// is not drawn is not where the reader went, so it must not hold the peek shut on every document page.
function add(html: string) {
  document.body.insertAdjacentHTML("beforeend", html);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("popupIsOpen", () => {
  it("is false with no popup in the page", () => {
    expect(popupIsOpen()).toBe(false);
  });

  it("is false for the editor's hidden block menus", () => {
    add('<div role="menu" class="kh-block-move-menu" hidden></div><div role="menu" hidden></div>');
    expect(popupIsOpen()).toBe(false);
  });

  it("is false for a menu inside a hidden container", () => {
    add('<div hidden><div role="menu"></div></div>');
    expect(popupIsOpen()).toBe(false);
  });

  it.each(["menu", "dialog", "alertdialog"])("is true for a drawn %s", (role) => {
    add(`<div role="${role}"></div>`);
    expect(popupIsOpen()).toBe(true);
  });

  it("is true when a drawn menu sits beside a hidden one", () => {
    add('<div role="menu" hidden></div><div role="menu"></div>');
    expect(popupIsOpen()).toBe(true);
  });
});
