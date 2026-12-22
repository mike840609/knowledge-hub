import { randomUUID } from "node:crypto";
import { defineConfig } from "@playwright/test";

// Run after next build. The usual e2e servers use local or company identities.
// This suite exercises the signed-out Google deployment without a database.
const baseURL = "http://127.0.0.1:3198";
export default defineConfig({
  workers: 1,
  reporter: "list",
  use: { baseURL },
  webServer: {
    cwd: "../..",
    command: "npm run start -- --port 3198",
    url: baseURL + "/login",
    env: {
      KM_IDENTITY_PROVIDER: "google",
      KM_SITE_PASSWORD: "",
      AUTH_SECRET: randomUUID(),
      AUTH_TRUST_HOST: "true",
      AUTH_GOOGLE_ID: "demo-test",
      AUTH_GOOGLE_SECRET: "demo-test",
    },
  },
});
