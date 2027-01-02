import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const read = (path: string) => readFileSync(path, "utf8");

it("ships an offline-only account eraser in the self-host image and checks its safety gate in CI", () => {
  const image = read("Dockerfile");
  expect(read(".dockerignore")).toContain("!scripts/db/delete-account.ts");
  expect(image).toContain("COPY scripts/db/delete-account.ts scripts/db/");
  expect(image).toMatch(/esbuild scripts\/db\/delete-account\.ts[\s\S]*?--outfile=delete-account\.mjs && node delete-account\.mjs --help/);
  expect(image).toContain("COPY --from=build /app/delete-account.mjs ./");
  const workflow = parse(read(".github/workflows/container.yml"));
  const smoke = workflow.jobs.container.steps.find((step: { name: string }) => step.name?.includes("account deletion"));
  expect(smoke.run).toContain("delete-account.mjs");
  expect(smoke.run).toContain("--apply");
  expect(smoke.run).toContain("interactive terminal");
});

it("lets a self-host operator retire both local identifiers without changing existing installations", () => {
  const env = parse(read("compose.self-hosted.yaml")).services.app.environment;
  expect(env.KM_LOCAL_ID).toBe("${KH_LOCAL_ID:-0199f000-0000-7000-8000-000000000001}");
  expect(env.KM_LOCAL_EMP_ID).toBe("${KH_LOCAL_EMP_ID:-LOCAL-0001}");
});
