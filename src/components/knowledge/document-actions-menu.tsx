import type { ReactNode } from "react";
import { FileCode2, MoreHorizontal } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { MenuCheckboxItem, MenuContent, MenuRoot, MenuTrigger } from "@/components/ui/menu";
import type { MarkdownSource } from "./document-header";

export function MarkdownSourceMenuItem({ source }: { source: MarkdownSource }) {
  return <MenuCheckboxItem aria-keyshortcuts="Meta+/ Control+/" checked={source.shown} disabled={source.disabled}
    onCheckedChange={source.toggle} icon={<FileCode2 className="h-4 w-4 shrink-0 text-kh-text-muted" aria-hidden="true" />}>
    Markdown source
  </MenuCheckboxItem>;
}

export function DocumentActionsMenu({ children, desktopOnly = false }: { children: ReactNode; desktopOnly?: boolean }) {
  return (
    <MenuRoot>
      <MenuTrigger type="button" aria-label="Document actions" className={buttonClasses({ variant: "ghost", icon: true, className: desktopOnly ? "hidden sm:inline-flex" : "" })}>
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" className="w-56">{children}</MenuContent>
    </MenuRoot>
  );
}
