import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { auth, signOut } from "@/auth";
import { redirect } from "next/navigation";

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => null),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

vi.mock("@/app/demo/demo-workspace", () => ({ DemoWorkspace: () => <div>Demo workspace</div> }));

import DemoPage from "@/app/demo/page";
import LoginPage from "@/app/login/page";
import { POST as signOutRoute } from "@/app/api/sign-out/route";

const signedIn = {
  user: { hubUserId: "u1", empId: "DEMO-ABC1234567", orgCode: "DEMO", displayName: "Wang" },
};

// `auth` and `redirect` are overloaded next-auth/Next.js types; the mocks only
// need the plain call shape.
const authMock = auth as unknown as ReturnType<typeof vi.fn>;
const redirectMock = redirect as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  authMock.mockResolvedValue(null);
  redirectMock.mockClear();
});

afterEach(() => vi.unstubAllEnvs());

describe("Google demo auth UI", () => {
  it("renders the Google sign-in entry point", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    const element = await LoginPage({ searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(element);
    expect(html).toContain("My Space");
    expect(html).toContain("Explore demo");
    expect(html).toContain('href="/demo"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain("Privacy and data");
    expect(html).toContain("Continue with Google");
  });

  it("describes a shared destination without displaying its token", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    const element = await LoginPage({ searchParams: Promise.resolve({ returnTo: "/s/private-token/open" }) });
    const html = renderToStaticMarkup(element);
    expect(html).toContain("shared link");
    expect(html).not.toContain("private-token");
    expect(html).toContain('href="/privacy"');
    expect(html).toContain("Continue with Google");
  });

  it("explains a failed callback and offers a retry", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    const element = await LoginPage({
      searchParams: Promise.resolve({ error: "Configuration" }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Please try again.");
    expect(html).not.toContain("Configuration");
    expect(html).toContain("Continue with Google");
  });

  it("sends an already signed-in visitor to the requested destination", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    authMock.mockResolvedValue(signedIn as never);
    await LoginPage({ searchParams: Promise.resolve({ returnTo: "/s/token", error: "Configuration" }) });
    expect(redirectMock).toHaveBeenCalledWith("/s/token");
  });

  it("sends a non-Google deployment away from the Google login page", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "local");
    await LoginPage({ searchParams: Promise.resolve({}) });
    expect(redirectMock).toHaveBeenCalledWith("/");
  });

  it("opens the sandbox for signed-out visitors only on Google deployments", async () => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    expect(renderToStaticMarkup(await DemoPage())).toContain("Demo workspace");
    expect(redirectMock).not.toHaveBeenCalled();
    authMock.mockResolvedValue(signedIn);
    await DemoPage();
    expect(redirectMock).toHaveBeenCalledWith("/");
  });

  it.each(["local", "company-sso"])("keeps the demo out of %s deployments", async (kind) => {
    vi.stubEnv("KM_IDENTITY_PROVIDER", kind);
    authMock.mockClear();
    await DemoPage();
    expect(redirectMock).toHaveBeenCalledWith("/");
    expect(authMock).not.toHaveBeenCalled();
  });

  it("ends the session on Google deployments only", async () => {
    const signOutMock = signOut as unknown as ReturnType<typeof vi.fn>;
    signOutMock.mockClear();
    vi.stubEnv("KM_IDENTITY_PROVIDER", "company-sso");
    expect((await signOutRoute()).status).toBe(404);
    expect(signOutMock).not.toHaveBeenCalled();
    vi.stubEnv("KM_IDENTITY_PROVIDER", "google");
    const ended = await signOutRoute();
    expect(signOutMock).toHaveBeenCalledExactlyOnceWith({ redirect: false });
    expect(ended.status).toBe(204);
  });
});
