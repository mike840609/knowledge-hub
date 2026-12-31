import type { ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { MenuContent, MenuRoot, MenuTrigger } from "@/components/ui/menu";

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
