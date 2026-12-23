// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilterPanel } from "@/components/ui/filter-panel";

let root: Root;
let host: HTMLDivElement;
const details = () => host.querySelector("details")!;
const summary = () => host.querySelector("summary")!;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(
    <form onSubmit={(event) => event.preventDefault()}>
      <FilterPanel label="Path" group="f"><input name="path" /></FilterPanel>
      <button type="button">Elsewhere</button>
    </form>,
  ));
  await act(async () => summary().click());
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const press = (target: Element, key: string) =>
  act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

describe("FilterPanel", () => {
  it("opens from its button", () => {
    expect(details().open).toBe(true);
  });

  it("closes on Escape and gives focus back to its button", async () => {
    host.querySelector("input")!.focus();
    await press(host.querySelector("input")!, "Escape");
    expect(details().open).toBe(false);
    expect(document.activeElement).toBe(summary());
  });

  it("closes when the reader presses or tabs outside it, and not inside it", async () => {
    await act(async () => { host.querySelector("input")!.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(details().open).toBe(true);
    await act(async () => { host.querySelector("button")!.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    expect(details().open).toBe(false);
    await act(async () => summary().click());
    host.querySelector("input")!.focus();
    await act(async () => host.querySelector("button")!.focus());
    expect(details().open).toBe(false);
  });

  it("closes when Enter submits the form", async () => {
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(details().open).toBe(false);
    expect(document.activeElement).toBe(summary());
  });

  it("says in words that something in it is in force", () => {
    const text = (state?: string) => {
      const box = document.createElement("div");
      box.innerHTML = renderToStaticMarkup(<FilterPanel label="Path" group="f" state={state}>x</FilterPanel>);
      return box.querySelector("summary")!.textContent;
    };
    expect(text()).toBe("Path");
    expect(text("applied")).toBe("Path, applied");
  });

  // jsdom lays nothing out, so the boxes are given: a row ending at 744 and a panel that would end at 791.
  it("moves its panel back inside the row when its button is too near the end of it", async () => {
    await act(async () => summary().click());
    const panel = details().lastElementChild as HTMLElement;
    Object.defineProperty(details(), "offsetParent", { value: host });
    host.getBoundingClientRect = () => ({ right: 744 }) as DOMRect;
    panel.getBoundingClientRect = () => ({ right: 791 }) as DOMRect;
    await act(async () => { details().open = true; details().dispatchEvent(new Event("toggle")); });
    expect(panel.style.translate).toBe("-47px");
    panel.getBoundingClientRect = () => ({ right: 700 }) as DOMRect;
    await act(async () => { details().dispatchEvent(new Event("toggle")); });
    expect(panel.style.translate).toBe("");
  });
});
