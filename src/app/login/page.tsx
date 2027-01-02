import { CircleAlert, Compass } from "lucide-react";
import { redirect } from "next/navigation";
import { auth, signIn } from "@/auth";
import { isSharedReturn, safeReturnTo } from "@/lib/auth-paths";
import { documentAnchor, isPrivateDocumentPath } from "@/lib/private-return";
import { identityProviderKind } from "@/server/config";
import { buttonClasses } from "@/components/ui/button";
import { GoogleSignInButton } from "./google-sign-in-button";
import { LoginIllustration } from "./login-illustration";

export const metadata = { title: "Sign in to Knowledge Hub" };
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[]; error?: string | string[] }>;
}) {
  if (identityProviderKind() !== "google") redirect("/");

  const { returnTo, error } = await searchParams;
  const target = safeReturnTo(typeof returnTo === "string" ? returnTo : undefined);

  // A failed callback still reaches this page. When the failure was a retry of
  // an already-consumed code, the first attempt has signed the visitor in, so
  // an existing session must win over the error message.
  if (await auth()) redirect(target);

  const failure = typeof error === "string" && error.length > 0;
  const returnToDocument = isPrivateDocumentPath(target.split("?", 1)[0]);

  async function continueWithGoogle(form: FormData) {
    "use server";
    const anchor = returnToDocument ? documentAnchor(form.get("anchor")) : "";
    await signIn("google", { redirectTo: target + anchor });
  }

  return (
    <main className="flex min-h-screen supports-[min-height:100dvh]:min-h-dvh items-center bg-kh-bg">
      <section className="kh-page flex flex-col items-center gap-6 py-6 text-center [@media(max-height:399px)]:gap-2 [@media(max-height:399px)]:py-2">
        <LoginIllustration />
        <div>
          <h1 className="text-balance text-display font-semibold text-kh-text sm:text-page-title">
            Sign in to Knowledge Hub
          </h1>
          <p className="mt-2 text-balance text-body [@media(max-height:360px)]:hidden text-kh-text-muted sm:text-title">
            {isSharedReturn(target)
              ? "Use your Google account to open the shared link."
              : "Use your Google account to open My Space."}
          </p>
        </div>
        <div className="w-80 max-w-full">
          {failure ? (
            <p
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-md border border-kh-danger-border bg-kh-danger-bg p-3 text-left text-body-sm text-kh-danger"
            >
              <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
              Sign-in didn&apos;t complete. Please try again.
            </p>
          ) : null}
          <form action={continueWithGoogle}>
            <GoogleSignInButton returnToDocument={returnToDocument} />
          </form>
          <div className="my-3 flex items-center [@media(max-height:399px)]:my-1 gap-3 text-body-sm text-kh-text-muted">
            <span className="h-px flex-1 bg-kh-border" />or<span className="h-px flex-1 bg-kh-border" />
          </div>
          {/* A full navigation lets the demo warn about unsaved edits on browser Back. */}
          <a href="/demo" className={buttonClasses({ variant: "soft", size: "lg", className: "w-full" })}>
            <Compass aria-hidden="true" className="size-5" />
            Explore demo
          </a>
          <p className="mt-2 text-caption text-kh-text-muted">No account required · 24-hour demo</p>
          <a href="/privacy" target="_blank" rel="noopener noreferrer"
            className="kh-focus-ring mt-3 inline-flex min-h-8 items-center rounded-md text-body-sm text-kh-link underline underline-offset-4">
            Privacy and data<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </section>
    </main>
  );
}
