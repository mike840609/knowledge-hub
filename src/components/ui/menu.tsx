"use client";

import { ContextMenu as BaseContextMenu } from "@base-ui-components/react/context-menu";
import { Menu as BaseMenu } from "@base-ui-components/react/menu";
import { Check, ChevronRight } from "lucide-react";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { isContextMenuKey } from "@/lib/shortcut-keys";

/**
 * Menus, built on the same library that already owns Dialog, Tabs and Button.
 *
 * The contract requires arrow-key navigation on every list of rows, and menus
 * are lists of rows. Hand-rolled `<details>` menus could not offer it, which
 * is why this primitive exists rather than another disclosure element.
 *
 * Surfaces follow the contract: `lg` is the menu radius — `xl` is reserved for
 * modals and the command palette — and `popover` is the elevation.
 */

export const menuPopupClasses =
  "z-50 min-w-[var(--anchor-width)] rounded-lg border border-kh-border bg-kh-bg p-1 shadow-popover outline-none " +
  "transition-[opacity,transform] duration-120 ease-out " +
  "data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 " +
  "data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0";

/**
 * Rows sit on the control height so a menu reads as part of the same system. `SelectMenu` reads both.
 *
 * No focus ring: the library moves focus to the row in force and marks it `data-highlighted`, so the
 * fill is the focus indicator, for pointer and keys alike. A ring on top of it drew the row twice (§10).
 */
export const menuRowClasses =
  "kh-control flex min-h-8 w-full cursor-default select-none items-center gap-2 rounded-md px-2 text-body text-kh-text outline-none " +
  "data-[highlighted]:bg-kh-bg-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

/** Escape under a stationary pointer can be followed by a second close
 * (mouseleave) during the exit animation. Base UI then skips returning
 * focus. Keep the original trigger unless focus has moved elsewhere. */
export function MenuRoot<Payload = unknown>({ onOpenChange, onOpenChangeComplete, ...props }: BaseMenu.Root.Props<Payload>) {
  const escape = useRef<{ trigger: HTMLElement; popup: Element | null } | null>(null);
  return (
    <BaseMenu.Root {...props}
      onOpenChange={(open, details) => {
        onOpenChange?.(open, details);
        if (details.isCanceled || (!open && details.reason === "trigger-hover")) return;
        const { trigger, event } = details;
        escape.current = !open && details.reason === "escape-key" && trigger instanceof HTMLElement
          ? { trigger, popup: event.target instanceof Element ? event.target.closest('[role="menu"]') : null }
          : null;
      }}
      onOpenChangeComplete={open => {
        if (!open && escape.current) {
          const { trigger, popup } = escape.current;
          escape.current = null;
          const doc = trigger.ownerDocument;
          if (trigger.isConnected && (doc.activeElement === doc.body || popup?.contains(doc.activeElement))) {
            trigger.focus({ preventScroll: true });
          }
        }
        onOpenChangeComplete?.(open);
      }}
    />
  );
}
export const createMenuHandle = BaseMenu.createHandle;
export const MenuTrigger = BaseMenu.Trigger;
export const MenuGroup = BaseMenu.Group;
export const MenuSub = BaseMenu.SubmenuRoot;

export function MenuContent({
  children,
  className = "",
  align = "start",
  sideOffset = 6,
  ...props
}: ComponentProps<typeof BaseMenu.Positioner> & { children: ReactNode; className?: string }) {
  return (
    <BaseMenu.Portal>
      {/* The positioned portal owns its stacking context, including when opened from a drawer. */}
      <BaseMenu.Positioner className="z-50" align={align} sideOffset={sideOffset} {...props}>
        <BaseMenu.Popup className={`${menuPopupClasses} ${className}`}>{children}</BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

export function MenuItem({ className = "", ...props }: ComponentProps<typeof BaseMenu.Item>) {
  return <BaseMenu.Item className={`${menuRowClasses} ${className}`} {...props} />;
}

/**
 * The same menu, reached by right-click or long-press instead of a button.
 *
 * It is deliberately an addition rather than a replacement: right-click alone
 * would put these actions out of reach of keyboard and touch users, which §10
 * forbids in the same breath as it requires arrow-key navigation. Every row
 * that carries one also carries a `⋯` trigger showing the same items, and
 * `ContextMenu.Item` is `Menu.Item` — the same component under both roots — so
 * the two openings cannot drift apart in styling or behaviour.
 *
 * Base UI handles the long-press itself, which is why this is its component
 * rather than a `contextmenu` listener of our own.
 */
export const ContextMenuRoot = BaseContextMenu.Root;

/** Some browsers send only keydown for Shift+F10 and the menu key.
 * Give Base UI the same target it would receive on right-click, including
 * the specific link within a table or SVG. Ignore events from portals. */
export function ContextMenuTrigger({ onKeyDown, ...props }: ComponentProps<typeof BaseContextMenu.Trigger>) {
  return <BaseContextMenu.Trigger {...props} onKeyDown={event => {
    onKeyDown?.(event);
    const target = event.target;
    if (event.defaultPrevented || !isContextMenuKey(event.nativeEvent) ||
        !(target instanceof Element) || !event.currentTarget.contains(target)) return;
    const rect = target.getBoundingClientRect();
    const menu = new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, button: 2,
      clientX: rect.left + rect.width / 2, clientY: rect.bottom,
    });
    // Suppress the native follow-up only if a menu handled this event.
    if (!target.dispatchEvent(menu)) event.preventDefault();
  }} />;
}

