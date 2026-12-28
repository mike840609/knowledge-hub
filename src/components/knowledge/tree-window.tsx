import { useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import type { KnowledgeTreeNode } from "@/lib/knowledge-navigation";

type Entry = { index: number; size: number };
export type TreeLayout = { rows: Map<string, Entry>; order: string[]; selected?: string };
const BUFFER = 6;

// Keep the nested lists (including folder drop targets) intact. Count a whole
// collapsed branch as one row, and the empty-folder message as a second row.
export function treeLayout(roots: KnowledgeTreeNode[], collapsed: ReadonlySet<string>, selected?: string): TreeLayout {
  const layout: TreeLayout = { rows: new Map(), order: [] };
  let index = 0;
  function visit({ item, children }: KnowledgeTreeNode) {
    const start = index++;
    layout.order.push(item.id);
    if (item.type === "document" && item.documentId === selected) layout.selected = item.id;
    if (item.type === "folder" && !collapsed.has(item.id)) {
      if (children.length) children.forEach(visit);
      else index++;
    }
    layout.rows.set(item.id, { index: start, size: index - start });
  }
  roots.forEach(visit);
  return layout;
}

/** The one row Tab stops at: the row last in focus while it is shown, else the open document's, else the first. */
export function tabStop({ rows, order, selected }: TreeLayout, active: string | null): string | undefined {
  return active && rows.has(active) ? active : selected ?? order[0];
}

export type TreeWindow = { layout: TreeLayout; start: number; end: number; pins: number[] };

/** `layout` is undefined for a tree short enough to be drawn whole. */
export function useTreeWindow(
  ref: RefObject<HTMLUListElement | null>, layout: TreeLayout | undefined, active: string | undefined, dragging: string | null,
): TreeWindow | undefined {
  const [range, setRange] = useState({ start: 0, end: 34 });
  useLayoutEffect(() => {
    const tree = ref.current;
    const nav = tree?.closest("nav");
    if (!tree || !nav || !layout) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const viewport = nav.getBoundingClientRect();
      if (!viewport.height) return;
      const offset = viewport.top - tree.getBoundingClientRect().top;
      const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) / 8;
      const stride = parseFloat(getComputedStyle(tree).getPropertyValue("--kh-rail-row-height")) + gap;
      if (!(stride > 0)) return;
      const start = Math.max(0, Math.floor(offset / stride) - BUFFER);
      const end = Math.ceil((offset + viewport.height) / stride) + BUFFER;
      setRange(last => last.start === start && last.end === end ? last : { start, end });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    resize.observe(tree);
    resize.observe(nav);
    // Sources above this tree can expand without resizing the scroller.
    const changes = new MutationObserver(schedule);
    changes.observe(nav, { childList: true, subtree: true, attributeFilter: ["hidden"] });
    nav.addEventListener("scroll", schedule, { passive: true });
    // The initial range already covers a desktop viewport. Coalesce the
    // first measurement with resize and selection reveal instead of forcing
    // a second synchronous render of every row during the mount.
    schedule();
    return () => {
      resize.disconnect();
      changes.disconnect();
      nav.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
    };
  }, [ref, layout]);
  if (!layout) return;
  const { order, rows } = layout;
  const current = Math.max(0, active ? order.indexOf(active) : 0);
  // The existing arrow-key handler walks the DOM. Both neighbours of
  // the focused row must exist even after scrolling it out of the window.
  const pins = [layout.selected, dragging, ...order.slice(Math.max(0, current - 1), current + 2)]
    .flatMap(id => id && rows.has(id) ? [rows.get(id)!.index] : []);
  return { layout, pins, ...range };
}

export function renderTreeRows(nodes: KnowledgeTreeNode[], view: TreeWindow | undefined,
  render: (node: KnowledgeTreeNode, position: number) => ReactNode) {
  if (!view) return nodes.map(render);
  const result: ReactNode[] = [];
  let skipped = 0;
  function spacer(key: number) {
    if (!skipped) return;
    result.push(<li key={"gap-" + key} role="none" aria-hidden="true"
      style={{ height: `calc(${skipped} * (var(--kh-rail-row-height) + 0.125rem) - 0.125rem)` }} />);
    skipped = 0;
  }
  nodes.forEach((node, position) => {
    const { index, size } = view.layout.rows.get(node.item.id)!;
    if ((index >= view.end || index + size <= view.start) &&
        !view.pins.some(pin => index <= pin && pin < index + size)) {
      skipped += size;
      return;
    }
    spacer(position);
    result.push(render(node, position));
  });
  spacer(nodes.length);
  return result;
}
