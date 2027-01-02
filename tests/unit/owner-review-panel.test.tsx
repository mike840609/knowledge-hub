// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OwnerReviewPanel } from "@/components/knowledge/owner-review-panel";
import { ToastProvider } from "@/components/ui/toast";
import type { ReviewArrival } from "@/modules/knowledge/domain/document-review";

/**
 * The owner's rail: what is written in it, and when it opens by itself
 * (2026-12-27-ui-review-fixes-design.md §2, §8). The stylesheet says whether there is room for a rail;
 * here a rule of the test's stands in for it.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const DOC = "0192f3a4-5b6c-7d8e-9f01-23456789abcd";
const THREADS = `/api/documents/${DOC}/review-threads`;
const passages = ["First paragraph.", "Second paragraph."];

type Thread = { id: string; status: "OPEN" | "RESOLVED"; own: boolean[] };
let threads: Thread[];
/** Set, the discussions are answered only once it has been called. */
let hold: Promise<void> | undefined;
let posted: string[];
const view = ({ id, status, own }: Thread) => ({
  id, status, documentId: DOC, visibility: "VISIBLE", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
  originalAnchor: { exact: passages[0] },
  currentAnchor: { match: "MATCHED", anchor: { schemaVersion: 1, blockPath: [0], blockKind: "paragraph", startUtf16: 0, endUtf16: 5, exact: "First", prefix: "", suffix: "" } },
  comments: own.map((mine, index) => ({ id: `${id}-${index}`, threadId: id, authorUserId: mine ? "owner" : "reader", authorName: mine ? "Owner" : "Reader", body: `Remark ${index}`, visibility: "VISIBLE", createdAt: "2026-12-01T00:00:00Z", editedAt: null, deleted: false, own: mine })),
});

let host: HTMLElement;
let root: Root;
const elementRects = Element.prototype.getClientRects;
const rail = document.head.appendChild(document.createElement("style"));
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

beforeEach(() => {
  rail.textContent = ".kh-review-document { --review-rail: inline; }";
  threads = [];
  hold = undefined;
  posted = [];
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  // Drawn, as far as the rail asks before it gives a card its place.
  Element.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList;
  Element.prototype.scrollIntoView = () => {};
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === THREADS && init?.method === "POST") { posted.push(JSON.parse(String(init.body)).body); return answer({ id: "new" }, 201); }
    if (url === THREADS) { await hold; return answer({ threads: threads.map(view), writesEnabled: true, revisionId: "r1", callerUserId: "owner" }); }
    const resolution = new RegExp(`^${THREADS}/([^/]+)/resolution$`).exec(url);
    if (resolution) { threads = threads.map((thread) => thread.id === resolution[1] ? { ...thread, status: JSON.parse(String(init!.body)).status } : thread); return answer({}); }
    return answer({ items: [], links: [], count: 0 });
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); Element.prototype.getClientRects = elementRects; vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const draw = (arrival?: ReviewArrival) => act(async () => root.render(<ToastProvider><OwnerReviewPanel documentId={DOC} revisionId="r1" markdown={passages.join("\n\n")} arrival={arrival}>
  <article data-review-document>{passages.map((text, index) => <p key={text} data-review-path={index}>{text}</p>)}</article>
</OwnerReviewPanel></ToastProvider>));
/** The document's page as it is come to: anew, or by Back, which brings the same `arrival` again. */
async function open(arrival?: ReviewArrival) {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await draw(arrival);
  const first = railOpen();
  await settle();
  return first;
}
const leave = async () => { await act(async () => root.unmount()); host.remove(); };
const railOpen = () => host.querySelector(".kh-review-document")!.hasAttribute("data-review-open");
const field = (label = "Add comment") => [...document.querySelectorAll<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)].find((element) => !element.closest(".hidden"));
function type(value: string, label?: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  return act(async () => { setter.call(field(label)!, value); field(label)!.dispatchEvent(new Event("input", { bubbles: true })); });
}
const press = async (selector: string, text?: string) => {
  await act(async () => { [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => !element.closest(".hidden") && (!text || element.textContent === text)).at(-1)!.click(); });
  await settle();
};
/** Whether the document's pane has room for a rail. */
const room = async (enough: boolean) => {
  rail.textContent = `.kh-review-document { --review-rail: ${enough ? "inline" : "drawer"}; }`;
  await act(async () => { window.dispatchEvent(new Event("resize")); });
};
/** As a click on the mark beside its passage does. */
const goTo = async (id: string) => { await act(async () => { document.dispatchEvent(new CustomEvent("review-focus-thread", { detail: id })); }); await settle(); };
/** Selects `text` and presses the key that comments on it. */
async function commentOn(text: string) {
  const node = [...host.querySelectorAll("[data-review-document] p")].map((p) => p.firstChild!).find((child) => child.textContent!.includes(text))!;
  const range = document.createRange();
  range.setStart(node, node.textContent!.indexOf(text)); range.setEnd(node, node.textContent!.indexOf(text) + text.length);
  await act(async () => { window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range); document.dispatchEvent(new Event("selectionchange")); });
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "m", code: "KeyM", ctrlKey: true, altKey: true, bubbles: true, cancelable: true })); });
}

