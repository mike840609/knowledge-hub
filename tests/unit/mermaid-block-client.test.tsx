// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MermaidBlock } from "@/components/knowledge/mermaid-block";
import type { DiagramOutcome } from "@/components/knowledge/mermaid-queue";

// The queue is the other half of this contract and has its own tests. Here it is a stub that records
// what the block asks of it and answers when the test says so.
type Call = { key: object; index: number; source: string; resolve: (outcome: DiagramOutcome) => void };
const stub = vi.hoisted(() => ({
  calls: [] as Call[],
  forgotten: [] as object[],
  theme: "light",
  listeners: new Set<() => void>(),
}));

const UNLOADED = "Diagrams could not be loaded.";

vi.mock("@/components/knowledge/mermaid-queue", () => ({
  DIAGRAM_REASONS: { unloaded: "Diagrams could not be loaded." },
  diagrams: () => ({
    draw: (key: object, index: number, source: string) =>
      new Promise<DiagramOutcome>((resolve) => { stub.calls.push({ key, index, source, resolve }); }),
    forget: (key: object) => { stub.forgotten.push(key); },
  }),
  readTheme: () => stub.theme,
  subscribeTheme: (listener: () => void) => {
    stub.listeners.add(listener);
    return () => { stub.listeners.delete(listener); };
  },
}));

const FLOW = "flowchart LR\n  A --> B";
const SEQUENCE = "sequenceDiagram\n  Alice->>Bob: Hello";
const drawn = (url: string, type = "flowchart-v2"): DiagramOutcome => ({ drawn: { url, type, width: 121, height: 60 } });

/** The code block as the server sends it: the code, and the newline Markdown puts after it. */
const code = (text: string): ReactNode => (
  <div data-code-block>
    <pre><code>{text + "\n"}</code></pre>
  </div>
);

// jsdom lays nothing out. The frame around the picture is as wide as `column` and what it holds as wide as the picture.
const layout = { column: 700, resized: new Set<() => void>() };
const picturesFrame = (element: Element) => element.firstElementChild?.matches("img[data-diagram]") ? element.firstElementChild : null;
vi.stubGlobal("ResizeObserver", class {
  constructor(private readonly callback: () => void) {}
  observe() { layout.resized.add(this.callback); }
  disconnect() { layout.resized.delete(this.callback); }
});
const real = { scrollWidth: Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth")!, clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")! };
beforeEach(() => {
  layout.column = 700;
  layout.resized.clear();
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get(this: Element) { return picturesFrame(this) ? layout.column : 0; } });
  Object.defineProperty(Element.prototype, "scrollWidth", { configurable: true, get(this: Element) { return Math.max(this.clientWidth, Number(picturesFrame(this)?.getAttribute("width") ?? 0)); } });
});
afterEach(() => { Object.defineProperties(Element.prototype, real); });

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stub.calls = [];
  stub.forgotten = [];
  stub.theme = "light";
  stub.listeners.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function show(children: ReactNode) {
  await act(async () => { root.render(<MermaidBlock>{children}</MermaidBlock>); });
}

/** The server sends other Markdown into the same position: the same block, new children. */
const resend = show;

async function answer(call: Call, outcome: DiagramOutcome) {
  await act(async () => { call.resolve(outcome); });
}

async function changeTheme(theme: string) {
  stub.theme = theme;
  await act(async () => { stub.listeners.forEach((listener) => listener()); });
}

const figure = () => container.querySelector("figure")!;
const picture = () => container.querySelector<HTMLImageElement>("img[data-diagram]");
const reasonLine = () => container.querySelector("[data-diagram-reason]");
const disclosure = () => container.querySelector("details")!;
const summary = () => container.querySelector("summary")!;

