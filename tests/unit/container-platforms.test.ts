import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(readFileSync(".github/workflows/container.yml", "utf8"));

it("tests the actual application on both native architectures before saving the tested images", () => {
  const job = workflow.jobs.container;
  expect(job.strategy?.matrix?.include).toEqual([
    { arch: "amd64", runner: "ubuntu-24.04" },
    { arch: "arm64", runner: "ubuntu-24.04-arm" },
  ]);
  expect(job["runs-on"]).toBe("${{ matrix.runner }}");
  expect(job.env.KH_IMAGE).toContain("${{ matrix.arch }}");
  const commands = job.steps.map((step: { run?: string }) => step.run ?? "").join("\n");
  expect(commands).toMatch(/image inspect[\s\S]*?self-host-image-restore.mjs --verify[\s\S]*?docker image save/);
  expect(commands).not.toContain("docker push");
});

it("publishes one checked manifest after both main builds, never from a pull request", () => {
  const job = workflow.jobs.publish;
  expect(job.needs).toBe("container");
  expect(job.if).toBe("github.event_name == 'workflow_run'");
  expect(workflow.jobs.container.if.replace(/\s+/g, " ")).toBe(
    "github.event_name == 'pull_request' || (github.event.workflow_run.event == 'push' && " +
    "github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.head_sha == github.sha)",
  );
  expect(job.permissions.packages).toBe("write");
  expect(workflow.jobs.container.permissions?.packages).not.toBe("write");
  const commands = job.steps.map((step: { run?: string }) => step.run ?? "").join("\n");
  expect(commands).toMatch(/docker image load[\s\S]*docker push[\s\S]*imagetools create/);
  expect(commands).toContain('if [[ "$main_sha" == "$GITHUB_SHA" ]]');
  expect(commands).toMatch(/imagetools inspect[\s\S]*linux\/amd64[\s\S]*linux\/arm64[\s\S]*commits\/main[\s\S]*:main/);
});
