"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PageArrival } from "@/components/shell/page-arrival";
import { InspectorContext } from "./inspector-context";
import { DocumentSkeleton } from "./knowledge-skeletons";
import { useScrollRestoration } from "./use-scroll-restoration";

export function KnowledgeLayout({ children }: { children: ReactNode }) {
  return (
    <KnowledgePane>
      <PageArrival loading={<DocumentSkeleton />}>{children}</PageArrival>
    </KnowledgePane>
  );
}

/** Personal URLs supply their own loading boundary after checking the document's scope. */
export function KnowledgePane({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useScrollRestoration(contentRef, pathname);

  useEffect(() => {
    const close = () => setInspectorOpen(false);
    window.addEventListener("kh:open-nav", close);
    return () => window.removeEventListener("kh:open-nav", close);
  }, []);

  return (
    <InspectorContext.Provider value={{ open: inspectorOpen, setOpen: setInspectorOpen }}>
      <div ref={contentRef} className="h-full min-h-0 min-w-0 overflow-hidden overscroll-contain [&:not(:has([data-document-pane]))]:overflow-y-auto">
        {children}
      </div>
    </InspectorContext.Provider>
  );
}
