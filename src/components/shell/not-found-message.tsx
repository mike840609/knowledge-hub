"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { buttonClasses } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";
import { workspacePath } from "@/lib/hub-paths";

/**
 * What stands where a page of the Workspace is not there for this reader. It never says which of the
 * two it is, and offers two ways on. A not-found page is given no params, so they come from the address.
 */
export function NotFoundMessage() {
  const { workspaceId } = useParams<{ workspaceId?: string }>();
  const href = (path: string) => workspaceId ? workspacePath(workspaceId, path) : path;
  return (
    <StatusMessage
      title="Not found or no access"
      description="This content does not exist or you do not have access to it."
      action={<>
        <Link className={buttonClasses({ variant: "secondary", size: "lg" })} href={workspaceId ? href("/home") : "/"}>Go to Home</Link>
        <Link className={buttonClasses({ variant: "ghost", size: "lg" })} href={href("/search")}>Search</Link>
      </>}
    />
  );
}
