# Navigation rail hover peek — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the desktop navigation rail is collapsed, resting the pointer on it opens the full panel (labels and the Knowledge tree) over the content without moving it, and leaving closes it; the toggle pins it.

**Architecture:** The aside keeps its 48px / 272px flow width. Inside it, one panel holds the existing `WorkspaceSidebarContent`; while collapsed that panel is absolutely positioned, so growing it to 272px overlaps the document instead of reflowing it. A small `useNavPeek` hook owns one boolean (`peeking`) and three timers; the content flips between its existing compact and expanded renderings with the same `compact` prop the drawer already uses.

**Tech Stack:** Next.js (App Router) client components, React 19, Tailwind with this repo's token scale, Playwright e2e, Vitest (unit, node environment).

**Spec:** `docs/superpowers/specs/2026-12-09-nav-hover-peek-design.md`

## Global Constraints

- Rail widths stay exactly `48px` collapsed (`w-12`) and `272px` expanded (`w-[17rem]`). The aside's own width never changes during a peek.
- Peek timing: **180 ms** intent on entry, **220 ms** grace on leave, **160 ms** width transition (`duration-160 ease-out`).
- Peek layers: `z-30` (above the main column, below menus `z-50` and tooltips `z-[80]`); the peeking panel alone carries `shadow-popover` plus its own `border-r`.
- `kh:nav-collapsed` is the only stored state. A peek never writes storage.
- The peek exists only on desktop (`lg`+, via `useIsWide`), only after `navReady`, and only where `matchMedia("(hover: hover) and (pointer: fine)")` matches. The `Drawer` path (below `lg`) is untouched.
- `prefers-reduced-motion` is handled by the global rule in `globals.css`; do not add a second one.
- UI copy is English, sentence case, and comes from the existing strings ("Expand navigation", "Collapse navigation") — do not introduce new labels.
- The toggle's `aria-expanded` describes the pinned state only; the peek is not a disclosure.

## Review Focus

- A pointer that rests on the rail after a pin or collapse click must not re-open the peek (there is no new `pointerenter`; the timers must be gated on `enabled`). Task 3 pins it.
- An open workspace or account menu, portaled outside the panel, must not lose its trigger while the peek is up. Task 4 pins it.
- A focused compact row must not drop focus to `<body>` when the peek swaps the content. Task 3 pins it.
- The document column must not move when the peek opens. Task 2 pins it.
- A touch/narrow viewport must keep a visible expand control and never peek. Task 1 pins it.

---

### Task 1: The panel, and a toggle that waits for the pointer

**Files:**
- Modify: `src/components/shell/app-shell.tsx:249-277` (the `<aside>` block)
- Test: `tests/e2e/nav-hover-peek.spec.ts` (create)

**Interfaces:**
- Consumes: nothing new.
- Produces: `asideRef: RefObject<HTMLElement | null>` on the aside; the panel element (later tasks add `data-nav-peek`); the inner column wrapper `flex h-full min-h-0 flex-col` whose width is `w-12` when `compact` and `w-[17rem]` otherwise.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, test } from "./fixtures/test";
import { personalWorkspaceId } from "./fixtures/my-space";

async function collapsed(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
  const workspace = `/w/${await personalWorkspaceId(page)}`;
  await page.goto(`${workspace}/home`);
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  return { workspace, aside, toggle: aside.getByRole("button", { name: "Expand navigation", exact: true }) };
}

test("the collapsed rail keeps its icons and holds the expand toggle until the pointer arrives", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  await expect(aside).toHaveCSS("width", "48px");
  await expect(toggle).toHaveCSS("opacity", "0");
  await expect(aside.getByRole("link", { name: "Home", exact: true })).toBeVisible();
  await toggle.hover();
  await expect(toggle).toHaveCSS("opacity", "1");
  await expect(aside).toHaveCSS("width", "48px");
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 900 } });

  test("a touch viewport keeps the expand toggle in sight", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("kh:nav-collapsed", "true"));
    await page.goto(`/w/${await personalWorkspaceId(page)}/home`);
    const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
    await expect(aside.getByRole("button", { name: "Expand navigation", exact: true })).toHaveCSS("opacity", "1");
  });
});
```

`hasTouch` is what makes Chromium report `(hover: none) and (pointer: coarse)` — the same flag `tests/e2e/keyboard-shortcuts.spec.ts` uses for its mobile drawer block. Do not try `page.emulateMedia`; Chromium ignores it for hover/pointer.

- [ ] **Step 2: Run it and watch it fail**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts --project=chromium`
Expected: FAIL on `expected "1px" but got "0px"` — the toggle has no opacity rule yet.

- [ ] **Step 3: Restructure the aside into a position-holding rail plus one panel**

