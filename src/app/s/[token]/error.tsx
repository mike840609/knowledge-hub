"use client";

import { useRouteRetry } from "@/components/shell/use-route-retry";
import { Button } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";

/** The Hub's own trouble, never the link's: it is thrown before any link is looked up (`share-read.ts`), so it says nothing about this one. */
export default function SharedUnavailable({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const retry = useRouteRetry(reset);
  return (
    <main>
      <StatusMessage
        title="This page is temporarily unavailable"
        description="Knowledge Hub could not load it just now. Try again in a few minutes."
        action={<Button variant="secondary" size="lg" onClick={retry}>Try again</Button>}
      />
    </main>
  );
}
