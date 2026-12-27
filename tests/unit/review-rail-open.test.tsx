// @vitest-environment jsdom
import { act, useLayoutEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReviewRailOpen } from "@/components/knowledge/review-rail-mode";

/**
 * Whether the discussions are shown, and as what (2026-12-27-ui-review-fixes-design.md §2, §8). The stylesheet
 * says whether there is room for a rail; here an inline `--review-rail` stands in for it.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Rail = ReturnType<typeof useReviewRailOpen>;
let rail: Rail;
let committed: { open: boolean; inline: boolean }[];

function Panel({ opens, room }: { opens?: () => boolean; room: boolean }) {
  const reading = useRef<HTMLDivElement>(null);
  rail = useReviewRailOpen(reading, opens);
  const { open, inline } = rail;
  // Runs after the hook's own: what the browser would paint is the last of these.
  useLayoutEffect(() => { committed.push({ open, inline }); });
  return <div className="kh-review-document" style={{ "--review-rail": room ? "inline" : "drawer" } as React.CSSProperties}
    data-review-open={open ? "" : undefined} data-review-inline={inline ? "" : undefined} suppressHydrationWarning><div ref={reading} /></div>;
}

let host: HTMLElement;
let root: Root;
const show = async (props: { opens?: () => boolean; room: boolean }) => {
  await act(async () => root.render(<Panel {...props} />));
  await act(async () => { window.dispatchEvent(new Event("resize")); });
};
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  committed = [];
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("discussions that open with the document", () => {
  it("are open in the first frame that is painted", async () => {
    await act(async () => root.render(<Panel room opens={() => true} />));
    expect(committed.at(-1)).toEqual({ open: true, inline: true });
    expect(rail.open).toBe(true);
  });

  it("wait where there is no room for them, without a drawer over the page", async () => {
    await show({ room: false, opens: () => true });
    expect(rail).toMatchObject({ open: false, inline: false });
    await show({ room: true, opens: () => true });
    expect(rail).toMatchObject({ open: true, inline: true });
  });

  it("take over the room the pre-paint script made, and give it back when they do not open after all", async () => {
    await act(async () => root.unmount());
    host.innerHTML = renderToString(<Panel room opens={() => false} />);
    const reviewed = host.firstElementChild as HTMLElement;
    reviewed.setAttribute("data-review-open", "");
    reviewed.setAttribute("data-review-inline", "");
    const { hydrateRoot } = await import("react-dom/client");
    await act(async () => { root = hydrateRoot(host, <Panel room opens={() => false} />); });
    expect(reviewed.hasAttribute("data-review-open")).toBe(false);
    expect(reviewed.hasAttribute("data-review-inline")).toBe(true);
  });
});

describe("an open rail that loses its room", () => {
  it("steps aside, and is back with the room", async () => {
    await show({ room: true });
    await act(async () => rail.change(true));
    expect(rail.open).toBe(true);
    await show({ room: false });
    expect(rail).toMatchObject({ open: false, inline: false });
    await show({ room: true });
    expect(rail).toMatchObject({ open: true, inline: true });
  });

  it("opens as a drawer only when it is asked for, and closing that leaves the rail for later", async () => {
    await show({ room: true });
    await act(async () => rail.change(true));
    await show({ room: false });
    await act(async () => rail.change(true));
    expect(rail).toMatchObject({ open: true, inline: false });
    await act(async () => rail.change(false));
    expect(rail.open).toBe(false);
    await show({ room: true });
    expect(rail.open).toBe(true);
  });

  it("stays closed once it was closed as a rail", async () => {
    await show({ room: true });
    await act(async () => rail.change(true));
    await act(async () => rail.change(false));
    await show({ room: false });
    await show({ room: true });
    expect(rail.open).toBe(false);
  });
});

it("a drawer that gets the room is a rail from then on", async () => {
  await show({ room: false });
  await act(async () => rail.change(true));
  await show({ room: true });
  expect(rail).toMatchObject({ open: true, inline: true });
  await show({ room: false });
  expect(rail.open).toBe(false);
});
