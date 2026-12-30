// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReviewRequestError } from "@/components/knowledge/review-request";
import { ReviewReplyForm, ReviewThreadList, reviewDraftKey, reviewSendFailure } from "@/components/knowledge/review-thread-list";
import { splitMentions } from "@/modules/knowledge/domain/mention-text";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const markdown = "Para zero.\n\nPara one.";
let host: HTMLDivElement;
let root: Root | null = null;

function anchor(blockPath: number[], exact: string) {
  return { schemaVersion: 1 as const, blockPath, blockKind: "paragraph" as const, startUtf16: 0, endUtf16: exact.length, exact, prefix: "", suffix: "" };
}

function thread(id: string, blockPath: number[], exact: string, body = `body of ${id}`, mentions?: { name: string; nameEn: string | null; empId: string }[]) {
  return {
    id, status: "OPEN" as const, createdAt: new Date(0), updatedAt: new Date(0),
    currentAnchor: { match: "MATCHED" as const, anchor: anchor(blockPath, exact) },
    comments: [{ id: `${id}-c1`, threadId: id, authorName: "Ann", body, visibility: "VISIBLE" as const, createdAt: new Date(0), editedAt: null, deleted: false, own: false, ...(mentions ? { mentions } : {}) }],
  };
}

const props = { writesEnabled: true, filter: "ALL" as const, onFilterChange: () => {}, reply: async () => {}, railMarkdown: markdown, onActivate: () => {} };

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  vi.unstubAllGlobals();
});

function renderList(threads: ReturnType<typeof thread>[], extra?: Partial<typeof props & { activeThreadId?: string; signInHref?: string }>) {
  act(() => {
    root = createRoot(host);
    root.render(createElement(ReviewThreadList, { threads: threads as never, ...props, ...extra }));
  });
  return host;
}

function cards() {
  return Array.from(host.querySelectorAll<HTMLElement>("[data-review-thread]"));
}

test("a passage with three threads reads as one summary until expanded", () => {
  renderList([thread("t0", [0], "Para zero."), thread("t1", [1], "Para one."), thread("t2", [1], "Para one."), thread("t3", [1], "Para one.")]);
  expect(cards()).toHaveLength(2);
  expect(host.textContent).toMatch(/3 discussions/);
  expect(host.textContent).toMatch("body of t1");
  expect(host.textContent).not.toMatch("body of t2");
  expect(host.textContent).not.toMatch("body of t3");
  act(() => { Array.from(host.querySelectorAll("button")).find(button => /discussions/.test(button.textContent ?? ""))!.click(); });
  expect(cards()).toHaveLength(4);
  expect(host.textContent).toMatch("body of t1");
});

test("the collapsed summary reads as a pile, single threads stay flat", () => {
  renderList([thread("t0", [0], "Para zero."), thread("t1", [1], "Para one."), thread("t2", [1], "Para one."), thread("t3", [1], "Para one.")]);
  const summary = Array.from(host.querySelectorAll<HTMLElement>("[data-review-thread]")).find(el => /Show \d+ discussions/.test(el.textContent ?? ""));
  expect(summary?.hasAttribute("data-stacked")).toBe(true);
  const single = host.querySelector<HTMLElement>(`[data-review-thread="t0"]`);
  expect(single?.hasAttribute("data-stacked")).toBe(false);
});
test("passages with fewer than three threads stay as they are", () => {
  renderList([thread("t0", [0], "Para zero."), thread("t1", [1], "Para one."), thread("t2", [1], "Para one.")]);
  expect(cards()).toHaveLength(3);
  expect(host.textContent).not.toMatch(/discussions/);
});

test("the passage being read and the first group start expanded", () => {
  renderList(
    [thread("t0", [0], "Para zero."), thread("t1", [1], "Para one."), thread("t2", [1], "Para one."), thread("t3", [1], "Para one.")],
    { activeThreadId: "t2" },
  );
  expect(host.textContent).toMatch("body of t1");
  expect(host.textContent).not.toMatch(/3 discussions/);
});

function buttons(name: string) {
  return Array.from(host.querySelectorAll("button")).filter(button => button.textContent === name);
}

test("a preview says when its remark was made", () => {
  renderList([thread("t1", [0], "Para zero.")], { writesEnabled: false });
  expect(cards()[0].querySelector("time")).not.toBeNull();
});