it("does not put a comment that was just posted into the next one", async () => {
  await open();
  await commentOn("First");
  await type("Fix this number");
  // The discussions are slow to be read again, and the owner is already at the next passage.
  let release = () => {};
  hold = new Promise((resolve) => { release = resolve; });
  await act(async () => { field()!.form!.requestSubmit(); });
  await settle();
  expect(posted).toEqual(["Fix this number"]);
  await commentOn("Second");
  expect(field()!.value).toBe("");
  // Nor does the first, when it is done, take away what is kept of the second.
  await type("And this one");
  await act(async () => { release(); });
  await settle();
  expect(window.sessionStorage.getItem(`kh:review-draft:user:owner:new:${DOC}`)).toBe("And this one");
  expect(field()!.value).toBe("And this one");
});

it("takes an edit that is being written from the rail to the drawer and back, and not to the next visit", async () => {
  threads = [{ id: "a", status: "OPEN", own: [false, true] }];
  const edit = async () => { await press('[aria-label="Reply options"]'); await press('[role="menuitem"]', "Edit"); };
  await open();
  await goTo("a");
  await edit();
  expect(field("Edit comment")!.value).toBe("Remark 1");
  await type("Remark 1, said better", "Edit comment");
  await room(false);
  expect(field("Edit comment")).toBeUndefined();
  await goTo("a");
  expect(field("Edit comment")!.closest('[role="dialog"]')).not.toBeNull();
  expect(field("Edit comment")!.value).toBe("Remark 1, said better");
  await type("Remark 1, said better still", "Edit comment");
  await press('[role="dialog"] [aria-label="Close comments"]');
  await room(true);
  await goTo("a");
  expect(field("Edit comment")!.value).toBe("Remark 1, said better still");

  await leave();
  await open();
  await goTo("a");
  expect(field("Edit comment")).toBeUndefined();
  await edit();
  expect(field("Edit comment")!.value).toBe("Remark 1");
  // Given up, it starts from the comment again.
  await type("Never mind", "Edit comment");
  await press("button", "Cancel");
  await press("button", "Discard changes");
  expect(field("Edit comment")).toBeUndefined();
  await edit();
  expect(field("Edit comment")!.value).toBe("Remark 1");
});

it("does not open again, on the way back, for what its owner has answered since", async () => {
  threads = [{ id: "a", status: "OPEN", own: [false] }];
  const arrival = { awaiting: ["a"], asked: false, marked: true };
  expect(await open(arrival)).toBe(true);
  threads = [{ id: "a", status: "OPEN", own: [false, true] }];
  await act(async () => host.querySelector<HTMLElement>('[aria-label="Refresh comments"]')!.click());
  await settle();
  await act(async () => host.querySelector<HTMLElement>('[aria-label="Close comments"]')!.click());
  expect(railOpen()).toBe(false);
  await leave();
  // Back shows the page as it was answered the first time.
  expect(await open(arrival)).toBe(false);
  expect(railOpen()).toBe(false);
  await leave();
  // Asked for anew, it says that the reader has replied since.
  expect(await open({ awaiting: ["a"], asked: false, marked: true })).toBe(true);
});

it("opens, on the way back, for a comment the page was told of after its discussions had loaded", async () => {
  threads = [{ id: "a", status: "OPEN", own: [false, true] }];
  await open({ awaiting: [], asked: false, marked: true });
  // The page is refreshed (a save does it), and somebody has commented meanwhile.
  const refreshed = { awaiting: ["b"], asked: false, marked: true };
  await draw(refreshed);
  expect(railOpen()).toBe(false);
  await leave();
  expect(await open(refreshed)).toBe(true);
});

it("offers to take a resolve back, and reopens the discussion where it was", async () => {
  threads = [{ id: "t1", status: "OPEN", own: [false] }];
  await open({ awaiting: [], asked: true, marked: false });
  const card = () => host.querySelector('[data-review-thread="t1"]');
  await act(async () => card()!.querySelector<HTMLButtonElement>('button[aria-label="Resolve"]')!.click());
  await settle();
  expect(card()).toBeNull();
  expect(document.body.textContent).toContain("Comment resolved.");
  await act(async () => [...document.querySelectorAll("button")].find((button) => button.textContent === "Undo")!.click());
  await settle();
  expect(threads[0].status).toBe("OPEN");
  expect(card()?.getAttribute("aria-current")).toBe("true");
});

it("says nothing when a discussion is reopened: its card is still there", async () => {
  threads = [{ id: "t1", status: "RESOLVED", own: [false] }];
  await open({ awaiting: [], asked: true, marked: false });
  await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Show resolved")!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[data-review-thread="t1"] button[aria-label="Reopen"]')!.click());
  await settle();
  expect(threads[0].status).toBe("OPEN");
  expect([...document.querySelectorAll("button")].some((button) => button.textContent === "Undo")).toBe(false);
});
