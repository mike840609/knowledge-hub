import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

it("ships the script for older images to development, Vercel and the self-hosted container", () => {
  expect(JSON.parse(read("package.json")).scripts["db:make-image-copies"]).toBe("tsx scripts/db/make-image-copies.ts");
  const makefile = read("Makefile");
  expect(makefile).toMatch(/^db-image-copies: db-up .*\n\t\$\(RUN\) run db:make-image-copies/m);
  expect(makefile).toMatch(/^image-copies:.*\n\t@bash scripts\/self-host-ops\.sh image-copies/m);

  expect(read(".dockerignore")).toContain("!scripts/db/make-image-copies.ts");
  const dockerfile = read("Dockerfile");
  // sharp is a native module: the bundle uses the one the application ships with.
  expect(dockerfile).toMatch(/esbuild scripts\/db\/make-image-copies\.ts --bundle [^\n]*--external:sharp[\s\S]*?--outfile=image-copies\.mjs && node image-copies\.mjs --help/);
  expect(dockerfile).toContain("COPY --from=build /app/image-copies.mjs ./");
  expect(read("scripts/self-host-ops.sh")).toContain('compose exec -T app node image-copies.mjs "$@"');
  expect(read(".github/workflows/container.yml")).toContain("bash scripts/self-host-ops.sh image-copies --dry-run");
});