test("a short lone remark that cannot be answered offers nothing to open", () => {
  renderList([thread("t1", [0], "Para zero.", "Short.")], { writesEnabled: false });
  expect(buttons("Expand comment")).toHaveLength(0);
});

test("a lone remark cut short by the preview can be opened", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40);
  renderList([thread("t1", [0], "Para zero.", "A long remark.")], { writesEnabled: false });
  expect(buttons("Expand comment")).toHaveLength(1);
  vi.restoreAllMocks();
});

test("a re-render of the list does not measure its previews again (a forced layout of the page each time)", () => {
  let observed = 0;
  vi.stubGlobal("ResizeObserver", class { observe() { observed++; } unobserve() {} disconnect() {} });
  const threads = [thread("t1", [0], "Para zero.", "One remark."), thread("t2", [1], "Para one.", "Another.")];
  renderList(threads, { writesEnabled: false });
  const first = observed;
  act(() => root!.render(createElement(ReviewThreadList, { threads: threads as never, ...props, writesEnabled: false })));
  expect(first).toBeGreaterThan(0);
  expect(observed).toBe(first);
});

test("a reader who is not signed in is offered sign-in to reply on an open discussion", () => {
  renderList([thread("t1", [0], "Para zero."), { ...thread("t2", [1], "Para one."), status: "RESOLVED" as never }], { writesEnabled: false, signInHref: "/?returnTo=%2Fs%2Fabc%2Fopen" });
  const links = Array.from(host.querySelectorAll("a")).filter(link => link.textContent === "Sign in to reply");
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toBe("/?returnTo=%2Fs%2Fabc%2Fopen");
  expect(links[0].closest("[data-review-thread]")?.getAttribute("data-review-thread")).toBe("t1");
});

