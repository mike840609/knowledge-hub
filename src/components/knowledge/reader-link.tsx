import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";
import { isShareReaderPath } from "@/lib/share-paths";
import { DocumentRowLink } from "./document-row-link";

/** Without `prefetch={false}`, a link takes its place in the document lists' prefetch budget. */
type Props = Omit<ComponentPropsWithoutRef<"a">, "href"> & { href: string; prefetch?: false };

/**
 * A client transition keeps the previous document's referrer and frame policy.
 * Load a reader as a document so its grant stays out of subsequent Referer headers.
 */
export function ReaderLink({ href, prefetch, ...props }: Props) {
  if (isShareReaderPath(href.split(/[?#]/, 1)[0])) return <a href={href} {...props} />;
  return prefetch === false ? <Link href={href} prefetch={false} {...props} /> : <DocumentRowLink href={href} {...props} />;
}
