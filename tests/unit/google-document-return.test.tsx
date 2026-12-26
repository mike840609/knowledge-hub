// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";
import { signIn } from "@/auth";
import { documentAnchor } from "@/lib/private-return";

vi.mock("@/auth", () => ({ auth: async () => null, signIn: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  history.replaceState(null, "", "/");
});

const current = "/d/AZLzpFtsfY6fASNFZ4mrzQ?revision=1";
const legacy = "/w/0199f100-0000-7000-8000-000000000001/knowledge/0199f100-0000-7000-8000-000000000101/0192f3a4-5b6c-7d8e-9f01-23456789abcd/edit";
const block = "#kh-block-0192f3a4-5b6c-7d8e-9f01-23456789abcd";

it("bounds the encoded callback cookie and rejects unrelated form data", () => {
  expect(documentAnchor("#" + "x".repeat(4096))).toBe("");
  expect(documentAnchor("#" + "文".repeat(512))).toBe("");
  expect(documentAnchor(new File([], "anchor"))).toBe("");
});

it.each([
  [current, "#instructions", "#instructions"],
  [current, "#請假流程", "#" + encodeURIComponent("請假流程")],
  [legacy, block, block],
  [current, "#%0D%0A", ""],
  [current, "#%FF", ""],
  [current, "#access_token=private", ""],
  [current, "#//other.example", ""],
  ["/s/token/open", "#instructions", ""],
  ["/search", "#instructions", ""],
  ["//other.example", "#instructions", ""],
])("hands Google sign-in only a document anchor for %s %s", async (returnTo, hash, suffix) => {
  vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  history.replaceState(null, "", "/login?returnTo=" + encodeURIComponent(returnTo) + hash);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    const page = await LoginPage({ searchParams: Promise.resolve({ returnTo }) });
    await act(async () => root.render(page));
    await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")!.click());
    expect(signIn).toHaveBeenCalledWith("google", { redirectTo: (returnTo.startsWith("//") ? "/" : returnTo) + suffix });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
