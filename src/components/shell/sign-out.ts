import { clearDiagramCache } from "@/components/knowledge/diagram-cache";
import { SLOW_MS, UnsavedDocumentError, saveOpenEditor } from "@/components/knowledge/document-flush";
import { SAVING_FIRST, notSavedFirst } from "@/components/knowledge/organize-messages";

/** How long the save, and then the request, may take before the page is given back. */
const GIVE_UP_MS = 15_000;
let underWay = false;

/**
 * Ends the session from the account menu, on any page. What is unsaved needs the session, so it is saved first, and the
 * page takes no more input from the moment Sign out is chosen. Whatever still asks to stay (a draft the account could
 * not take) keeps the reader signed in, and says why.
 */
export async function signOut(toast: (request: { message: string; tone?: "danger" }) => void): Promise<void> {
  if (underWay) return;
  underWay = true;
  // Only the page, not the whole document: what a toast says must stay readable to assistive technology.
  const page = document.querySelector("main");
  if (page) page.inert = true;
  const slow = setTimeout(() => toast({ message: SAVING_FIRST }), SLOW_MS);
  try {
    await inTime(saveOpenEditor());
    clearTimeout(slow);
    // The question every page that can lose something answers when it is closed.
    if (!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))) throw new UnsavedDocumentError();
    const response = await fetch("/api/sign-out", { method: "POST", signal: AbortSignal.timeout(GIVE_UP_MS) });
    if (!response.ok) throw new Error(`Sign out answered ${response.status}.`);
    clearDiagramCache();
    window.location.assign("/login");
  } catch (failure) {
    if (page) page.inert = false;
    underWay = false;
    toast({
      message: failure instanceof UnsavedDocumentError ? notSavedFirst("signed out") : "You could not be signed out. Check your connection, then try again.",
      tone: "danger",
    });
  } finally {
    clearTimeout(slow);
  }
}

/** A save that never ends must not sign the reader out later, when they have gone on working. */
async function inTime(save: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("The save took too long.")), GIVE_UP_MS); });
  await Promise.race([save, late]).finally(() => clearTimeout(timer));
}
