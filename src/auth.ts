import NextAuth from "next-auth";
import { authConfig } from "./auth.config";
import { authCallbacks } from "./auth-callbacks";

/**
 * Node-only Auth.js configuration. The `jwt` callback resolves the Google
 * account to a Hub user on the first sign-in and stores only the Hub identity
 * fields on the signed token. Later Node requests check that the user is
 * still linked to Google, so deletion invalidates outstanding sessions.
 * The callbacks live in `auth-callbacks.ts` so they can be tested separately.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: authCallbacks,
});
