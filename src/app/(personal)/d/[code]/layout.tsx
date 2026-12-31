import type { ReactNode } from "react";
import { headers } from "next/headers";
import { ScriptsFirst } from "@/components/shell/scripts-first";
import { REQUEST_PATH_HEADER } from "@/lib/share-paths";
import { personalDocumentParams } from "@/server/personal-routes";

/**
 * Settles access above `loading.tsx`: once the skeleton streams, a hidden note can no longer answer 404.
 * The page checks again for itself, because a layout is not rendered anew when only the query changes.
 */
export default async function PersonalDocumentLayout({ params, children }: { params: Promise<{ code: string }>; children: ReactNode }) {
  const [{ code }, requestHeaders] = await Promise.all([params, headers()]);
  // Layouts get no searchParams; the middleware sets this header on every page request.
  const archived = new URLSearchParams(requestHeaders.get(REQUEST_PATH_HEADER)?.split("?")[1]).getAll("includeArchived");
  await personalDocumentParams(code, archived.length === 1 && archived[0] === "true");
  return <><ScriptsFirst />{children}</>;
}
