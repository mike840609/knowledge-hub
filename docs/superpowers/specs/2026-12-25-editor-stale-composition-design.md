# Editor: a composition the browser never ended

## Problem

On Safari, switching the input source (Zhuyin, then back to ABC) can fire a
`compositionstart` with no `compositionend` after it. ProseMirror counts the
editor as composing from `compositionstart` until `compositionend`. On macOS
nothing ends that state on a timer, so it held until the next click
(`forceDOMFlush` on `mousedown`). While it held:

- ProseMirror skipped every `keydown` (`inOrNearComposition`), and so did the
  editor's own keymap guard (`editor-core.ts`, `view.composing`);
- the `/` list stayed closed, since it never opens during a composition.

The owner reported it as "/ shows no list after switching languages and back".
The `[[`, `@` and emoji lists do not check `view.composing`, so they still
opened, which made it look like a `/` defect.

## Decision

A key the browser reports as not composing is evidence that no composition is
open: `isComposing` false, `keyCode` not 229, and not a modifier, Caps Lock,
`Dead` or `Process` key. When such a key reaches the editor while ProseMirror
still counts a composition, the editor ends it. It does this by sending
`compositionend` to the editor, so ProseMirror's own handler clears the state
and redraws.

The listener is on the window, in the capture phase, so the composition is over
before ProseMirror handles that key. A real composition's keys are composing (or
229) and are left alone, so composing Chinese, Japanese or an accent is
unchanged.

- Plugin: `endStaleComposition` (`stale-composition.ts`), installed in every
  rendered editor by `editor-core.ts`.
- Safari side effect: ProseMirror ignores one `keydown` within 500 ms of a
  `compositionend` (its Japanese-IME Enter guard). The key that ends the stale
  composition is the one ignored. A typed character is unaffected, because its
  text still arrives through the DOM. If that key is Enter, it is handled as
  native Enter that once.

## Verification

- Unit (`tests/unit/editor-stale-composition.test.ts`):
  - a stranded composition ends at the next non-composing key, the `/` list
    opens, and ArrowDown works again;
  - modifiers, Caps Lock, `Dead`, `Process`, key 229, composing keys and keys
    outside the editor leave it alone;
  - a real composition's list waits for its `compositionend`;
  - the listener goes with the editor.
- E2E (`zz-editor-blocks`): with a stranded `compositionstart`, `/quo` and Enter
  make a quote. With the fix removed, it fails on both WebKit and Chromium.
