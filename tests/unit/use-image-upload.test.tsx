// @vitest-environment jsdom
import { act, createElement, createRef, useRef, useState, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMarkdownEditor, type MarkdownEditor } from "@/components/knowledge/editor/editor-core";
import { UploadFailure } from "@/components/knowledge/image-upload/upload-queue";
import { useImageUpload } from "@/components/knowledge/use-image-upload";
import { facts, file, settle } from "../fixtures/upload-bench";

const steps = vi.hoisted(() => ({ check: vi.fn(), prepare: vi.fn(), send: vi.fn(), toast: vi.fn() }));
vi.mock("@/components/knowledge/image-upload/prepare-image", () => ({ checkImage: steps.check, prepareImage: steps.prepare }));
vi.mock("@/components/knowledge/image-upload/send-image", () => ({ sendImage: steps.send }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => steps.toast }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ASSET = "/api/assets/0199f000-0000-7000-8000-00000000001";
type Sent = { name: string; endpoint: string; signal: AbortSignal; done: (url: string) => void; fail: (error: Error) => void };
type Props = { enabled: boolean; source: boolean; documentId: string };
let sent: Sent[];
let root: Root;
let editor: RefObject<MarkdownEditor | null>;
let images: ReturnType<typeof useImageUpload>;
let markdown: string;

/** A page that holds both views of one text, as the composer does. */
function Host({ initial, ...props }: Props & { initial: string }) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(initial);
  markdown = value;
  images = useImageUpload({ workspaceId: "ws", ...props, editor, textarea, onSourceChange: setValue });
  return createElement("main", images.events, images.feedback, images.button,
    createElement("textarea", { ref: textarea, value, hidden: !props.source, onChange: event => setValue((event.target as HTMLTextAreaElement).value) }));
}