export function ContextMenuContent({
  children,
  className = "",
  ...props
}: ComponentProps<typeof BaseContextMenu.Positioner> & { children: ReactNode; className?: string }) {
  return (
    <BaseContextMenu.Portal>
      <BaseContextMenu.Positioner className="z-50" {...props}>
        {/* Anchored to a point rather than a control, so it sizes to its rows. */}
        <BaseContextMenu.Popup className={`${menuPopupClasses} min-w-48 ${className}`}>{children}</BaseContextMenu.Popup>
      </BaseContextMenu.Positioner>
    </BaseContextMenu.Portal>
  );
}

export function MenuGroupLabel({ className = "", ...props }: ComponentProps<typeof BaseMenu.GroupLabel>) {
  return (
    <BaseMenu.GroupLabel
      className={`px-2 pb-1 pt-2 text-caption font-medium text-kh-text-muted ${className}`}
      {...props}
    />
  );
}

export function MenuSeparator({ className = "", ...props }: ComponentProps<typeof BaseMenu.Separator>) {
  return <BaseMenu.Separator className={`my-1 h-px bg-kh-border ${className}`} {...props} />;
}

export function MenuRadioGroup(props: ComponentProps<typeof BaseMenu.RadioGroup>) {
  return <BaseMenu.RadioGroup {...props} />;
}

/**
 * The indicator occupies its slot whether or not it is showing, so the labels
 * stay aligned.
 *
 * `closeOnClick` defaults to `true` here, against the library's own default of
 * `false` for checkbox and radio items. §10 says choosing an option closes the
 * menu, with one exception, so the primitive states the rule and the exception
 * opts out — rather than every ordinary caller having to opt in and the rule
 * holding only where someone remembered. `Show archived` is what this cost:
 * it left the menu sitting over a view that had navigated away underneath.
 */
export function MenuRadioItem({
  className = "",
  children,
  closeOnClick = true,
  compact = false,
  ...props
}: ComponentProps<typeof BaseMenu.RadioItem> & { children: ReactNode; compact?: boolean }) {
  // `compact` is for a row that is a control in a grid, not a menu line: the
  // check slot would spend more width than the label. Selection is the row's
  // fill and weight instead, and `aria-checked` still carries the state.
  const row = compact
    ? "kh-control flex min-h-8 w-full min-w-0 cursor-default select-none items-center justify-center gap-1 rounded-md px-1.5 text-caption text-kh-text outline-none aria-checked:bg-kh-bg-selected aria-checked:font-medium aria-checked:text-kh-selected-text data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-kh-bg-hover"
    : menuRowClasses;
  return (
    <BaseMenu.RadioItem className={`${row} ${className}`} closeOnClick={closeOnClick} {...props}>
      {compact ? null : (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
          <BaseMenu.RadioItemIndicator>
            <Check className="h-4 w-4 text-kh-selected-text" aria-hidden="true" />
          </BaseMenu.RadioItemIndicator>
        </span>
      )}
      <span className={compact ? "flex min-w-0 items-center gap-1" : "min-w-0 flex-1 truncate"}>{children}</span>
    </BaseMenu.RadioItem>
  );
}

export function MenuCheckboxItem({
  className = "",
  children,
  closeOnClick = true,
  icon,
  ...props
}: ComponentProps<typeof BaseMenu.CheckboxItem> & {
  children: ReactNode;
  /** A leading icon, beside rows that have one; the check then moves to the row's end rather than sharing the icon's slot. */
  icon?: ReactNode;
}) {
  const check = (
    <span data-menu-check className="flex h-4 w-4 shrink-0 items-center justify-center">
      <BaseMenu.CheckboxItemIndicator>
        <Check className="h-4 w-4 text-kh-selected-text" aria-hidden="true" />
      </BaseMenu.CheckboxItemIndicator>
    </span>
  );
  return (
    <BaseMenu.CheckboxItem className={`${menuRowClasses} ${className}`} closeOnClick={closeOnClick} {...props}>
      {icon ?? check}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {icon ? check : null}
    </BaseMenu.CheckboxItem>
  );
}

/** A nested list, for a section long enough that it should not sit open. */
export function MenuSubTrigger({
  className = "",
  children,
  ...props
}: ComponentProps<typeof BaseMenu.SubmenuTrigger> & { children: ReactNode }) {
  return (
    <BaseMenu.SubmenuTrigger className={`${menuRowClasses} ${className}`} {...props}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />
    </BaseMenu.SubmenuTrigger>
  );
}