In `app-shell.tsx`, the aside keeps `relative`, `border-r`, `bg-kh-bg-sunken` and `${sidebarWidth}`. Inside it, replace the header + content with:

```tsx
<div
  className={navCollapsed
    ? "absolute inset-y-0 left-0 z-30 overflow-hidden transition-[width] duration-160 ease-out w-12"
    : "flex w-full flex-col"}
>
  <div className={`flex h-full min-h-0 flex-col ${compact ? "w-12" : "w-[17rem]"}`}>
    {/* existing header row and <WorkspaceSidebarContent /> unchanged */}
  </div>
</div>
```

and give the toggle, only while `compact`, these extra classes appended to `buttonClasses(...)`:
`opacity-0 transition-[opacity,background-color,color] duration-120 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100`.
Put `group` on the aside so `group-hover` means "anywhere on the rail".

- [ ] **Step 4: Run it and watch both pass**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts --project=chromium`
Expected: PASS (2 tests).

- [ ] **Step 5: Run the specs that pin the rail's geometry**

Run: `npx playwright test tests/e2e/zz-sidebar-comparison.spec.ts tests/e2e/account-navigation.spec.ts --project=chromium`
Expected: PASS. If a width assertion fails, the panel was left in the flow while collapsed — fix the branch, not the test.

- [ ] **Step 6: Commit**

```bash
git add src/components/shell/app-shell.tsx tests/e2e/nav-hover-peek.spec.ts
git commit -m "feat(shell): a rail panel that holds still while collapsed"
```

---

### Task 2: The peek

**Files:**
- Create: `src/components/shell/use-nav-peek.ts`
- Modify: `src/components/shell/app-shell.tsx`
- Test: `tests/e2e/nav-hover-peek.spec.ts`

**Interfaces:**

```ts
export function useNavPeek(input: {
  enabled: boolean;
  railRef: RefObject<HTMLElement | null>;
  onBeforeOpen?: () => void;
}): {
  peeking: boolean;
  handlers: { onPointerEnter: () => void; onPointerLeave: () => void };
  close: () => void; // stable identity; safe in effect deps
}
```

- Consumes: `asideRef` and the panel from Task 1.
- Produces: `peeking`, wired into `compact = navCollapsed && !peek.peeking`, the panel's peek classes, and `enabled = navCollapsed && navReady && desktop`.

- [ ] **Step 1: Write the failing test**

```ts
test("resting on the collapsed rail peeks the labels and the tree without moving the document", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  const main = page.locator("#kh-workspace-main");
  const before = await main.boundingBox();
  await page.mouse.move(24, 420);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
  await expect(aside).toHaveCSS("width", "48px");
  expect((await main.boundingBox())!.x).toBe(before!.x);
  // A peek is not a disclosure, and it never becomes the stored state.
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.mouse.move(900, 420);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("kh:nav-collapsed"))).toBe("true");
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts -g "resting on the collapsed rail" --project=chromium`
Expected: FAIL — the explorer never becomes visible.

- [ ] **Step 3: Write `useNavPeek`**

One `useState<boolean>`, two timer refs, and one `useEffect` that clears both timers on unmount. Rules:

- `enabled` false → `peeking` resets to false.
- `onPointerEnter` → ignore unless `enabled`; after `180` ms set `peeking` true. Call `onBeforeOpen()` immediately before that set.
- `onPointerLeave` → cancel the intent timer; if peeking, after `220` ms set `peeking` false.
- A second enter cancels the pending grace and does not restart the intent timer if already peeking.
- `close()` → cancel both timers, set `peeking` false; wrap in `useCallback` with no changing deps.
- Gate on a fine pointer: inside the hook, read `window.matchMedia("(hover: hover) and (pointer: fine)").matches === true` in an effect into state, and treat a false result like `enabled: false`.

- [ ] **Step 4: Wire it into the shell**

```tsx
const asideRef = useRef<HTMLElement>(null);
const peek = useNavPeek({ enabled: navCollapsed && navReady && desktop, railRef: asideRef });
const compact = navCollapsed && !peek.peeking;
```

Attach `ref={asideRef}` and `onPointerEnter`/`onPointerLeave` to the aside. In the panel, `data-nav-peek={peek.peeking ? "open" : undefined}` and, while `navCollapsed`:

```
absolute inset-y-0 left-0 z-30 overflow-hidden transition-[width] duration-160 ease-out
peeking ? "w-[17rem] border-r border-kh-border bg-kh-bg-sunken shadow-popover" : "w-12"
```

`sidebarWidth` stays keyed on `navCollapsed` (not `compact`) so the aside never moves during a peek.

Two existing lines now read the wrong state and must switch from `compact` to `navCollapsed`:

```tsx
const desktopToggleLabel = navCollapsed ? "Expand navigation" : "Collapse navigation";
// on the button:
aria-expanded={!navCollapsed}
```

During a peek `compact` is false, and keying the name on it would label the button "Collapse navigation" while its click pins the panel open. `compact` from here on means only "the rail content is compact".

- [ ] **Step 5: Run the test, then the rail specs**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts tests/e2e/zz-explorer-collapse.spec.ts tests/e2e/keyboard-shortcuts.spec.ts --project=chromium`
Expected: PASS. The collapsed rail must still report 48px and the tree must stay hidden whenever the pointer is elsewhere.

