// @vitest-environment jsdom
import { act, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BottomSheet, SheetMenu, SheetMenuItem } from "@/components/ui/bottom-sheet";

let root: Root;
let container: HTMLDivElement;
const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("visualViewport", Object.assign(viewport, { height: 800, offsetTop: 0 }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const press = (key: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

function Example({ onRun = () => {}, children }: { onRun?: (label: string) => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={trigger} onClick={() => setOpen(true)}>Open</button>
    <BottomSheet open={open} onOpenChange={setOpen} title="Image actions" finalFocus={trigger}>
      {children ?? <SheetMenu aria-label="Image actions">
        {["Move left", "Move right", "Remove"].map(label => <SheetMenuItem key={label} onClick={() => { onRun(label); setOpen(false); }}>{label}</SheetMenuItem>)}
      </SheetMenu>}
    </BottomSheet>
  </>;
}
async function opened(node: ReactNode) {
  await act(async () => root.render(node));
  const trigger = container.querySelector("button")!;
  trigger.focus();
  await act(async () => trigger.click());
  await settle();
  Object.defineProperty(sheet()!, "offsetHeight", { configurable: true, value: 400 });
  return trigger;
}

/** One finger down at a point, through the others, and up. Says whether the page was kept from scrolling along. */
async function swipe(on: Element, ...points: [number, number][]) {
  const touch = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, identifier: 1, target: on });
  const fire = (type: string, touches: object[]) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches });
    on.dispatchEvent(event);
    return event.defaultPrevented;
  };
  let kept = false;
  await act(async () => {
    fire("touchstart", [touch(points[0])]);
    for (const point of points.slice(1)) kept = fire("touchmove", [touch(point)]);
    fire("touchend", []);
  });
  await settle();
  return kept;
}

describe("a menu in a sheet", () => {
  it("is a named dialog whose rows run and are walked with the arrow keys", async () => {
    const run = vi.fn();
    const trigger = await opened(<Example onRun={run} />);
    expect(sheet()!.querySelector("h2")!.textContent).toBe("Image actions");
    expect(document.getElementById(sheet()!.getAttribute("aria-labelledby")!)!.textContent).toBe("Image actions");
    expect(rows().map(row => row.textContent)).toEqual(["Move left", "Move right", "Remove"]);
    expect(document.activeElement).toBe(rows()[0]);
    const walked = [];
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp", "Home", "End"]) { await press(key); walked.push(document.activeElement!.textContent); }
    expect(walked).toEqual(["Move right", "Remove", "Move left", "Remove", "Move right", "Move left", "Remove"]);
    await act(async () => rows()[1].click());
    await settle();
    expect(run.mock.calls).toEqual([["Move right"]]);
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on Escape and by its button, and gives the focus back", async () => {
    const trigger = await opened(<Example />);
    await press("Escape");
    await settle();
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await act(async () => trigger.click());
    await settle();
    await act(async () => sheet()!.querySelector<HTMLElement>('[aria-label="Close dialog"]')!.click());
    await settle();
    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("a swipe", () => {
  it("down by 80px closes it", async () => {
    await opened(<Example />);
    expect(await swipe(rows()[0], [100, 500], [102, 520], [105, 580])).toBe(true);
    expect(sheet()).toBeNull();
  });

  it("that is short, sideways or upward leaves it", async () => {
    await opened(<Example />);
    expect(await swipe(rows()[0], [100, 500], [102, 520], [105, 579])).toBe(true);
    expect(sheet()).not.toBeNull();
    expect(sheet()!.style.transform).toBe("");
    expect(await swipe(rows()[0], [100, 500], [130, 510], [130, 700])).toBe(false);
    expect(await swipe(rows()[0], [100, 500], [100, 480], [100, 700])).toBe(false);
    expect(sheet()).not.toBeNull();
  });

  it("on a field, or on rows that are scrolled, belongs to them", async () => {
    await opened(<Example><input aria-label="Alt text" /></Example>);
    expect(await swipe(sheet()!.querySelector("input")!, [100, 500], [100, 530], [100, 700])).toBe(false);
    expect(sheet()).not.toBeNull();
    await press("Escape");
    await settle();
    await opened(<Example />);
    const scroller = rows()[0].closest<HTMLElement>(".overflow-y-auto")!;
    scroller.scrollTop = 30;
    expect(await swipe(rows()[0], [100, 500], [100, 530], [100, 700])).toBe(false);
    expect(sheet()).not.toBeNull();
  });

  it("with two fingers, or one that is interrupted, puts it back", async () => {
    await opened(<Example />);
    const row = rows()[0];
    const fire = (type: string, ...touches: object[]) => act(async () => { row.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches })); });
    await fire("touchstart", { clientX: 100, clientY: 500 });
    await fire("touchmove", { clientX: 100, clientY: 650 });
    expect(sheet()!.style.transform).toBe("translateY(150px)");
    await fire("touchcancel");
    await settle();
    expect(sheet()!.style.transform).toBe("");
    await fire("touchstart", { clientX: 100, clientY: 500 }, { clientX: 200, clientY: 500 });
    await fire("touchmove", { clientX: 100, clientY: 650 }, { clientX: 200, clientY: 650 });
    expect(sheet()!.style.transform).toBe("");
  });
});

it("stands on the visual viewport, above an on-screen keyboard", async () => {
  await opened(<Example />);
  const stands = () => ["--kh-sheet-floor", "--kh-sheet-room"].map(name => sheet()!.style.getPropertyValue(name));
  expect(stands()).toEqual(["800px", "800px"]);
  Object.assign(viewport, { height: 420, offsetTop: 60 });
  viewport.dispatchEvent(new Event("resize"));
  expect(stands()).toEqual(["480px", "420px"]);
  Object.assign(viewport, { offsetTop: 20 });
  viewport.dispatchEvent(new Event("scroll"));
  expect(stands()).toEqual(["440px", "420px"]);
});
