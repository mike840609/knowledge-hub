// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { NavWidthHandle } from "@/components/shell/nav-width-handle";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let unmount: () => Promise<void>;
const handle = () => host.querySelector<HTMLElement>('[role="separator"]')!;
const drawn = () => document.documentElement.style.getPropertyValue("--kh-nav-width");
const press = (key: string, more: KeyboardEventInit = {}) => act(async () => { handle().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })); });

async function mount() {
  host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<NavWidthHandle navId="nav" />));
  unmount = async () => { await act(async () => root.unmount()); host.remove(); };
}

/** jsdom has no pointer capture; the handle has it from the press to the release. */
let captured: number | null = null;
beforeEach(() => {
  Element.prototype.setPointerCapture = function (id) { captured = id; };
  Element.prototype.hasPointerCapture = (id) => captured === id;
  window.localStorage.clear();
  document.documentElement.removeAttribute("style");
});
afterEach(async () => { await unmount(); });

function send(type: string, clientX: number, more: PointerEventInit = {}) {
  const event = new MouseEvent(type, { clientX, bubbles: true, ...more });
  Object.defineProperty(event, "pointerId", { value: 1 });
  handle().dispatchEvent(event);
}
const pointer = (type: string, clientX: number, more?: PointerEventInit) => act(async () => send(type, clientX, more));
const release = async (clientX: number) => { await pointer("pointerup", clientX); captured = null; await pointer("lostpointercapture", clientX); };

it("is a separator that says how wide the sidebar is, and what it stands beside", async () => {
  await mount();
  expect(handle().getAttribute("aria-label")).toBe("Sidebar width");
  expect(handle().getAttribute("aria-orientation")).toBe("vertical");
  expect(handle().getAttribute("aria-controls")).toBe("nav");
  expect(["min", "now", "max"].map((name) => handle().getAttribute(`aria-value${name}`))).toEqual(["240", "272", "480"]);
  expect(handle().tabIndex).toBe(0);
});

it("moves by the arrow keys, to either end, and back to its usual width", async () => {
  await mount();
  await press("ArrowRight");
  expect(handle().getAttribute("aria-valuenow")).toBe("288");
  expect(drawn()).toBe("288px");
  expect(window.localStorage.getItem("kh:nav-width")).toBe("288");
  await press("End");
  await press("ArrowRight");
  expect(drawn()).toBe("480px");
  await press("Home");
  await press("ArrowLeft");
  expect(drawn()).toBe("240px");
  await press("Enter");
  expect(drawn()).toBe("272px");
  // A key held with another is somebody else's.
  await press("ArrowRight", { altKey: true });
  expect(drawn()).toBe("272px");
});

it("follows the pointer from where it was taken hold of, within its limits, and is kept when let go", async () => {
  await mount();
  await pointer("pointerdown", 275);
  await pointer("pointermove", 375);
  expect(drawn()).toBe("372px");
  expect(window.localStorage.getItem("kh:nav-width")).not.toBe("372");
  await pointer("pointermove", 2000);
  expect(drawn()).toBe("480px");
  await pointer("pointermove", 0);
  expect(drawn()).toBe("240px");
  await pointer("pointermove", 303);
  await release(303);
  expect(drawn()).toBe("300px");
  expect(window.localStorage.getItem("kh:nav-width")).toBe("300");
  // Let go of, the pointer is only passing.
  await pointer("pointermove", 400);
  expect(drawn()).toBe("300px");
  await act(async () => { handle().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); });
  expect(drawn()).toBe("272px");
});

it("is kept the moment it is let go of, not when the page is next drawn: the reader may leave in between", async () => {
  await mount();
  await pointer("pointerdown", 275);
  await act(async () => {
    send("pointermove", 375);
    send("lostpointercapture", 375);
    expect(window.localStorage.getItem("kh:nav-width")).toBe("372");
  });
  expect(drawn()).toBe("372px");
});

it("only the first button takes hold of it", async () => {
  await mount();
  await pointer("pointerdown", 275, { button: 2 });
  await pointer("pointermove", 375);
  expect(handle().getAttribute("aria-valuenow")).toBe("272");
});

it("starts from what this browser kept, and not from what makes no sense", async () => {
  window.localStorage.setItem("kh:nav-width", "404");
  await mount();
  expect(drawn()).toBe("404px");
  await unmount();
  for (const kept of ["9000", "12", "\"wide\"", "nonsense"]) {
    window.localStorage.setItem("kh:nav-width", kept);
    await mount();
    expect(drawn()).toBe("272px");
    await unmount();
  }
  await mount();
});