- [ ] **Step 6: Commit**

```bash
git add src/components/shell/use-nav-peek.ts src/components/shell/app-shell.tsx tests/e2e/nav-hover-peek.spec.ts
git commit -m "feat(shell): peek the navigation open on hover"
```

---

### Task 3: Pin, Escape, route change, and focus

**Files:**
- Modify: `src/components/shell/app-shell.tsx`
- Test: `tests/e2e/nav-hover-peek.spec.ts`

**Interfaces:**
- Consumes: `useNavPeek().peeking`, `.close()`, `asideRef`, `desktopTrigger`.
- Produces: no new exports.

- [ ] **Step 1: Write the failing tests**

```ts
test("clicking the toggle during a peek pins the panel open", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
  await toggle.click();
  await page.mouse.move(900, 420);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeVisible();
  await expect(aside).toHaveCSS("width", "272px");
});

test("Escape closes a peek and the pointer resting on the rail does not reopen it", async ({ page }) => {
  const { aside } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toHaveCount(0);
  await page.mouse.move(24, 500);
  await page.waitForTimeout(500);
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toHaveCount(0);
});

test("a peek closes when its navigation changes the page", async ({ page }) => {
  const { aside, workspace } = await collapsed(page);
  await page.mouse.move(24, 420);
  const graph = aside.getByRole("link", { name: "Graph", exact: true });
  await graph.click();
  await expect(page).toHaveURL(`${workspace}/graph`);
  await expect(aside.getByRole("complementary", { name: "Knowledge explorer" })).toBeHidden();
});

test("a peek hands focus to the toggle instead of dropping it", async ({ page }) => {
  const { aside, toggle } = await collapsed(page);
  await aside.getByRole("link", { name: "Home", exact: true }).focus();
  await page.mouse.move(24, 420);
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
  await expect(toggle).toBeFocused();
});

test("collapsing while the pointer rests on the rail does not peek it back open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/w/${await personalWorkspaceId(page)}/home`);
  const aside = page.getByRole("complementary", { name: "Workspace navigation", exact: true });
  await expect(aside).toHaveCSS("width", "272px");
  await page.mouse.move(24, 420);
  await page.keyboard.press("ControlOrMeta+Backslash");
  await expect(aside).toHaveCSS("width", "48px");
  await page.waitForTimeout(500);
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toHaveCount(0);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts -g "pins|Escape|changes the page|hands focus|rests on the rail" --project=chromium`
Expected: the pin and "rests on the rail" tests may already pass (the toggle flips `navCollapsed`, and no `pointerenter` fires without a pointer crossing); the other three must fail.

- [ ] **Step 3: Verify the pin path, and add no code for it**

`toggleNav()` already flips `navCollapsed`; `enabled` then goes false and the hook resets `peeking`. If the pin test fails, the reset is missing — add `if (!enabled) setPeeking(false)` as an effect inside the hook, not a second state in the shell.

- [ ] **Step 4: Add the two close paths**

- **Escape:** in the existing `window` keydown effect, after the `dialogOrMenu` guard, add `if (event.key === "Escape" && peek.peeking) { event.preventDefault(); peek.close(); return; }`.
- **Route:** `useEffect(() => { peek.close(); }, [pathname, peek.close]);`

- [ ] **Step 5: Hand focus to the toggle before the swap**

Pass `onBeforeOpen` into the hook; it runs immediately before `setPeeking(true)`:

```ts
const holdRailFocus = useCallback(() => {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== desktopTrigger.current && asideRef.current?.contains(active)) {
    desktopTrigger.current?.focus({ preventScroll: true });
  }
}, []);
```

- [ ] **Step 6: Run the whole peek spec**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts --project=chromium`
Expected: PASS (8 tests).

- [ ] **Step 7: Commit**

```bash
git add src/components/shell/app-shell.tsx tests/e2e/nav-hover-peek.spec.ts
git commit -m "feat(shell): pin, dismiss and hold focus in the nav peek"
```

---

### Task 4: An open menu holds the peek

