"use client";

import { clearDiagramCache } from "@/components/knowledge/diagram-cache";
import { buttonClasses } from "@/components/ui/button";

export function SignOutButton() {
  return (
    <button type="submit" onClick={clearDiagramCache} className={buttonClasses({ variant: "secondary" })}>
      Sign out
    </button>
  );
}