async function open(initial: string, given: Partial<Props> = {}) {
  const host = document.body.appendChild(document.createElement("div"));
  editor = createRef();
  editor.current = await createMarkdownEditor({
    root: host, markdown: initial, className: "kh-editor", ariaLabel: "Content", editable: true, allowImage: src => src.startsWith("/"),
    onUserEdit: () => {}, onMarkdown: () => {},
  });
  const view = editor.current.action(ctx => ctx.get(editorViewCtx));
  view.setProps({ handleScrollToSelection: () => true });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  let props: Props = { enabled: true, source: false, documentId: "doc", ...given };
  const step = (run: () => unknown = () => {}) => act(async () => { await run(); await settle(); await settle(); });
  const draw = (next: Partial<Props> = {}) => step(() => { props = { ...props, ...next }; root.render(createElement(Host, { initial, ...props })); });
  await draw();
  await vi.waitFor(() => step()); // The Markdown tools arrive on demand.
  const field = document.querySelector("textarea")!;
  const picker = () => document.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
  return {
    view, field, step, draw, picker,
    caret: (position: number) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, position))),
    choose: (...names: string[]) => step(() => {
      Object.defineProperty(picker(), "files", { configurable: true, value: names.map(file) });
      picker().dispatchEvent(new Event("change", { bubbles: true }));
    }),
    cards: () => Array.from(document.querySelectorAll('[role="group"]'), card => card.getAttribute("aria-label")),
    inText: () => Array.from(view.dom.querySelectorAll('[role="group"]'), card => card.getAttribute("aria-label")),
    alerts: () => Array.from(document.querySelectorAll('[role="alert"]'), alert => alert.textContent),
    press: (name: string) => step(() => Array.from(document.querySelectorAll("button")).find(button => (button.getAttribute("aria-label") ?? button.textContent) === name)!.click()),
  };
}
const arrive = (index: number, number = index + 1) => act(async () => { sent[index].done(ASSET + number); await settle(); await settle(); });
const refuse = (index: number, failure = new UploadFailure("No connection.", true)) => act(async () => { sent[index].fail(failure); await settle(); });
const text = () => editor.current!.getMarkdown().trim();
const paste = (target: Element, ...files: File[]) => {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { files, items: [], types: ["Files"], getData: () => "" } });
  target.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  sent = [];
  steps.toast.mockClear();
  steps.check.mockImplementation(async ({ name }: File) => name.endsWith(".gif") ? null : facts);
  steps.prepare.mockImplementation(async (given: File) => new Blob([given.name]));
  steps.send.mockImplementation(async (endpoint: string, image: Blob, signal: AbortSignal) => {
    const name = await image.text();
    return new Promise((done, fail) => {
      signal.addEventListener("abort", () => fail(signal.reason));
      sent.push({ name, endpoint, signal, done, fail });
    });
  });
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:made"), revokeObjectURL: vi.fn() });
});
afterEach(async () => {
  await act(async () => root.unmount());
  await editor.current?.destroy();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("choosing pictures", () => {
  it("puts each in as it arrives, and saving waits for the last", async () => {
    const page = await open("Before after\n");
    page.caret(7);
    await page.choose("a.jpg", "b.jpg");
    expect([page.inText(), images.uploading, text()]).toEqual([["a.jpg", "b.jpg"], true, "Before after"]);
    const saved = vi.fn();
    void images.uploadFlight.current!.then(saved);
    await arrive(0);
    expect([text(), saved.mock.calls.length]).toEqual([`Before![a](${ASSET}1) after`, 0]);
    await arrive(1);
    expect([text(), saved.mock.calls.length, images.uploading]).toEqual([`Before![a](${ASSET}1)![b](${ASSET}2) after`, 1, false]);
    expect(sent.map(({ endpoint }) => endpoint)).toEqual(Array(2).fill("/api/workspaces/ws/images?documentId=doc"));
  });

  it("goes on while others are on their way, and stands behind them", async () => {
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("a.jpg");
    expect(page.picker().disabled).toBe(false);
    await page.choose("b.jpg");
    await arrive(0);
    await arrive(1);
    expect(text()).toBe(`Text![a](${ASSET}1)![b](${ASSET}2)`);
  });

  it("names the files nothing can be done with, and the others carry on", async () => {
    vi.stubGlobal("OffscreenCanvas", class {});
    vi.stubGlobal("Worker", class {});
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("one.gif", "a.jpg", "two.gif");
    expect(page.alerts()).toEqual([expect.stringMatching(/one\.gif.*two\.gif.*PNG, JPEG, WebP or HEIC.*50 MiB.*120 megapixels.*4 MiB/)]);
    await arrive(0);
    expect(text()).toBe(`Text![a](${ASSET}1)`);
    await page.press("Dismiss");
    expect(page.alerts()).toEqual([]);
  });

  it("keeps a picture that has no place, and Retry puts it at the cursor", async () => {
    const page = await open("Text\n\n```\ncode\n```\n");
    page.caret(9);
    await page.choose("a.jpg");
    expect([page.alerts(), page.inText(), images.uploading, sent]).toEqual([[expect.stringContaining("Place the cursor in a paragraph")], [], false, []]);
    page.caret(5);
    await page.press("Retry a.jpg");
    expect([page.inText(), page.alerts()]).toEqual([["a.jpg"], []]);
    await arrive(0);
    expect(text()).toContain(`Text![a](${ASSET}1)`);
  });

  it("takes files that are pasted into the text", async () => {
    const page = await open("Text\n");
    page.caret(5);
    let event!: Event;
    await page.step(() => { event = paste(page.field, file("a.jpg")); });
    expect([event.defaultPrevented, page.inText()]).toEqual([true, ["a.jpg"]]);
  });
});

describe("a failed picture", () => {
  it("holds back neither saving nor leaving, and Retry sends it alone", async () => {
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("a.jpg", "b.jpg");
    await refuse(0);
    await arrive(1);
    expect([images.uploading, images.uploadFlight.current, page.alerts(), text()]).toEqual([false, null, ["a.jpg: No connection."], `Text![b](${ASSET}2)`]);
    await page.press("Retry a.jpg");
    await arrive(2, 3);
    expect(text()).toBe(`Text![a](${ASSET}3)![b](${ASSET}2)`);
    expect(steps.prepare).toHaveBeenCalledTimes(2);
  });

  it("is carried to Markdown and back, where it stood", async () => {
    const page = await open("Left right\n");
    page.caret(5);
    await page.choose("a.jpg");
    await refuse(0);
    await page.draw({ source: true });
    expect([page.inText(), page.cards()]).toEqual([[], ["a.jpg"]]);
    await page.draw({ source: false });
    expect(page.inText()).toEqual(["a.jpg"]);
    await page.draw({ source: true });
    await page.press("Retry a.jpg");
    await arrive(1, 1);
    expect(markdown).toBe(`Left![a](${ASSET}1) right\n`);
  });
});

describe("what ends an upload", () => {
  it("is an interruption of the editing, which leaves Retry for when it goes on", async () => {
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("a.jpg");
    await page.draw({ enabled: false });
    expect([sent[0].signal.aborted, images.uploading, page.alerts()]).toEqual([true, false, [expect.stringContaining("Editing was interrupted")]]);
    const retry = () => document.querySelector<HTMLButtonElement>('[aria-label="Retry a.jpg"]')!;
    expect(retry().disabled).toBe(true);
    await page.draw({ enabled: true });
    expect(retry().disabled).toBe(false);
    await page.press("Retry a.jpg");
    await arrive(1, 1);
    expect(text()).toBe(`Text![a](${ASSET}1)`);
  });

  it("is another version of the note", async () => {
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("a.jpg");
    await page.step(() => { images.invalidateUpload(); editor.current!.replaceMarkdown("Another text\n"); });
    expect([sent[0].signal.aborted, page.alerts(), page.inText(), images.uploading]).toEqual([true, [expect.stringContaining("document changed")], [], false]);
  });

  it.each([
    ["on its way", 0, /interrupted/],
    ["that failed", 1, /An image .*not added/],
  ])("is leaving the page, which says so of a picture %s", async (_, failed, message) => {
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("a.jpg");
    if (failed) await refuse(0);
    steps.toast.mockClear();
    await act(async () => root.unmount());
    expect(steps.toast.mock.calls).toEqual([[expect.objectContaining({ message: expect.stringMatching(message), survivesNavigation: true })]]);
    expect(sent[0].signal.aborted).toBe(true);
    root = createRoot(document.createElement("div"));
  });

  it("says nothing on leaving when there is nothing to say", async () => {
    const page = await open("Text\n");
    page.caret(5);
    await page.choose("a.jpg");
    await arrive(0);
    await page.draw({ documentId: "another" });
    expect(steps.toast).not.toHaveBeenCalled();
  });
});

describe("leaving by a link", () => {
  it("waits for pictures on their way, and not for those that failed", async () => {
    const page = await open("Text\n");
    const link = document.body.appendChild(Object.assign(document.createElement("a"), { href: "/elsewhere" }));
    const follow = () => {
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      link.addEventListener("click", event => event.preventDefault(), { once: true });
      const held = vi.spyOn(click, "stopPropagation");
      link.dispatchEvent(click);
      return held.mock.calls.length > 0;
    };
    page.caret(5);
    await page.choose("a.jpg");
    expect(follow()).toBe(true);
    expect(steps.toast).toHaveBeenCalledWith({ message: "Wait for the image upload to finish or cancel it before leaving this note." });
    await refuse(0);
    expect(follow()).toBe(false);
  });
});

describe("replacing an image", () => {
  const old = `![Old](${ASSET}0)`;
  const replacement = (insert = vi.fn(() => true)) => Object.assign(insert, { position: () => 2 as number | null });

  it("shows the card beside the old picture, and hands the new one over", async () => {
    const page = await open(old + "\n");
    const insert = replacement();
    await page.step(() => images.replace!(file("new.jpg"), insert));
    expect([page.inText(), images.replace]).toEqual([["new.jpg"], undefined]);
    await arrive(0);
    expect(insert).toHaveBeenCalledWith([{ url: ASSET + 1, alt: "new" }]);
    expect([page.inText(), images.uploading]).toEqual([[], false]);
  });

  it("says so when the old picture went while the new one was being chosen", async () => {
    const page = await open(old + "\n");
    await page.step(() => images.replace!(file("new.jpg"), Object.assign(() => true, { position: () => null })));
    expect([page.cards(), page.alerts()]).toEqual([[], [expect.stringContaining("Nothing was replaced")]]);
  });

  it("leaves the old picture when it fails, and when that is gone it says so", async () => {
    const page = await open(old + "\n");
    await page.step(() => images.replace!(file("new.jpg"), replacement()));
    await refuse(0);
    expect([text(), page.alerts()]).toEqual([old, ["new.jpg: No connection."]]);
    await page.press("Remove new.jpg");
    await page.step(() => images.replace!(file("new.jpg"), replacement(vi.fn(() => false))));
    await arrive(1);
    expect([text(), page.alerts()]).toEqual([old, [expect.stringContaining("changed")]]);
    expect(document.querySelector('[aria-label="Retry new.jpg"]')).toBeNull();
  });

  it("is not sent again once the old picture has changed", async () => {
    const page = await open(old + "\n");
    let position: number | null = 2;
    await page.step(() => images.replace!(file("new.jpg"), Object.assign(() => true, { position: () => position })));
    await refuse(0);
    position = null;
    await page.press("Retry new.jpg");
    expect([sent.length, page.alerts()]).toEqual([1, [expect.stringContaining("Nothing was replaced.")]]);
    expect(document.querySelector('[aria-label="Retry new.jpg"]')).toBeNull();
  });

  it("does not become an insertion beside the old picture in the Markdown view", async () => {
    const page = await open(old + "\n");
    await page.step(() => images.replace!(file("new.jpg"), replacement()));
    await refuse(0);
    await page.draw({ source: true });
    expect([page.inText(), page.alerts()]).toEqual([[], [expect.stringContaining("Nothing was replaced.")]]);
    expect(document.querySelector('[aria-label="Retry new.jpg"]')).toBeNull();
  });
});

it("does not break up what is being composed", async () => {
  const page = await open("Text\n");
  page.caret(5);
  await page.choose("a.jpg");
  const compose = (type: string) => page.step(() => { page.field.dispatchEvent(new CompositionEvent(type, { bubbles: true, data: "ㄊ" })); });
  await compose("compositionstart");
  await compose("compositionupdate");
  await arrive(0);
  await page.step(() => new Promise(resolve => setTimeout(resolve, 250)));
  expect([text(), images.uploading]).toEqual(["Text", true]);
  await compose("compositionend");
  await page.step(() => new Promise(resolve => setTimeout(resolve, 200)));
  expect([text(), images.uploading]).toEqual([`Text![a](${ASSET}1)`, false]);
});

describe("taking a photo", () => {
  const device = (touch: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && /coarse/.test(query), addEventListener: () => {}, removeEventListener: () => {} }));

  it("is offered where the device is held, and feeds the same path", async () => {
    device(true);
    const page = await open("Text\n");
    page.caret(5);
    const camera = document.querySelector<HTMLInputElement>('input[capture="environment"]')!;
    expect(camera.accept).toBe("image/*");
    const click = vi.spyOn(camera, "click").mockImplementation(() => {});
    await page.press("Take photo");
    expect(click).toHaveBeenCalledOnce();
    Object.defineProperty(camera, "files", { value: [file("image.jpg")] });
    await page.step(() => camera.dispatchEvent(new Event("change", { bubbles: true })));
    expect(page.inText()).toEqual(["image.jpg"]);
  });

  it("is not offered on a desktop", async () => {
    device(false);
    await open("Text\n");
    expect([document.querySelector("input[capture]"), document.querySelector('[aria-label="Take photo"]')]).toEqual([null, null]);
  });
});

