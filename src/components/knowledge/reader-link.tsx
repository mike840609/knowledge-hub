import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";
import { isShareReaderPath } from "@/lib/share-paths";

type Props = Omit<ComponentPropsWithoutRef<"a">, "href"> & { href: string; prefetch?: boolean };

/**
 * A client transition keeps the previous document's referrer and frame policy.
 * Load a reader as a document so its grant stays out of subsequent Referer headers.
 */
export function ReaderLink({ href, prefetch, ...props }: Props) {
  if (isShareReaderPath(href.split(/[?#]/, 1)[0])) return <a href={href} {...props} />;
  return <Link href={href} prefetch={prefetch} {...props} />;
}