describe("a mermaid block, once its drawing arrives", () => {
  it("shows the drawing as an image of the size and kind it was given, closes the source and calls it Source", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], drawn("blob:one", "flowchart-v2"));
    const image = picture()!;
    expect(image.getAttribute("src")).toBe("blob:one");
    expect(image.getAttribute("width")).toBe("121");
    expect(image.getAttribute("height")).toBe("60");
    expect(image.getAttribute("alt")).toBe("Diagram (flowchart-v2). Its source follows.");
    expect(disclosure().open).toBe(false);
    expect(summary().textContent).toBe("Source");
    expect(summary().classList.contains("hidden")).toBe(false);
    expect(reasonLine()).toBeNull();
  });

  it("keeps the large window until a drawing fails and the source needs its full height", async () => {
    await act(async () => { root.render(<MermaidBlock large>{code(FLOW)}</MermaidBlock>); });
    expect(figure().dataset.diagramWindow).toBe("pending");
    await answer(stub.calls[0], drawn("blob:large"));
    expect(figure().dataset.diagramWindow).toBe("drawn");
    expect(figure().querySelector('[aria-label="Expand diagram"]')).not.toBeNull();
    await changeTheme("dark");
    await answer(stub.calls[1], { reason: "Unavailable" });
    expect(figure().dataset.diagramWindow).toBeUndefined();
    expect(disclosure().open).toBe(true);
  });

  it("is the code block it was until then: open, with its summary hidden", async () => {
    await show(code(FLOW));
    expect(picture()).toBeNull();
    expect(disclosure().open).toBe(true);
    expect(summary().classList.contains("hidden")).toBe(true);
  });

  it("says why it is not drawn, as text, and stays the code block it was", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], { reason: "Could not draw this diagram: <b>bad</b>" });
    expect(reasonLine()!.textContent).toBe("Could not draw this diagram: <b>bad</b>");
    expect(reasonLine()!.children.length).toBe(0);
    expect(picture()).toBeNull();
    expect(disclosure().open).toBe(true);
    expect(summary().classList.contains("hidden")).toBe(true);
  });

  it("keeps the code block's own nodes, because a comment is anchored in them", async () => {
    await show(code(FLOW));
    const pre = container.querySelector("pre");
    const text = container.querySelector("code")!.firstChild;
    await answer(stub.calls[0], drawn("blob:one"));
    expect(container.querySelector("pre")).toBe(pre);
    expect(container.querySelector("code")!.firstChild).toBe(text);
    expect(pre!.closest("details")).toBe(disclosure());
  });
});

// Fixes from the interface review, §10 (2026-12-27): five boxes in a row were cut at the column's edge without a sign,
// because Expand was offered by how long a diagram takes to lay out.
describe("a diagram and the width it is given", () => {
  const sized = (width: number): DiagramOutcome => ({ drawn: { url: "blob:sized", type: "flowchart-v2", width, height: 60 } });
  const frame = () => picture()!.parentElement!;
  const expand = () => container.querySelector('[aria-label="Expand diagram"]');
  const widen = async (column: number) => { layout.column = column; await act(async () => { layout.resized.forEach((callback) => callback()); }); };

  it("can be enlarged where it is wider than the column, and scrolled from the keyboard", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], sized(900));
    expect(expand()).not.toBeNull();
    expect(frame().getAttribute("role")).toBe("region");
    expect(frame().getAttribute("aria-label")).toBe("Diagram");
    expect(frame().getAttribute("tabindex")).toBe("0");
  });

  it("is a picture and nothing more where it fits", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], sized(600));
    expect(expand()).toBeNull();
    expect(frame().hasAttribute("role")).toBe(false);
    expect(frame().hasAttribute("tabindex")).toBe(false);
  });

  it("is measured again when the column changes, and does not take Expand away once it is there", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], sized(600));
    await widen(390);
    expect(expand()).not.toBeNull();
    expect(frame().getAttribute("tabindex")).toBe("0");
    // Its dialog may be open while the window is widened, and a button under the hand must not go.
    const button = expand();
    await widen(1200);
    expect(expand()).toBe(button);
    expect(frame().hasAttribute("tabindex")).toBe(false);
  });

  it("is scrolled from the keyboard in the large window too", async () => {
    await act(async () => { root.render(<MermaidBlock large>{code(FLOW)}</MermaidBlock>); });
    await answer(stub.calls[0], sized(900));
    expect(frame().getAttribute("tabindex")).toBe("0");
    await widen(1200);
    expect(frame().hasAttribute("tabindex")).toBe(false);
    expect(expand()).not.toBeNull();
  });
});

