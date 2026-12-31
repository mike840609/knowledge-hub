/**
 * Whether a key press may act as a single-key navigation shortcut (`J`, `K`), and
 * how a registry `shortcut` reads on screen.
 *
 * A single key is also a character, so the rule is mostly about when it is
 * *not* a shortcut: while someone is typing into a field, composing with an
 * input method (a Chinese reader typing a letter mid-composition), or working
 * inside a dialog or menu that owns its own keys. See the keyboard-shortcuts
 * design, §3.3.
 */

/** The parts of a KeyboardEvent this reads; a plain object in tests. */
export type KeyEventLike = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  repeat: boolean;
  /** 229 is what an input method reports where `isComposing` is not set. */
  keyCode?: number;
  target: EventTarget | { closest?: (selector: string) => unknown } | null;
};

// Escape can dismiss a candidate. Some browsers only report 229 for
// the key ending composition, after the composition flag has cleared.
export function isCompositionKey(event: Pick<KeyEventLike, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const OWNS_ITS_KEYS = '[role="dialog"], [role="menu"], [role="listbox"]';

/** Only called on a control that has a custom context menu. */
export function isContextMenuKey(event: KeyEventLike): boolean {
  if (event.key !== (event.shiftKey ? "F10" : "ContextMenu")) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isCompositionKey(event)) return false;
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  return !target?.closest?.(EDITABLE);
}

export function isSingleKeyShortcut(event: KeyEventLike): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  if (isCompositionKey(event)) return false;
  if (event.repeat) return false;
  // `/` needs Shift on some layouts (Shift+7 in German); a letter never does.
  if (event.shiftKey && event.key !== "/") return false;
  const target = event.target as { closest?: (selector: string) => unknown } | null;
  if (typeof target?.closest === "function") {
    if (target.closest(EDITABLE) || target.closest(OWNS_ITS_KEYS)) return false;
  }
  return true;
}

/** The parts of a KeyboardEvent `matchesShortcut` reads. */
export type ShortcutEventLike = Pick<KeyEventLike, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing" | "repeat" | "keyCode">;

/**
 * Whether a key press is a registry `shortcut` that carries a modifier ("Meta+\ Control+\": either
 * alternative). The modifiers must be exactly those named, so ⌘\ is not ⌘⇧\ (`|`) and not ⌘⌥\; the
 * key is compared by what it types (`event.key`), not by where it sits, as everywhere else here.
 *
 * Not for a single key: that is `isSingleKeyShortcut`, which also says where such a key may not act.
 * A key that no field types (`\` with ⌘) has no such place to stay out of, so this asks only whether
 * it was pressed — not mid-composition in an input method, and not as a held-down repeat.
 */
export function matchesShortcut(event: ShortcutEventLike, shortcut: string): boolean {
  if (isCompositionKey(event) || event.repeat) return false;
  return shortcut.split(" ").some((alternative) => {
    const parts = alternative.split("+");
    const key = parts.pop();
    if (!key || parts.length === 0) return false;
    return (
      event.key.toLowerCase() === key.toLowerCase() &&
      event.metaKey === parts.includes("Meta") &&
      event.ctrlKey === parts.includes("Control") &&
      event.altKey === parts.includes("Alt") &&
      event.shiftKey === parts.includes("Shift")
    );
  });
}

/**
 * A registry `shortcut` is spelled for `aria-keyshortcuts` ("Meta+I Control+I").
 * On screen it shows its first alternative, the way the UI already writes ⌘K.
 */
export function shortcutLabel(shortcut: string): string {
  const [first = ""] = shortcut.split(" ");
  return first
    .split("+")
    .map((part) => (part === "Meta" ? "⌘" : part === "Alt" ? "⌥" : part === "Control" ? "Ctrl " : part))
    .join("");
}

/**
 * The action a single key runs: the first whose registry `shortcut` is that key. A shortcut with a
 * modifier ("Meta+I Control+I") is never equal to one key, so it is never found here; that is
 * `matchesShortcut`'s. Shared by the palette's listener and the tree's, so the rule is written once.
 */
export function actionForKey<A extends { shortcut?: string }>(actions: readonly A[], event: { key: string }): A | undefined {
  const key = event.key.toLowerCase();
  return actions.find((action) => action.shortcut?.toLowerCase() === key);
}