test("http(s) links in a remark are links; anything else stays text", () => {
  renderList([thread("t1", [0], "Para zero.", "See https://example.com/pr/1. <b>bold</b> javascript:alert(1)")], { writesEnabled: false });
  const anchors = Array.from(cards()[0].querySelectorAll("p a"));
  expect(anchors.map(a => [a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")])).toEqual([["https://example.com/pr/1", "_blank", "noopener noreferrer"]]);
  expect(cards()[0].querySelector("b")).toBeNull();
  expect(cards()[0].textContent).toContain("<b>bold</b> javascript:alert(1)");
});

function type(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { setter.call(textarea, value); textarea.dispatchEvent(new Event("input", { bubbles: true })); });
}

function renderForm(onSubmit: (body: string, key: string) => Promise<void> = async () => {}) {
  act(() => {
    root = createRoot(host);
    root.render(createElement(ReviewReplyForm, { draftKey: reviewDraftKey("reply", "t1"), onSubmit }));
  });
}

function remount(onSubmit?: (body: string) => Promise<void>) {
  act(() => root?.unmount());
  renderForm(onSubmit);
}

test("cancelling an input method candidate leaves the comment and its rail open", () => {
  const onCancel = vi.fn();
  const closeRail = vi.fn();
  act(() => {
    root = createRoot(host);
    root.render(<aside onKeyDown={closeRail}><ReviewReplyForm label="Add comment" onSubmit={async () => {}} onCancel={onCancel} cancelOnEscape /></aside>);
  });
  const textarea = host.querySelector("textarea")!;
  for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
    const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...composing });
    act(() => { textarea.dispatchEvent(key); });
    expect(onCancel).not.toHaveBeenCalled();
    expect(closeRail).not.toHaveBeenCalled();
    expect(key.defaultPrevented).toBe(false);
  }
  act(() => { textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  expect(onCancel).toHaveBeenCalledOnce();
  expect(closeRail).not.toHaveBeenCalled();
});

test("an unsent reply survives the form going away and comes back open", () => {
  sessionStorage.clear();
  renderForm();
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Half a thought");
  expect(sessionStorage.getItem(reviewDraftKey("reply", "t1"))).toBe("Half a thought");
  remount();
  expect(host.querySelector("textarea")?.value).toBe("Half a thought");
  // Emptied, nothing is kept.
  type(host.querySelector("textarea")!, "  ");
  expect(sessionStorage.getItem(reviewDraftKey("reply", "t1"))).toBeNull();
});

test("sending or cancelling a reply forgets its draft", async () => {
  sessionStorage.clear();
  const sent: string[] = [];
  renderForm(async (body: string) => { sent.push(body); });
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Done");
  await act(async () => { host.querySelector("form")!.requestSubmit(); });
  expect(sent).toEqual(["Done"]);
  expect(sessionStorage.getItem(reviewDraftKey("reply", "t1"))).toBeNull();
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Never mind");
  // Words written are asked about before they go (below); discarding them forgets the draft.
  act(() => { buttons("Cancel")[0].click(); });
  act(() => { documentButtons("Discard reply")[0].click(); });
  expect(sessionStorage.getItem(reviewDraftKey("reply", "t1"))).toBeNull();
  remount();
  expect(host.querySelector("textarea")).toBeNull();
});

/** Buttons anywhere in the document: a confirmation is portalled out of the host. */
function documentButtons(name: string) {
  return Array.from(document.body.querySelectorAll("button")).filter(button => button.textContent === name);
}

test("Cancel on written words asks first, and Keep writing keeps them", async () => {
  sessionStorage.clear();
  renderForm();
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Worth keeping");
  act(() => { buttons("Cancel")[0].click(); });
  expect(document.body.textContent).toContain("Discard this reply?");
  act(() => { documentButtons("Keep writing")[0].click(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(host.querySelector("textarea")?.value).toBe("Worth keeping");
  expect(sessionStorage.getItem(reviewDraftKey("reply", "t1"))).toBe("Worth keeping");
});

test("Cancel on an empty reply closes it without asking", () => {
  sessionStorage.clear();
  renderForm();
  act(() => { buttons("Reply")[0].click(); });
  act(() => { buttons("Cancel")[0].click(); });
  expect(document.body.textContent).not.toContain("Discard this reply?");
  expect(host.querySelector("textarea")).toBeNull();
});

test("a failed send says what failed and what to do, as an error", async () => {
  sessionStorage.clear();
  renderForm(async () => { throw new ReviewRequestError("An unexpected error occurred.", 500, "INTERNAL_ERROR"); });
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Lost?");
  await act(async () => { host.querySelector("form")!.requestSubmit(); });
  const alert = host.querySelector<HTMLElement>('[role="alert"]')!;
  expect(alert.textContent).toBe("Couldn't send your reply. An unexpected error occurred. Try again.");
  expect(alert.className).toContain("text-kh-danger");
  expect(alert.querySelector("svg")).not.toBeNull();
  expect(host.querySelector("textarea")?.value).toBe("Lost?");
});

test("after the service says the send key was reused, Try again sends a fresh key", async () => {
  sessionStorage.clear();
  const keys: string[] = [];
  renderForm(async (_body: string, key: string) => {
    keys.push(key);
    if (keys.length === 1) throw new ReviewRequestError("The idempotency key was already used for a different request.", 409, "IDEMPOTENCY_KEY_REUSED");
  });
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Again");
  await act(async () => { host.querySelector("form")!.requestSubmit(); });
  await act(async () => { host.querySelector("form")!.requestSubmit(); });
  expect(keys).toHaveLength(2);
  expect(keys[1]).not.toBe(keys[0]);
});

test.each([
  ["no answer", new ReviewRequestError("Check your connection.", 0, "NETWORK"), "Couldn't post your comment. Check your connection. Try again."],
  ["a server failure", new ReviewRequestError("Comments are unavailable. You can still read the document.", 503, "AUTH_UNAVAILABLE"), "Couldn't post your comment. Comments are unavailable. You can still read the document. Try again."],
  ["a reused send key", new ReviewRequestError("The idempotency key was already used for a different request.", 409, "IDEMPOTENCY_KEY_REUSED"), "Couldn't post your comment. Try again."],
  ["a changed document", new ReviewRequestError("Refresh the document before selecting a passage.", 409, "STALE_DOCUMENT_REVISION"), "Couldn't post your comment. Refresh the document before selecting a passage."],
  ["a limit reached", new ReviewRequestError("Too many comments. Wait and send later.", 429, "REVIEW_RATE_LIMIT"), "Couldn't post your comment. Too many comments. Wait and send later."],
  ["writes switched off", new ReviewRequestError("Adding comments is disabled.", 403, "REVIEW_WRITES_DISABLED"), "Couldn't post your comment. Adding comments is disabled."],
  ["an expired sign-in", new ReviewRequestError("Your sign-in has expired. Sign in again.", 401, "AUTH_REQUIRED"), "Couldn't post your comment. Your sign-in has expired. Sign in again."],
  ["a redirect", new ReviewRequestError("Your sign-in has expired. Sign in again.", 0, "REDIRECTED"), "Couldn't post your comment. Your sign-in has expired. Sign in again."],
  ["the caller's own refusal", new Error("Wait for the document to finish saving before commenting."), "Couldn't post your comment. Wait for the document to finish saving before commenting."],
  ["something that is not an error", "nope", "Couldn't post your comment. Try again."],
])("a failed send after %s says what to do, offering Try again only where it helps", (_case, failure, said) => {
  expect(reviewSendFailure("Add comment", failure)).toBe(said);
});

test("an expired sign-in offers the way to sign in again, where the page has one; the text stays", async () => {
  sessionStorage.clear();
  act(() => {
    root = createRoot(host);
    root.render(createElement(ReviewReplyForm, { draftKey: reviewDraftKey("reply", "t1"), signInHref: "/?returnTo=%2Fs%2Ftok", onSubmit: async () => { throw new ReviewRequestError("Your sign-in has expired. Sign in again.", 0, "REDIRECTED"); } }));
  });
  act(() => { buttons("Reply")[0].click(); });
  type(host.querySelector("textarea")!, "Kept");
  await act(async () => { host.querySelector("form")!.requestSubmit(); });
  const link = host.querySelector<HTMLAnchorElement>('[role="alert"] a')!;
  expect(link.textContent).toBe("Sign in");
  expect(link.getAttribute("href")).toBe("/?returnTo=%2Fs%2Ftok");
  expect(sessionStorage.getItem(reviewDraftKey("reply", "t1"))).toBe("Kept");
});

test("a collapsed card says it holds an unsent reply", () => {
  sessionStorage.clear();
  sessionStorage.setItem(reviewDraftKey("reply", "t1"), "Kept");
  renderList([thread("t1", [0], "Para zero.")]);
  expect(cards()[0].textContent).toContain("Unsent reply");
  sessionStorage.clear();
});

test("an unread discussion says so inside its first author line, so reading it moves no button", () => {
  const unread = new Set(["a"]);
  act(() => {
    root = createRoot(host);
    root.render(createElement(ReviewThreadList, { threads: [thread("a", [0], "Para zero."), thread("b", [1], "Para one.")] as never, ...props, unreadThreadIds: unread }));
  });
  const [first, second] = cards();
  const name = first.querySelector("li p.font-medium")!;
  expect(name.textContent).toMatch(/^UnreadAnn/);
  // The card has no line of its own for it: what reading takes away is inside the name.
  expect(Array.from(first.children).map(child => child.tagName)).toEqual(Array.from(second.children).map(child => child.tagName));
  expect(second.textContent).not.toContain("Unread");
});

test("a reply offers @ where the list is given a scope, and passes on who was picked", async () => {
  sessionStorage.clear();
  const ming = { id: "11111111-1111-4111-8111-111111111111", name: "陳小明", nameEn: null, empId: "E1" };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [ming] }), { headers: { "content-type": "application/json" } })));
  const replies: unknown[][] = [];
  renderList([thread("t1", [0], "Para zero.")], { reply: async (...args: unknown[]) => { replies.push(args); }, mentionScope: { token: "tok" } } as never);
  act(() => { buttons("Reply")[0].click(); });
  const textarea = host.querySelector("textarea")!;
  expect(textarea.getAttribute("aria-autocomplete")).toBe("list");
  type(textarea, "@m");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 200)); });
  act(() => { textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
  await act(async () => { host.querySelector("form")!.requestSubmit(); });
  expect(replies).toEqual([["t1", "@陳小明 ", expect.any(String), [ming.id], undefined]]);
});

