import { headers } from "next/headers";
import { isPageLoad } from "@/lib/page-load";
import { PageScripts } from "./page-arrival";

/**
 * Stands above a route's `loading.tsx`, so that its loading screen is not drawn before the page's scripts are here.
 *
 * The screen is one of those scripts, so nothing is shown later for it. Without this the two race: the scripts arrive
 * while React is drawing, the page is found missing and its screen, a moment later, is not. React then shows the
 * screen, and keeps it for 300 ms in front of a page that needed no loading screen (`PageArrival`).
 *
 * Not when the browser loads the page: all that stands outside a loading screen has to be here before any of it can be
 * used, the sidebar included.
 */
export async function ScriptsFirst() {
  return isPageLoad(await headers()) ? null : <PageScripts />;
}