**Files:**
- Modify: `src/components/shell/use-nav-peek.ts`
- Test: `tests/e2e/nav-hover-peek.spec.ts`

**Interfaces:**
- Consumes: `railRef`, `peeking`.
- Produces: nothing public; the hook's behaviour only.

- [ ] **Step 1: Write the failing test**

```ts
test("a workspace menu keeps the peek up while the pointer is on the menu", async ({ page }) => {
  const { aside } = await collapsed(page);
  await page.mouse.move(24, 420);
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
  await aside.getByRole("button", { name: /^Workspace:/ }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem").first().hover();
  await page.waitForTimeout(600);
  await expect(menu).toBeVisible();
  await expect(aside.getByText("Knowledge Hub", { exact: true })).toBeVisible();
});
```

- [ ] **Step 2: Run it and watch the menu disappear**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts -g "workspace menu" --project=chromium`
Expected: FAIL — after the 220 ms grace the panel collapses, the trigger unmounts and the portaled menu closes with it.

- [ ] **Step 3: Hold on a popup**

When the grace fires, if `document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')` is non-null, do not close. Instead attach a document `pointermove` listener that closes once the pointer is outside `railRef.current` **and** no such popup is open; remove the listener when it closes or when `peeking` goes false.

- [ ] **Step 4: Run the whole peek spec**

Run: `npx playwright test tests/e2e/nav-hover-peek.spec.ts --project=chromium`
Expected: PASS (9 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/shell/use-nav-peek.ts tests/e2e/nav-hover-peek.spec.ts
git commit -m "fix(shell): keep the nav peek while a menu is open"
```

---

### Task 5: Update the specs that toggle the rail, and the design language

**Files:**
- Modify: `tests/e2e/account-navigation.spec.ts:23`
- Modify: `tests/e2e/linear-remediation.spec.ts:96`
- Modify: `tests/e2e/phase3-workspace-governance.spec.ts:94`
- Maybe: `tree-arrangement.spec.ts:49`, `team-workspaces-coming-soon.spec.ts:24`, `zz-sidebar-comparison.spec.ts:59`, `zz-explorer-collapse.spec.ts:38`, `keyboard-shortcuts.spec.ts:123` — run first, edit only what flakes
- Modify: `docs/superpowers/specs/frontend-design-language.md` (§11, after "whether the nav rail is collapsed")

**Interfaces:**
- Consumes: the peek's behaviour from Tasks 1-4.
- Produces: nothing.

- [ ] **Step 1: Make the three collapsed→expanded clicks deterministic**

Three specs click "Expand navigation" from the collapsed rail: `account-navigation.spec.ts:23`, `linear-remediation.spec.ts:96`, `phase3-workspace-governance.spec.ts:94`. The toggle is `opacity-0` until hovered, and the click that reveals it also starts the 180 ms peek, which moves it to the panel's right edge. Hover first so the click lands after the panel settles:

```ts
const expand = page.getByRole("button", { name: "Expand navigation", exact: true });
await expand.hover();
await expand.click();
```

- [ ] **Step 2: Run all eight, and edit only what flakes**

Run: `npx playwright test tests/e2e/tree-arrangement.spec.ts tests/e2e/account-navigation.spec.ts tests/e2e/linear-remediation.spec.ts tests/e2e/phase3-workspace-governance.spec.ts tests/e2e/team-workspaces-coming-soon.spec.ts tests/e2e/zz-sidebar-comparison.spec.ts tests/e2e/zz-explorer-collapse.spec.ts tests/e2e/keyboard-shortcuts.spec.ts --project=chromium`
Expected: PASS. The five unmodified specs collapse through a click whose pointer never re-crosses the rail, or expand through `⌘\`. If `zz-sidebar-comparison.spec.ts:59` flakes on its expanding pass, add the same `hover()` before its click. Do not add `waitForTimeout`.

- [ ] **Step 3: Record the rule in the design language**

Append to §11 (`## 11. Navigation state`), one paragraph:

> The nav rail's collapse is a preference and is stored. Its hover peek is not: it
> opens over the content for the length of one pointer visit, closes on the way
> out, and never writes `kh:nav-collapsed`. The toggle is the only thing that
> changes what is remembered.

- [ ] **Step 4: Run the shell specs that pin geometry and hydration**

Run: `npx playwright test tests/e2e --project=chromium --grep "navigation|sidebar|rail|collapse"`
Expected: PASS. `zz-sidebar-comparison.spec.ts` also checks the pre-hydration 48px reserve; if it fails there, the panel left the flow before `navReady` — the pre-hydration branch must stay `w-full` static.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e docs/superpowers/specs/frontend-design-language.md
git commit -m "test(shell): pin the nav peek's edges; document it"
```