test("editing a comment never offers @", async () => {
  const own = { ...thread("t1", [0], "Para zero."), comments: [{ ...thread("t1", [0], "Para zero.").comments[0], own: true }] };
  renderList([own], { activeThreadId: "t1", mentionScope: { token: "tok" }, author: { edit: async () => {}, remove: async () => {} } } as never);
  await act(async () => { host.querySelector<HTMLElement>('[aria-label="Comment options"]')!.click(); });
  await act(async () => { Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(item => item.textContent === "Edit")!.click(); });
  const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit comment"]')!;
  expect(field).not.toBeNull();
  expect(field.hasAttribute("aria-autocomplete")).toBe(false);
});

const ming = { name: "陳小明", nameEn: "Ming Chen", empId: "E1234" };
function mentionButtons() {
  return Array.from(host.querySelectorAll<HTMLButtonElement>("p button"));
}
// jsdom does not match :focus-visible after a script's focus(); say it as a keyboard arrival would.
function keyboardFocus(button: HTMLElement) {
  const matches = button.matches.bind(button);
  button.matches = (selector: string) => selector === ":focus-visible" || matches(selector);
  button.focus();
}
function popup() {
  return document.body.querySelector<HTMLElement>("[data-mention-card]");
}

// Review of #321: the reader splits the runs between links; the run after one is judged as the
// whole body is, so a mention right after a link that ended at a quote is drawn, as the server keeps it.
test("a mention right after a link is drawn as the server draws it", () => {
  const body = "see https://x.test/a\"@陳小明 and https://x.test/@陳小明";
  expect(splitMentions(body, [ming]).filter(part => part.people).map(part => part.text)).toEqual(["@陳小明"]);
  renderList([thread("t1", [0], "Para zero.", body, [ming])], { writesEnabled: false });
  expect(mentionButtons()).toHaveLength(1);
  expect(mentionButtons()[0].closest("p")?.textContent).toBe(body);
});

