import { phase3NoSessionOrigin, phase3UnconfiguredOrigin } from "../e2e/fixtures/phase3-identities";
import { compactOrigin } from "../e2e/fixtures/compact-urls";
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { e2eSpecSource, e2eUrlMode, requiredE2eServices } from "../../scripts/test/e2e-services";

const source = (name: string) => readFileSync(new URL(`../e2e/${name}`, import.meta.url), "utf8");

describe("E2E service requirements", () => {
  test("the suites explicitly choose which private addresses to emit", () => {
    expect(e2eUrlMode({})).toBe("shares");
    expect(e2eUrlMode({ KM_E2E_COMPACT_URLS: "true" })).toBe("true");
  });
  test("personal workspace needs only the local application", () => {
    expect(requiredE2eServices([source("personal-workspace.spec.ts")])).toEqual({ personas: false, unconfigured: false, noSession: false, compact: false });
  });
  test("anonymous share readers need the fail-closed server, not the SSO fixture build", () => {
    expect(requiredE2eServices([source("share-link.spec.ts")])).toEqual({ personas: false, unconfigured: true, noSession: false, compact: false });
  });
  test("a configured no-session origin requires its own fixture server", () => {
    expect(new Set([phase3NoSessionOrigin(), phase3UnconfiguredOrigin(), compactOrigin()]).size).toBe(3);
    expect(requiredE2eServices(["phase3NoSessionOrigin()"]).noSession).toBe(true);
    expect(requiredE2eServices(["phase3NoSessionOrigin()"]).personas).toBe(true);
  });
  test("compact URLs need the second server", () => {
    expect(requiredE2eServices([source("zz-compact-urls.spec.ts")])).toEqual({ personas: false, unconfigured: false, noSession: false, compact: true });
  });
  test("combines governance, anonymous-reader and availability coverage", () => {
    expect(requiredE2eServices([source("phase3-identity-harness.spec.ts"), source("share-link.spec.ts"), source("zz-compact-urls.spec.ts")])).toEqual({ personas: true, unconfigured: true, noSession: false, compact: true });
  });
  test("a spec that reaches SSO personas only through a helper it imports still needs them", () => {
    const spec = new URL("../e2e/review-paragraph-comment.spec.ts", import.meta.url).pathname;
    expect(requiredE2eServices([e2eSpecSource(spec)]).personas).toBe(true);
  });
  test("importing the module that defines an origin is not using it", () => {
    const spec = new URL("../e2e/share-link.spec.ts", import.meta.url).pathname;
    expect(requiredE2eServices([e2eSpecSource(spec)])).toEqual({ personas: false, unconfigured: true, noSession: false, compact: false });
  });
  test("a spec with no helper imports reads as its own source", () => {
    const spec = new URL("../e2e/personal-workspace.spec.ts", import.meta.url).pathname;
    expect(e2eSpecSource(spec)).toContain(source("personal-workspace.spec.ts"));
  });
});