describe("what a mermaid block asks to have drawn", () => {
  it("is its code as written, without the newline Markdown adds, for its own element", async () => {
    await show(code(FLOW));
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].source).toBe(FLOW);
    expect(stub.calls[0].key).toBe(figure());
  });

  it("carries its place among the page's diagrams", async () => {
    await act(async () => {
      root.render(<><MermaidBlock>{code(FLOW)}</MermaidBlock><MermaidBlock>{code(SEQUENCE)}</MermaidBlock></>);
    });
    const byIndex = new Map(stub.calls.map((call) => [call.index, call.source]));
    expect(byIndex.get(0)).toBe(FLOW);
    expect(byIndex.get(1)).toBe(SEQUENCE);
  });

  it("is asked again when the server sends other source into the same place, and the new drawing replaces the old", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], drawn("blob:flow"));
    expect(picture()!.getAttribute("src")).toBe("blob:flow");

    await resend(code(SEQUENCE));
    expect(stub.calls).toHaveLength(2);
    expect(stub.calls[1].source).toBe(SEQUENCE);
    expect(stub.calls[1].key).toBe(stub.calls[0].key);
    // Until the replacement arrives the old picture stays, as it does for a theme.
    expect(picture()!.getAttribute("src")).toBe("blob:flow");
    expect(container.querySelector("code")!.textContent).toBe(SEQUENCE + "\n");

    await answer(stub.calls[1], drawn("blob:sequence", "sequence"));
    expect(picture()!.getAttribute("src")).toBe("blob:sequence");
    expect(picture()!.getAttribute("alt")).toBe("Diagram (sequence). Its source follows.");
  });

  it("is not asked again when it renders again with the very same code block", async () => {
    const same = code(FLOW);
    await show(same);
    await answer(stub.calls[0], drawn("blob:one"));
    // The block's own state update was one re-render; the parent sending the same element is another.
    await show(same);
    await show(same);
    expect(stub.calls).toHaveLength(1);
    expect(picture()!.getAttribute("src")).toBe("blob:one");
  });

  it("is not asked again when the server sends the same source again, as every refresh does, and an opened source stays open", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], drawn("blob:one"));
    disclosure().open = true;
    // A new element each time, holding the same code: what `router.refresh()` sends when nothing changed.
    await resend(code(FLOW));
    await resend(code(FLOW));
    expect(stub.calls).toHaveLength(1);
    expect(picture()!.getAttribute("src")).toBe("blob:one");
    expect(disclosure().open).toBe(true);
  });

  it("still shows its first drawing when the same source is sent again before that drawing has arrived", async () => {
    await show(code(FLOW));
    await resend(code(FLOW));
    expect(stub.calls).toHaveLength(1);
    await answer(stub.calls[0], drawn("blob:one"));
    expect(picture()!.getAttribute("src")).toBe("blob:one");
    expect(disclosure().open).toBe(false);
  });

  it("is asked again when its place among the page's diagrams changes, though its source has not: the fifty count by place", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], drawn("blob:one"));
    expect(stub.calls[0].index).toBe(0);
    const earlier = document.createElement("figure");
    earlier.setAttribute("data-mermaid", "");
    document.body.insertBefore(earlier, container);
    try {
      await resend(code(FLOW));
      expect(stub.calls).toHaveLength(2);
      expect(stub.calls[1].index).toBe(1);
      expect(stub.calls[1].source).toBe(FLOW);
    } finally {
      earlier.remove();
    }
  });

  it("is asked again after Mermaid could not be loaded: that is not an answer about this source", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], { reason: UNLOADED });
    expect(reasonLine()!.textContent).toBe(UNLOADED);
    await resend(code(FLOW));
    expect(stub.calls).toHaveLength(2);
    await answer(stub.calls[1], drawn("blob:one"));
    expect(picture()!.getAttribute("src")).toBe("blob:one");
    expect(reasonLine()).toBeNull();
  });

  it("is not asked again for the same source after any other reason: the answer would be the same", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], { reason: "Could not draw this diagram: Parse error" });
    await resend(code(FLOW));
    expect(stub.calls).toHaveLength(1);
    expect(reasonLine()!.textContent).toBe("Could not draw this diagram: Parse error");
  });

  it("is asked again when it is mounted a second time, as React's strict mode does, and that drawing is shown", async () => {
    await act(async () => { root.render(<StrictMode><MermaidBlock>{code(FLOW)}</MermaidBlock></StrictMode>); });
    // The first mount was given back to the queue (`forget`), so its request is one the queue will not draw.
    expect(stub.forgotten).toEqual([figure()]);
    expect(stub.calls).toHaveLength(2);
    await answer(stub.calls[0], { reason: "This kind of diagram cannot be drawn here yet." });
    expect(reasonLine()).toBeNull();
    await answer(stub.calls[1], drawn("blob:one"));
    expect(picture()!.getAttribute("src")).toBe("blob:one");
  });

  it("is asked again when the theme changes, and a source the reader opened stays open", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], drawn("blob:light"));
    disclosure().open = true;

    await changeTheme("dark");
    expect(stub.calls).toHaveLength(2);
    expect(stub.calls[1].source).toBe(FLOW);
    await answer(stub.calls[1], drawn("blob:dark"));
    expect(picture()!.getAttribute("src")).toBe("blob:dark");
    expect(disclosure().open).toBe(true);
  });

  it("opens the source and shows why when the new source of a drawn block cannot be drawn", async () => {
    await show(code(FLOW));
    await answer(stub.calls[0], drawn("blob:flow"));
    expect(disclosure().open).toBe(false);

    await resend(code("flowchart LR\n  A[Unclosed --> B"));
    await answer(stub.calls[1], { reason: "Could not draw this diagram: Parse error" });
    expect(picture()).toBeNull();
    expect(reasonLine()!.textContent).toBe("Could not draw this diagram: Parse error");
    expect(disclosure().open).toBe(true);
    expect(summary().classList.contains("hidden")).toBe(true);
  });
});

