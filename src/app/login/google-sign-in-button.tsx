"use client";

import { LoaderCircle } from "lucide-react";
import { useFormStatus } from "react-dom";
import { buttonClasses } from "@/components/ui/button";

export function GoogleSignInButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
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
