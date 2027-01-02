import { redirect } from "next/navigation";
import { AuthRequiredError } from "@/modules/identity/domain/identity-session-errors";
import { identityProviderKind } from "./config";

/**
 * The edge can validate a cookie that outlives the account on another device.
 * Only private pages redirect when Node checks the live link. API and public
 * reader authentication keep their normal 401 and anonymous behavior.
 */
export function redirectExpiredSession(error: unknown): never {
  if (error instanceof AuthRequiredError && identityProviderKind() === "google") redirect("/login");
  throw error;
}