describe("a drawing that is no longer wanted", () => {
  it("is not shown when it arrives after a newer request", async () => {
    await show(code(FLOW));
    await changeTheme("dark");
    const [first, second] = stub.calls;

    await answer(second, drawn("blob:dark"));
    await answer(first, drawn("blob:light"));
    expect(picture()!.getAttribute("src")).toBe("blob:dark");
  });

  it("is not shown when it arrives before the newer one does", async () => {
    await show(code(FLOW));
    await changeTheme("dark");
    const [first, second] = stub.calls;

    await answer(first, drawn("blob:light"));
    expect(picture()).toBeNull();
    await answer(second, drawn("blob:dark"));
    expect(picture()!.getAttribute("src")).toBe("blob:dark");
  });

  it("is given back when the block leaves the page", async () => {
    await show(code(FLOW));
    const element = figure();
    await act(async () => root.render(<></>));
    expect(stub.forgotten).toEqual([element]);
  });
});

it("reserves the last measured height across a reader-to-editor remount", async () => {
  await show(code(FLOW));
  Object.defineProperty(figure(), "offsetHeight", { value: 410 });
  await answer(stub.calls[0], drawn("blob:one"));
  await act(async () => root.render(null));
  await show(code(FLOW));
  expect(figure().style.minHeight).toBe("410px");
  await answer(stub.calls[1], drawn("blob:two"));
  expect(figure().style.minHeight).toBe("");
});
