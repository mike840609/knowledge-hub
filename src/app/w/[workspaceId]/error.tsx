"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { isOpenPage, workspacePath } from "@/lib/hub-paths";
import { useRouteRetry } from "@/components/shell/use-route-retry";
import { Button, buttonClasses } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";

/**
 * Covers every workspace route that had no boundary of its own — search,
 * sources and settings — while the knowledge tree keeps its narrower one.
 * Rendering inside the workspace layout means the shell and the sidebar
 * survive the error, so the reader can navigate away rather than reload.
 */
export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const pathname = usePathname();
  const homeHref = workspaceId ? workspacePath(workspaceId, "/home") : "/";
  const retry = useRouteRetry(reset);
  return (
    <StatusMessage
      title="This page could not be loaded"
      description="Check your connection and try again. If the problem continues, open another page from the sidebar."
      action={<>
        <Button variant="secondary" size="lg" onClick={retry}>Retry this page</Button>
        {/* On Home it would lead to the page that just failed. */}
        {isOpenPage(pathname, homeHref) ? null : <Link className={buttonClasses({ variant: "ghost", size: "lg" })} href={homeHref}>Go to Home</Link>}
      </>}
    />
  );
}
