// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TaskSearchDateZone } from "@/components/task-knowledge/task-search-date-zone";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let node: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(-480);
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.restoreAllMocks();
});

async function show(from: string, offsetMinutes: number) {
  await act(async () => root.render(
    <form>
      <input name="from" type="date" defaultValue={from} />
      <input name="to" type="date" defaultValue="" />
      <TaskSearchDateZone offsetMinutes={offsetMinutes} hasDate={from !== ""} />
    </form>,
  ));
}
const sent = () => new FormData(node.querySelector("form")!).get("offset");
/** What the form would send at the moment a change is heard, before React has had a turn of its own. */
async function choose(from: string) {
  const field = node.querySelector<HTMLInputElement>('[name="from"]')!;
  let heard: FormDataEntryValue | null = null;
  const listen = () => { heard = sent(); };
  node.querySelector("form")!.addEventListener("input", listen);
  await act(async () => { field.value = from; field.dispatchEvent(new Event("input", { bubbles: true })); });
  node.querySelector("form")!.removeEventListener("input", listen);
  return heard;
}

it("names the browser's zone before a date is chosen, and sends it with the first one", async () => {
  await show("", 0);
  expect(node.textContent).toContain("UTC+08:00");
  expect(sent()).toBeNull();
  expect(await choose("2026-11-06")).toBe("480");
});

it("keeps the offset of the address while a date is in force, and sends none without a date", async () => {
  await show("2026-11-06", 0);
  expect(node.textContent).toContain("UTC+00:00");
  expect(sent()).toBe("0");
  expect(await choose("2026-11-07")).toBe("0");
  expect(await choose("")).toBeNull();
  expect(await choose("2026-11-08")).toBe("480");
});
