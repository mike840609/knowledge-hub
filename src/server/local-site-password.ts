import { verifySitePassword } from "@/lib/site-password";
import { identityProviderKind } from "./config";

/**
 * Under the local identity every request is the operator, and the site password is what tells the
 * operator apart from anyone else (Vercel deployment design §6). The share routes are exempt from that
 * gate, so before they establish a caller they ask here: without the password, the request has none.
 * The operator's browser resends its cached Basic credential to the whole origin, so their own review
 * keeps working; a share-link holder without the password reads as an anonymous reader does.
 */
export async function withoutSitePassword(authorization: () => string | null | Promise<string | null>): Promise<boolean> {
  const password = process.env.KM_SITE_PASSWORD;
  if (!password || identityProviderKind() !== "local") return false;
  return !(await verifySitePassword(await authorization(), password));
}
