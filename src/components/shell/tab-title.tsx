"use client";

import { useTabTitle } from "@/components/knowledge/use-tab-title";

/**
 * Names the tab after what the page shows, for a server page whose name is its content's: the page has already
 * read it, where `generateMetadata` would read it again. One per page (`useTabTitle`).
 */
export function TabTitle({ name }: { name: string }) {
  useTabTitle(name);
  return null;
}