test("a mentioned name is a button named for the person, set in the link colour", () => {
  renderList([thread("t1", [0], "Para zero.", "@陳小明 please check", [ming])], { writesEnabled: false });
  const found = mentionButtons();
  expect(found).toHaveLength(1);
  expect(found[0].getAttribute("aria-label")).toBe("陳小明, mentioned");
  expect(found[0].textContent).toBe("@陳小明");
  expect(found[0].className).toContain("text-kh-link");
  expect(found[0].closest("p")?.textContent).toBe("@陳小明 please check");
});

for (const how of ["focus", "pointerenter", "click"] as const) {
  test(`the card shows name, then name_en · emp_id, on ${how}; it closes again`, async () => {
    vi.useFakeTimers();
    try {
      renderList([thread("t1", [0], "Para zero.", "@陳小明 please check", [ming])], { writesEnabled: false });
      const button = mentionButtons()[0];
      await act(async () => {
        if (how === "focus") keyboardFocus(button);
        else if (how === "pointerenter") { for (const type of ["pointerenter", "mouseenter", "pointermove", "mousemove"]) button.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: type.endsWith("move") }), { pointerType: "mouse" })); await vi.advanceTimersByTimeAsync(500); }
        else { button.focus(); button.click(); }
        await vi.advanceTimersByTimeAsync(50);
      });
      const card = popup();
      expect(card).not.toBeNull();
      expect(card?.textContent).toContain("陳小明");
      expect(card?.textContent).toContain("Ming Chen · E1234");
      await act(async () => {
        if (how === "pointerenter") { for (const type of ["pointerleave", "mouseleave"]) button.dispatchEvent(Object.assign(new MouseEvent(type), { pointerType: "mouse" })); }
        else button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(popup()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
}

test("emp_id stands alone when there is no name_en", async () => {
  renderList([thread("t1", [0], "Para zero.", "@陳小明", [{ ...ming, nameEn: null }])], { writesEnabled: false });
  await act(async () => { mentionButtons()[0].click(); });
  expect(popup()?.textContent).toContain("E1234");
  expect(popup()?.textContent).not.toContain("·");
});

test("people sharing a name share one card per occurrence", async () => {
  renderList([thread("t1", [0], "Para zero.", "@Ann and @Ann", [{ name: "Ann", nameEn: null, empId: "E1" }, { name: "Ann", nameEn: "Ann B", empId: "E2" }])], { writesEnabled: false });
  expect(mentionButtons()).toHaveLength(2);
  await act(async () => { mentionButtons()[1].click(); });
  expect(popup()?.textContent).toContain("E1");
  expect(popup()?.textContent).toContain("Ann B · E2");
});

test("an @ inside a link stays the link", () => {
  renderList([thread("t1", [0], "Para zero.", "see https://x.y/@陳小明", [ming])], { writesEnabled: false });
  expect(host.querySelectorAll("p a[href]")).toHaveLength(1);
  expect(mentionButtons()).toHaveLength(0);
});

test("unmentioned names stay text", () => {
  renderList([thread("t1", [0], "Para zero.", "@Bob hi", [ming])], { writesEnabled: false });
  expect(mentionButtons()).toHaveLength(0);
});

test("clicking a mention does not activate the card; focusing it does not either", async () => {
  const activated: unknown[] = [];
  renderList([thread("t1", [0], "Para zero.", "@陳小明 hi", [ming])], { writesEnabled: false, onActivate: (...a: unknown[]) => { activated.push(a); } } as never);
  const button = mentionButtons()[0];
  await act(async () => { button.focus(); });
  await act(async () => { button.click(); });
  expect(activated).toEqual([]);
});

test("a body's markup is not emitted around a mention", () => {
  renderList([thread("t1", [0], "Para zero.", "<b>@陳小明</b>", [ming])], { writesEnabled: false });
  expect(host.querySelector("b")).toBeNull();
  expect(host.textContent).toContain("<b>");
});

for (const pointerType of ["mouse", "touch"] as const) {
  test(`a ${pointerType} press, in the browser's real event order, leaves the card open`, async () => {
    renderList([thread("t1", [0], "Para zero.", "@陳小明 hi", [ming])], { writesEnabled: false });
    const button = mentionButtons()[0];
    const fire = (type: string) => button.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), { pointerType }));
    await act(async () => { fire("pointerdown"); fire("mousedown"); });
    await act(async () => { button.focus(); });
    await act(async () => { fire("pointerup"); fire("mouseup"); fire("click"); });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(popup()).not.toBeNull();
  });
}

