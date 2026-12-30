// The request alone: the shell asks for the unread count on every page, without the discussions and their Markdown parser.
/**
 * A refused or failed review request: what it says, and what kind of failure it was, so a form can
 * say whether trying again would help. `status` 0 is a request that got no answer (the network) or
 * was answered with a redirect, which is never followed (`code` "REDIRECTED").
 */
export class ReviewRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); this.name = "ReviewRequestError"; }
}

/** The session behind a write ran out: a 401, or a redirect (a gateway sending the request to sign in). */
export const SIGN_IN_EXPIRED = "Your sign-in has expired. Sign in again.";

export async function reviewRequest<T>(url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    // A redirect is never followed (inline review spec §4.5): "manual" hands it back unread, as `opaqueredirect`.
    response = await fetch(url, { method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store", referrerPolicy: "origin", redirect: "manual", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ReviewRequestError("Check your connection.", 0, "NETWORK");
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) throw new ReviewRequestError(SIGN_IN_EXPIRED, 0, "REDIRECTED");
  if (!response.headers.get("content-type")?.includes("application/json")) throw new ReviewRequestError("Comment service returned an unexpected response. Refresh and try again.", response.status, "UNEXPECTED_RESPONSE");
  const result = await response.json();
  if (!response.ok) {
    const code: string | undefined = result.error?.code;
    throw new ReviewRequestError(response.status === 401 ? SIGN_IN_EXPIRED : response.status === 503 ? "Comments are unavailable. You can still read the document." : response.status === 404 ? "This comment or share link is no longer available." : result.error?.message ?? result.message ?? "The comment could not be updated.", response.status, code);
  }
  return result as T;
}
