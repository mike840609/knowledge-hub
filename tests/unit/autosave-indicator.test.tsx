// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AutosaveIndicator } from "@/components/knowledge/autosave-indicator";
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function show(state: string, attention?: string) { act(() => root.render(<AutosaveIndicator state={state} attention={attention} />)); }
const status = () => container.querySelector<HTMLElement>("[data-autosave-status]")!;
const text = () => container.querySelector<HTMLElement>("[data-autosave-text]")!;
const dot = () => container.querySelector<HTMLElement>("[data-autosave-dot]")!;

it("keeps a quiet saved dot at rest, without a visible word", () => {
  show("saved");
  expect(status().getAttribute("data-autosave-status")).toBe("saved");
  expect(dot().className).toContain("bg-kh-text-faint");
  expect(text().textContent).toBe("Saved");
  expect(text().className).toContain("sr-only");
});

it("keeps pending and fast saves wordless, then shows a quiet saved dot", () => {
  show("pending");
  expect(dot().className).toContain("bg-kh-primary");
  expect(text().textContent).toBe("");
  show("saving"); act(() => vi.advanceTimersByTime(500));
  show("saved");
  expect(dot().className).toContain("bg-kh-text-faint");
  expect(text().className).toContain("sr-only");
});

it("shows slow saves after 300ms, confirms success, then returns to the saved dot", () => {
  show("saving"); act(() => vi.advanceTimersByTime(299)); expect(text().textContent).toBe("");
  act(() => vi.advanceTimersByTime(1)); expect(text().textContent).toBe("Saving…");
  expect(text().getAttribute("data-autosave-visible")).toBe("true");
  show("saved"); expect(text().textContent).toBe("Saved");
  expect(text().getAttribute("data-autosave-visible")).toBe("true");
  act(() => vi.advanceTimersByTime(2000));
  expect(text().textContent).toBe("Saved");
  expect(text().className).toContain("sr-only");
});

it("confirms a save that follows an error, even though the retry was fast", () => {
  show("error", "Not saved"); act(() => vi.advanceTimersByTime(10000));
  show("saving"); show("saved");
  expect(text().textContent).toBe("Saved");
  expect(text().getAttribute("data-autosave-visible")).toBe("true");
  act(() => vi.advanceTimersByTime(2000));
  expect(text().className).toContain("sr-only");
});

it("keeps Saving and Saved in muted text, reserving the failure colour", () => {
  show("saving"); act(() => vi.advanceTimersByTime(300));
  expect(text().textContent).toBe("Saving…");
  expect(text().className).not.toContain("text-kh-danger");
  show("saved");
  expect(text().textContent).toBe("Saved");
  expect(text().className).not.toContain("text-kh-danger");
});

it("keeps errors visible until addressed, and marks the dot", () => {
  show("error", "Not saved"); act(() => vi.advanceTimersByTime(10000));
  expect(text().textContent).toBe("Not saved");
  expect(text().getAttribute("data-autosave-visible")).toBe("true");
  expect(dot().className).toContain("bg-kh-danger-solid");
  show("saving"); expect(text().textContent).toBe("");
});
