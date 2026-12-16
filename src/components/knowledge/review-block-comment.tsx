"use client";
import { useReviewDomVersion } from "./review-dom-version";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MessageSquarePlus } from "lucide-react";
import type { ReviewAnchor } from "@/modules/knowledge/domain/document-review";
import { reviewBlockAnchor } from "./review-selection";

/** Review styling inside the editor is owned by its decoration plugin. */
export function setReviewBlockSelected(element: HTMLElement, selected: boolean) {
  const editor = element.closest<HTMLElement>('[contenteditable="true"]');
  const event = new CustomEvent("kh:review-block-selected", { cancelable: true, detail: { element, selected } });
  if (!editor || editor.dispatchEvent(event)) element.classList.toggle("kh-comment-block-selected", selected);
}

const keyOf = (anchor: ReviewAnchor) => anchor.blockPath.join(".");
const FLOATING_THRESHOLD = 100;

/** A comment button beside each paragraph, in the reading column's own right padding: the article
 * keeps its width and nothing moves when they arrive. Siblings of the article, so the Markdown DOM
 * and its canonical comment offsets are untouched. */
export function ReviewBlockComment({ readingRef, markdown, chosen, onChoose }: {
  readingRef: RefObject<HTMLDivElement | null>;
  markdown: string;
  chosen: ReviewAnchor | null;
  /** The anchor for the pressed paragraph. True paints the whole paragraph; false leaves
   * the narrowed selection, which the browser already shows, as the only highlight. */
  onChoose: (anchor: ReviewAnchor, element: HTMLElement) => boolean;
}) {
  const domVersion = useReviewDomVersion();
  const [blocks, setBlocks] = useState<{ element: HTMLElement; anchor: ReviewAnchor }[]>([]);
  const selected = useRef<HTMLElement | null>(null);
  const [hovered, setHovered] = useState<HTMLElement | null>(null);
  // One tab stop for all of them (a roving tabindex): a long document's paragraphs would otherwise
  // be as many stops between the article and what follows it. The arrows move between them.
  const [current, setCurrent] = useState<string>();
  const keyboardMove = useRef(false);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    const reading = readingRef.current;
    const article = reading?.querySelector<HTMLElement>("[data-review-document]");
    if (!reading || !article) return;
    const candidates = Array.from(article.querySelectorAll<HTMLElement>("p[data-review-path],li[data-review-para]"))
      .filter(element => element.tagName !== "LI" || !element.querySelector("p[data-review-path]"))
      .flatMap(element => {
        const anchor = reviewBlockAnchor(element, markdown);
        return anchor ? [{ element, anchor }] : [];
      });
    // Keep the ordered anchors for arrow navigation. Only mounted buttons need geometry.
    const measure = () => setBlocks(candidates.filter(block => !block.element.closest("details:not([open])")));
    const paragraphAt = (event: PointerEvent) => event.target instanceof Element
      ? event.target.closest<HTMLElement>("p[data-review-path],li[data-review-para]") : null;
    // The button stands beside its paragraph, not on it: crossing the gap to it must not take it
    // away. A pointer keeps the last paragraph it was over until it is over another, or leaves.
    const point = (event: PointerEvent) => {
      // Scrolling the focused button into view can fire pointerover under a
      // stationary mouse. Keep the keyboard destination until a real move.
      if (keyboardMove.current && event.type === "pointerover") return;
      if (event.type === "pointermove" && !keyboardMove.current) return;
      keyboardMove.current = false;
      const paragraph = event.pointerType !== "touch" && event.pointerType !== "pen" ? paragraphAt(event) : null;
      if (paragraph) setHovered(paragraph);
    };
    const leave = (event: PointerEvent) => { if (event.pointerType !== "touch" && event.pointerType !== "pen") setHovered(null); };
    let pending: { pointerId: number; x: number; y: number; element: HTMLElement | null } | null = null;
    let revealTimer: number | undefined;
    const touchDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
      window.clearTimeout(revealTimer);
      pending = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, element: paragraphAt(event) };
    };
    const touchMove = (event: PointerEvent) => {
      if (pending && event.pointerId === pending.pointerId && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10) pending = null;
    };
    const touchCancel = (event: PointerEvent) => { if (pending?.pointerId === event.pointerId) pending = null; };
    const touchUp = (event: PointerEvent) => {
      if (!pending || event.pointerId !== pending.pointerId) return;
      const element = pending.element;
      pending = null;
      // Let the original tap and its click finish before revealing a control under it.
      revealTimer = window.setTimeout(() => { if (element?.isConnected) setHovered(element); }, 0);
    };
    article.addEventListener("pointerover", point);
    article.addEventListener("pointermove", point);
    reading.addEventListener("pointerleave", leave);
    article.addEventListener("pointerdown", touchDown);
    window.addEventListener("pointermove", touchMove, true);
    window.addEventListener("pointerup", touchUp, true);
    window.addEventListener("pointercancel", touchCancel, true);
    const observer = new ResizeObserver(measure);
    observer.observe(article);
    measure();
    return () => {
      observer.disconnect();
      window.clearTimeout(revealTimer);
      article.removeEventListener("pointerover", point);
      article.removeEventListener("pointermove", point);
      reading.removeEventListener("pointerleave", leave);
      article.removeEventListener("pointerdown", touchDown);
      window.removeEventListener("pointermove", touchMove, true);
      window.removeEventListener("pointerup", touchUp, true);
      window.removeEventListener("pointercancel", touchCancel, true);
    };
  }, [readingRef, markdown, domVersion]);
  useEffect(() => {
    if (!chosen && selected.current) {
      setReviewBlockSelected(selected.current, false);
      selected.current = null;
    }
  }, [chosen]);
  useEffect(() => () => { if (selected.current) setReviewBlockSelected(selected.current, false); }, [markdown]);
  const floating = blocks.length >= FLOATING_THRESHOLD;
  const { enabled, byElement, byKey } = useMemo(() => {
    const byElement = new Map(blocks.map(block => [block.element, block]));
    const byKey = new Map(blocks.map(block => [keyOf(block.anchor), block]));
    const enabled = chosen ? (byKey.has(keyOf(chosen)) ? [keyOf(chosen)] : []) : [...byKey.keys()];
    return { enabled, byElement, byKey };
  }, [blocks, chosen]);
  const stop = current && enabled.includes(current) ? current : enabled[0];
  const active = (hovered && !chosen ? byElement.get(hovered) : undefined) ?? byKey.get(stop);
  const mounted = useMemo(() => floating ? (active ? [active] : []) : blocks, [floating, active, blocks]);
  const scrollOnMove = useRef(false);
  const [focused, setFocused] = useState(false);
  // The floating control has no pointer target until a paragraph is hovered.
  // Avoid forcing layout for its invisible default position after every edit.
  const needsPosition = !floating || focused || !!chosen || hovered === active?.element;
  useLayoutEffect(() => {
    const reading = readingRef.current;
    if (!reading || !mounted.length || !needsPosition) return;
    const origin = reading.getBoundingClientRect().top;
    const rects = mounted.map(block => block.element.getBoundingClientRect());
    mounted.forEach(({ anchor }, index) => {
      const button = buttons.current.get(keyOf(anchor));
      const zone = button?.parentElement;
      if (!zone) return;
      zone.style.top = `${rects[index].top - origin}px`;
      zone.style.height = `${Math.max(24, rects[index].height)}px`;
      if (scrollOnMove.current) button?.scrollIntoView?.({ block: "nearest" });
    });
    scrollOnMove.current = false;
  }, [mounted, readingRef, needsPosition]);
  const move = (key: string) => {
    if (floating) {
      // The same focused button moves to the next paragraph.
      keyboardMove.current = true;
      scrollOnMove.current = true;
      setHovered(null);
    } else buttons.current.get(key)?.focus();
    setCurrent(key);
  };
  return <div className="kh-block-comment-controls pointer-events-none absolute inset-0" role={blocks.length ? "toolbar" : undefined} aria-orientation={blocks.length ? "vertical" : undefined} aria-label={blocks.length ? "Paragraph comments" : undefined}
    onKeyDown={event => {
      const at = enabled.indexOf((event.target as HTMLElement).dataset.reviewBlock ?? "");
      if (at < 0) return;
      const next = event.key === "ArrowDown" ? enabled[Math.min(at + 1, enabled.length - 1)] : event.key === "ArrowUp" ? enabled[Math.max(at - 1, 0)]
        : event.key === "Home" ? enabled[0] : event.key === "End" ? enabled[enabled.length - 1] : undefined;
      if (!next) return;
      event.preventDefault();
      if (next !== enabled[at]) move(next);
    }}>
    {mounted.map(({ element, anchor }) => <div key={floating ? "floating" : keyOf(anchor)}
      className="kh-block-comment-zone absolute" data-hovered={hovered === element ? "" : undefined}>
      <button type="button" ref={button => { if (button) buttons.current.set(keyOf(anchor), button); else buttons.current.delete(keyOf(anchor)); }} data-review-block={keyOf(anchor)}
        tabIndex={floating || keyOf(anchor) === stop ? 0 : -1} onFocus={() => {
          if (floating) { scrollOnMove.current = true; setFocused(true); }
          setCurrent(keyOf(anchor));
        }} onBlur={() => setFocused(false)}
        disabled={!!chosen && keyOf(chosen) !== keyOf(anchor)} aria-label={`Comment on paragraph: ${anchor.exact.slice(0, 80)}`}
        className="kh-block-comment-button kh-focus-ring flex size-6 items-center justify-center rounded-sm text-kh-text-muted hover:bg-kh-bg-selected hover:text-kh-selected-text"
        onPointerDown={event => event.preventDefault()}
        onClick={() => {
          if (selected.current) setReviewBlockSelected(selected.current, false);
          selected.current = null;
          if (onChoose(anchor, element)) {
            selected.current = element;
            setReviewBlockSelected(element, true);
          }
        }}>
        <MessageSquarePlus className="size-4" aria-hidden="true" />
      </button>
    </div>)}
  </div>;
}
