// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FeedbackReport } from "@/components/knowledge/feedback-report";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let node: HTMLDivElement;
let root: Root;
const request = vi.fn(async () => new Response("{}", { status: 201 }));
beforeEach(async () => {
  request.mockClear();
  vi.stubGlobal("fetch", request);
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  await act(async () => root.render(<FeedbackReport empId="E-1" open onOpenChange={() => {}} />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

const field = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((item) => item.textContent === label)!;
  return document.getElementById(found.htmlFor)!;
};
const send = () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Send report")!;
const alert = () => document.querySelector('[role="alert"]')?.textContent ?? null;

it("chooses no category for the reporter, and puts the fixed employee ID last", () => {
  expect(field("Category").textContent).toBe("Choose a category");
  expect(field("What happened?").compareDocumentPosition(field("Employee ID")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(send().className).toContain("bg-kh-primary");
});

it("says what is missing and goes to it, sending nothing", async () => {
  await act(async () => send().click());
  expect(alert()).toBe("Choose a category.");
  expect(document.activeElement).toBe(field("Category"));
  expect(field("Category").getAttribute("aria-invalid")).toBe("true");
  expect(request).not.toHaveBeenCalled();
});

it("opens again without what was missing last time", async () => {
  await act(async () => send().click());
  await act(async () => root.render(<FeedbackReport empId="E-1" open={false} onOpenChange={() => {}} />));
  await act(async () => root.render(<FeedbackReport empId="E-1" open onOpenChange={() => {}} />));
  expect(alert()).toBeNull();
  expect(field("Category").getAttribute("aria-invalid")).toBeNull();
});
