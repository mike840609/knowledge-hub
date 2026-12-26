"use client";

import { LoaderCircle } from "lucide-react";
import { useFormStatus } from "react-dom";
import { buttonClasses } from "@/components/ui/button";
import { documentAnchor } from "@/lib/private-return";

export function GoogleSignInButton({ returnToDocument }: { returnToDocument: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={returnToDocument ? "anchor" : undefined}
      // The browser carries a fragment through the login redirect. Middleware never sees it.
      onClick={returnToDocument ? event => { event.currentTarget.value = documentAnchor(window.location.hash); } : undefined}
      disabled={pending}
      className={buttonClasses({ variant: "secondary", size: "lg", className: "w-full" })}
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
      ) : (
        <span aria-hidden="true" className="size-5 bg-[url('/icons/google.svg')] bg-contain" />
      )}
      <span aria-live="polite">{pending ? "Connecting to Google…" : "Continue with Google"}</span>
    </button>
  );
}
