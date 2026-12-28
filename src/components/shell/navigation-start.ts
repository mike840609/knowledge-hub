/** Fired on `window`, inside the navigation's own transition, as a navigation starts (`src/instrumentation-client.ts`). */
export const NAVIGATION_START_EVENT = "kh:navigation-start";

export function announceNavigation(): void {
  window.dispatchEvent(new Event(NAVIGATION_START_EVENT));
}
