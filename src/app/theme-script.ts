/**
 * Applies the reader's stored theme, rail density and desktop navigation width before first paint, defaulting to light and comfortable.
 *
 * It stamps `data-theme` unconditionally rather than only when a choice is
 * stored: without this the document could not say which theme was in force
 * until hydration. `system` is the one choice that consults
 * `prefers-color-scheme`; an explicit light or dark never does.
 *
 * Exported because `global-error` replaces the root layout and would
 * otherwise render a dark-mode reader a white page.
 */
export const THEME_PRE_PAINT_SCRIPT =
  `var d=document.documentElement,c,m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;try{c=localStorage.getItem("kh:theme");d.dataset.theme=c==="dark"||(c==="system"&&m)?"dark":"light";d.dataset.density=localStorage.getItem("kh:density")==="compact"?"compact":"comfortable"}catch(e){d.dataset.theme="light";d.dataset.density="comfortable"}
try{d.dataset.navCollapsed=localStorage.getItem("kh:nav-collapsed")==="true"?"true":"false"}catch(e){d.dataset.navCollapsed="false"}`;

/**
 * The script's SHA-256, as a Content-Security-Policy source. `global-error` is a client component
 * and cannot be handed the response's nonce, so its copy of the script is allowed by what it is.
 * `tests/unit/content-security-policy.test.ts` fails when the script changes and this does not.
 */
export const THEME_PRE_PAINT_SCRIPT_HASH = "sha256-oJ4RuB/8KCCTlPQ6C2ry4pZ1NeCDH6bZpV2U7RzB6XY=";
