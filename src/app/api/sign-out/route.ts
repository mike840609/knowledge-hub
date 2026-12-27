import { identityProviderKind } from "@/server/config";

const HEADERS = { "Cache-Control": "no-store" };

/**
 * Ends the Google session, for the account menu (`components/shell/sign-out.ts`). The middleware lets it through
 * ungated, as an expired session has nothing left to end, and refuses another site's request (`isCrossSiteWrite`).
 */
export async function POST(): Promise<Response> {
  if (identityProviderKind() !== "google") return new Response(null, { status: 404, headers: HEADERS });
  // Loaded only where Google is the provider: importing it instantiates Auth.js.
  const { signOut } = await import("@/auth");
  await signOut({ redirect: false });
  return new Response(null, { status: 204, headers: HEADERS });
}
