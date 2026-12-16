import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    globals: false,
    restoreMocks: true,
  },
  // tsconfig sets jsx: "preserve" for Next, which Vite's oxc transform would
  // pass through untransformed. Tests render primitives, so they need the
  // automatic runtime.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: { "@": new URL("./src", import.meta.url).pathname },
  },
});