describe("what the picker offers", () => {
  const browser = window.navigator;
  const offered = async (given: { vendor?: string; maxTouchPoints?: number }, prepares = true) => {
    if (prepares) for (const name of ["OffscreenCanvas", "Worker"]) vi.stubGlobal(name, class {});
    vi.stubGlobal("navigator", new Proxy(browser, { get: (target, key) => key in given ? given[key as "vendor"] : Reflect.get(target, key) }));
    const page = await open("Text\n");
    const click = vi.spyOn(page.picker(), "click").mockImplementation(() => {});
    await page.press("Insert image");
    expect(click).toHaveBeenCalledOnce();
    return page.picker().accept;
  };
  it("includes HEIC, by its type and by its extension", async () => {
    expect(await offered({})).toBe("image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif");
  });
  it("leaves it out on an iPhone, which then hands over a JPEG", async () => {
    expect(await offered({ vendor: "Apple Computer, Inc.", maxTouchPoints: 5 })).toBe("image/png,image/jpeg,image/webp");
    await act(async () => root.unmount());
    expect(await offered({ vendor: "Apple Computer, Inc.", maxTouchPoints: 0 })).toContain("image/heic");
  });
  it("leaves it out where the browser cannot convert it", async () => {
    expect(await offered({}, false)).toBe("image/png,image/jpeg,image/webp");
  });
});
