import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const workflow = parse(readFileSync(".github/workflows/label.yml", "utf8"));

it("only labels same-repository pull requests with a writable token", () => {
  expect(workflow.on).toEqual({ pull_request: {
    types: ["opened", "synchronize", "reopened"], branches: ["main"],
  } });
  expect(workflow.permissions).toEqual({});
  const job = workflow.jobs.label;
  expect(job.if).toBe("github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]' && github.event.pull_request.user.login != 'dependabot[bot]'");
  expect(job.permissions).toEqual({ contents: "read", "pull-requests": "write" });
});

it("runs the pinned label action alone without checking out or executing the change", () => {
  expect(workflow.jobs.label.steps).toEqual([{ uses: expect.stringMatching(/^actions\/labeler@[0-9a-f]{40}$/) }]);
});
