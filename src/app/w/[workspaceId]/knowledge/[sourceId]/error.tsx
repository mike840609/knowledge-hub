"use client";

import { useParams } from "next/navigation";
import { useRouteRetry } from "@/components/shell/use-route-retry";
import { Button } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";

/**
 * Speaks for a document as well, under either address. An error.tsx beside the document's page would be below
 * `loading.tsx`: the router first hears of its script in the answer, and keeps the loading screen until that is here.
 */
export default function SourceDocumentError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const retry = useRouteRetry(reset);
  const { documentId, code } = useParams<{ documentId?: string; code?: string }>();
  const [title, description] = documentId ?? code
    ? ["This document could not be loaded", "A temporary problem interrupted the read. Your place in the workspace is unchanged; try again."]
    : ["Something went wrong", "This section could not be loaded. The Source Tree is unchanged."];
  return (
    <StatusMessage
      title={title}
      description={description}
      action={<Button variant="secondary" size="lg" onClick={retry}>Retry</Button>}
    />
  );
}
