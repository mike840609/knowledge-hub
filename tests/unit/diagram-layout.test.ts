// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { heavyLayout, inLayoutContainer, waitForQuiet } from "@/components/knowledge/diagram-layout";

afterEach(() => { vi.useRealTimers(); });

it("detects dense chains and leaves small diagrams on the immediate path", () => {
  expect(heavyLayout("flowchart TD\nA --> B")).toBe(false);
  expect(heavyLayout("flowchart LR\n" + "A --> ".repeat(30) + "B")).toBe(true);
});

it("waits through typing but drops a superseded layout", async () => {
  vi.useFakeTimers();
  const done = vi.fn();
  let current = true;
  const job = waitForQuiet(() => current).then(done);
  window.dispatchEvent(new Event("input"));
  await vi.advanceTimersByTimeAsync(180);
  expect(done).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("scroll"));
  current = false;
  await vi.advanceTimersByTimeAsync(180);
  await job;
  expect(done).toHaveBeenCalledOnce();
});

it("contains measurement and removes the scratch tree even when layout throws", async () => {
  const count = document.body.childElementCount;
  await expect(inLayoutContainer(async container => {
    expect(container.isConnected).toBe(true);
    expect(container.style.contain).toBe("strict");
    throw new Error("layout");
  })).rejects.toThrow("layout");
  expect(document.body.childElementCount).toBe(count);
});