test("Escape from the trigger or from inside the card leaves it closed, focus on the trigger", async () => {
  renderList([thread("t1", [0], "Para zero.", "@陳小明 hi", [ming])], { writesEnabled: false });
  const button = mentionButtons()[0];
  const escape = (target: Element) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await act(async () => { keyboardFocus(button); });
  expect(popup()).not.toBeNull();
  await escape(button);
  expect(popup()).toBeNull();
  await act(async () => { button.blur(); keyboardFocus(button); });
  expect(popup()).not.toBeNull();
  await act(async () => { popup()!.focus(); });
  await escape(popup()!);
  expect(popup()).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("a press on a card that hover opened, after the patient-click window, leaves it open", async () => {
  vi.useFakeTimers();
  try {
    renderList([thread("t1", [0], "Para zero.", "@陳小明 hi", [ming])], { writesEnabled: false });
    const button = mentionButtons()[0];
    const fire = (type: string) => button.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), { pointerType: "mouse" }));
    await act(async () => { for (const type of ["pointerenter", "mouseenter", "pointermove", "mousemove"]) fire(type); await vi.advanceTimersByTimeAsync(2000); });
    expect(popup()).not.toBeNull();
    await act(async () => { fire("pointerdown"); fire("mousedown"); });
    await act(async () => { button.focus(); await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { fire("pointerup"); fire("mouseup"); fire("click"); await vi.advanceTimersByTimeAsync(300); });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(popup()).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test("keyboard focus opens the card after a hover opened and left it", async () => {
  vi.useFakeTimers();
  try {
    renderList([thread("t1", [0], "Para zero.", "@陳小明 hi", [ming])], { writesEnabled: false });
    const button = mentionButtons()[0];
    const fire = (type: string) => button.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: type.endsWith("move") }), { pointerType: "mouse" }));
    await act(async () => { for (const type of ["pointerenter", "mouseenter", "pointermove", "mousemove"]) fire(type); await vi.advanceTimersByTimeAsync(500); });
    expect(popup()).not.toBeNull();
    await act(async () => { for (const type of ["pointerleave", "mouseleave"]) fire(type); await vi.advanceTimersByTimeAsync(500); });
    expect(popup()).toBeNull();
    await act(async () => { keyboardFocus(button); await vi.advanceTimersByTimeAsync(50); });
    expect(popup()).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
