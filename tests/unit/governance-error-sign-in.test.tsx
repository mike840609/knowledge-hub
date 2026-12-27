// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GovernanceError, governanceFailure, GovernanceRequestError, isSignInExpired } from "@/components/workspaces/governance-error";
import { organizeFailure } from "@/components/knowledge/organize-messages";

const expired = { code: "AUTH_REQUIRED", message: "Sign in required." };

describe("an expired sign-in (operation gaps design, part 2)", () => {
  it("is said with the way back in, in another tab, so what is on this page stays", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<GovernanceError error={expired} />);
    const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe("Your sign-in has expired. Sign in again in a new tab, then come back here and try again.");
    const link = alert.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/login");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("offers sign-in for no other failure", () => {
    expect(renderToStaticMarkup(<GovernanceError error={{ code: "NOT_FOUND", message: "x" }} />)).not.toContain("/login");
  });

  it("is recognised from a request's failure", () => {
    expect(isSignInExpired(governanceFailure(new GovernanceRequestError(expired, 401)))).toBe(true);
    expect(isSignInExpired({ code: "REVISION_CONFLICT" })).toBe(false);
    expect(isSignInExpired(null)).toBe(false);
  });

  it("is said in words of its own in a toast", () => {
    expect(organizeFailure(governanceFailure(new GovernanceRequestError(expired, 401)))).toBe("Your sign-in has expired. Reload the page to sign in again.");
  });
});
