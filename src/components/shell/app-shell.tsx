"use client";

import { workspacePath } from "@/lib/hub-paths";
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";
import { BrandMark } from "@/components/ui/brand-mark";
import { usePathname } from "next/navigation";
import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { SourceView } from "@/modules/knowledge/application/knowledge-query-service";
import type { WorkspaceShellModel } from "@/server/knowledge-read";
import { NAV_TOGGLE_SHORTCUT } from "@/components/actions/action-registry";
import { DocumentActionsProvider } from "@/components/actions/document-actions";
import { PeekHost } from "@/components/knowledge/peek-host";
import { PEEK_REQUEST_EVENT } from "@/components/knowledge/peek-request";
import { plainClick } from "@/components/knowledge/typing-ahead";
import { NotePrefetchProvider } from "@/components/knowledge/document-row-link";
import { useIsWide } from "@/components/knowledge/use-is-wide";
import { WorkspaceKnowledgeNavigation } from "@/components/knowledge/workspace-knowledge-navigation";
import { SearchNavItem } from "@/components/search/search-nav-item";
import { buttonClasses } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { ToastProvider } from "@/components/ui/toast";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { matchesShortcut } from "@/lib/shortcut-keys";
import { DocumentTopbarContext, type DocumentTopbarState } from "./document-topbar-context";
import { TOGGLE_NAV_EVENT } from "./nav-toggle";
import { NavWidthHandle } from "./nav-width-handle";
import { InboxHeaderLink, PrimaryNav } from "./primary-nav";
import { Topbar } from "./topbar";
import { NotificationReadsProvider } from "./notification-reads";
import { useInboxUnread } from "./use-inbox-unread";
import { UserMenu } from "./user-menu";
import { useDeletedSession } from "./deleted-session";
import { isBoolean, readStored, removeStored, usePersistedJson } from "./use-persisted-state";
import { WorkspaceAuthorizationContext, useWorkspaceAuthorizationRefresh } from "./use-workspace-authorization";

function WorkspaceSidebarContent({
  model,
  knowledgeSlot,
  compact = false,
  inboxUnread,
  id,
}: {
  model: WorkspaceShellModel;
  knowledgeSlot: Ref<HTMLDivElement>;
  compact?: boolean;
  inboxUnread?: number;
  id?: string;
}) {
  const workspaceId = model.workspace.id;
  return (
    <>
      <div id={id} className="flex min-h-0 flex-1 flex-col">
        {/* Keep room for the tree's own scroll pane even on short displays. */}
        <div className={`kh-scroll-hover min-h-0 overflow-y-auto overscroll-contain ${compact ? "flex-1" : "max-h-[60%] shrink-0"}`}>
          <div className="flex flex-col gap-0.5 px-2">
            <SearchNavItem compact={compact} />
          </div>
          <PrimaryNav workspaceId={workspaceId} compact={compact} inboxUnread={inboxUnread} />
        </div>
        <div ref={knowledgeSlot} hidden={compact} className="min-h-0 flex-1" />
      </div>
      <div className="shrink-0 border-t border-kh-border p-2">
        <UserMenu
          identityId={model.workspace.type === "PERSONAL" ? model.identityId : undefined}
          identityName={model.identityName}
          identityEmpId={model.identityEmpId}
          canSignOut={model.canSignOut}
          workspaceId={workspaceId}
          compact={compact}
          insightsHref={!compact ? workspacePath(workspaceId, "/profile") : undefined}
        />
      </div>
    </>
  );
}

type ShellProps = {
  model: WorkspaceShellModel;
  sources: SourceView[] | null;
  children: ReactNode;
};

export function AppShell(props: ShellProps) {
  const { workspace, identityEmpId } = props.model;
  useDeletedSession(props.model.canSignOut ? props.model.identityId : undefined, workspace.type === "PERSONAL" ? workspace.id : undefined);
  return (
    <NotificationReadsProvider key={JSON.stringify([workspace.id, identityEmpId])}>
      <NotePrefetchProvider><ShellContent {...props} /></NotePrefetchProvider>
    </NotificationReadsProvider>
  );
}

function ShellContent({ model, sources, children }: ShellProps) {
  const workspaceId = model.workspace.id;
  const pathname = usePathname();
  const authorization = useWorkspaceAuthorizationRefresh(model.access, model.navigation);
  const inboxUnread = useInboxUnread();
  const [documentTopbar, setDocumentTopbar] = useState<DocumentTopbarState | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [navCollapsed, setNavCollapsed, navReady] = usePersistedJson("kh:nav-collapsed", false, isBoolean);
  const [accessNotice, setAccessNotice] = useState(false);
  const [desktopKnowledgeSlot, setDesktopKnowledgeSlot] = useState<HTMLDivElement | null>(null);
  const [drawerKnowledgeSlot, setDrawerKnowledgeSlot] = useState<HTMLDivElement | null>(null);
  const desktopNavId = useId();
  const drawerId = useId();
  const desktopTrigger = useRef<HTMLButtonElement>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const navOpener = useRef<HTMLElement | null>(null);
  const restoreNavFocus = useRef(true);
  const desktop = useIsWide();
  const inboxHref = workspacePath(workspaceId, "/inbox");
  const compact = navCollapsed;
  const sidebarWidth = navCollapsed ? "w-12" : "kh-nav-width";
  // Keep the first-paint width current for a later shell remount in this tab.
  useEffect(() => {
    if (navReady) document.documentElement.dataset.navCollapsed = String(navCollapsed);
  }, [navReady, navCollapsed]);
  const usesDrawer = !desktop;
  const drawerOpen = usesDrawer && navOpen && !authorization.revoked;

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("notice") === "access-changed" || readStored("session", "kh:workspace-access-notice") === "1") {
      setAccessNotice(true);
      removeStored("session", "kh:workspace-access-notice");
      url.searchParams.delete("notice");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
  }, []);

  const closeForHandoff = useCallback(() => {
    restoreNavFocus.current = false;
    setNavOpen(false);
  }, []);

  useEffect(() => {
    window.addEventListener("kh:open-inspector", closeForHandoff);
    window.addEventListener(PEEK_REQUEST_EVENT, closeForHandoff);
    return () => {
      window.removeEventListener("kh:open-inspector", closeForHandoff);
      window.removeEventListener(PEEK_REQUEST_EVENT, closeForHandoff);
    };
  }, [closeForHandoff]);

  useEffect(() => {
    if (!usesDrawer) setNavOpen(false);
  }, [usesDrawer]);

  useEffect(() => {
    closeForHandoff();
  }, [pathname, closeForHandoff]);

  const openNav = useCallback((opener?: HTMLElement) => {
    const active = document.activeElement;
    navOpener.current = opener ?? (active instanceof HTMLElement ? active : null);
    restoreNavFocus.current = true;
    setNavOpen(true);
    window.dispatchEvent(new CustomEvent("kh:open-nav"));
  }, []);

  const drawerOpener = useCallback(() => {
    const opener = navOpener.current;
    if (opener && opener !== document.body && opener.getClientRects().length) return opener;
    return (desktop ? desktopTrigger : mobileTrigger).current;
  }, [desktop]);

  const onSearchOpen = useCallback(() => {
    if (!drawerOpen) return null;
    closeForHandoff();
    return drawerOpener();
  }, [closeForHandoff, drawerOpen, drawerOpener]);

  // React click events also reach this handler from links in portaled menus.
  const closeDrawerForLink = useCallback((event: MouseEvent) => {
    if (!drawerOpen || !plainClick(event) || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]:not([download])");
    if (!link || (link.target && link.target.toLowerCase() !== "_self")) return;
    const current = window.location;
    const samePage = link.origin === current.origin && link.pathname === current.pathname && (!link.hash || link.hash === current.hash);
    if (samePage) setNavOpen(false);
    else closeForHandoff();
  }, [drawerOpen, closeForHandoff]);

  const toggleNav = useCallback(() => {
    const active = document.activeElement;
    const trigger = desktopTrigger.current;
    const inboxFocused = active instanceof HTMLAnchorElement && active.pathname === inboxHref
      && active.closest("aside") === trigger?.closest("aside");
    // Inbox is the one page whose content flips between a list and a split as
    // the rail changes width. Move focus to the control first, so the focused
    // list, filter or pane is not destroyed under the reader.
    const inboxContentFocused = pathname === inboxHref && active instanceof HTMLElement
      && (mainRef.current?.contains(active) ?? false);
    const compactDestinationFocused = navCollapsed && active instanceof HTMLElement
      && active.hasAttribute("data-compact-destination") && active.closest("aside") === trigger?.closest("aside");
    if (inboxFocused || inboxContentFocused || compactDestinationFocused || (!navCollapsed && desktopKnowledgeSlot?.contains(active))) {
      trigger?.focus();
    }
    setNavCollapsed((collapsed) => !collapsed);
  }, [desktopKnowledgeSlot, inboxHref, navCollapsed, pathname, setNavCollapsed]);

  const toggleNavigation = useCallback(() => {
    if (!usesDrawer) toggleNav();
    else if (drawerOpen) setNavOpen(false);
    else openNav();
  }, [drawerOpen, openNav, toggleNav, usesDrawer]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesShortcut(event, NAV_TOGGLE_SHORTCUT)) return;
      const dialogOrMenu = event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]');
      if (dialogOrMenu && dialogOrMenu.id !== drawerId) return;
      event.preventDefault();
      toggleNavigation();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(TOGGLE_NAV_EVENT, toggleNavigation);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(TOGGLE_NAV_EVENT, toggleNavigation);
    };
  }, [drawerId, toggleNavigation]);

  const desktopToggleLabel = compact ? "Expand navigation" : "Collapse navigation";
  const content = (
    <main ref={mainRef} id="kh-workspace-main" data-workspace-id={workspaceId} data-workspace-type={model.workspace.type} data-diagram-scope={model.identityId ? JSON.stringify([model.identityId, workspaceId]) : undefined} tabIndex={-1} className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-kh-bg outline-none has-[[data-document-pane]]:overflow-hidden">
      {authorization.revoked ? <p role="status">Workspace access changed. Returning to My Space…</p> : children}
    </main>
  );

  return (
    <WorkspaceAuthorizationContext.Provider value={authorization}>
      <DocumentTopbarContext.Provider value={{ document: documentTopbar, setDocument: setDocumentTopbar }}>
        <ToastProvider>
          <TooltipProvider delay={500} closeDelay={0}>
            <div className="flex h-screen flex-col overflow-hidden bg-kh-bg-subtle text-kh-text supports-[height:100dvh]:h-dvh">
              <a href="#kh-workspace-main" className="kh-skip-link">Skip to content</a>
              <Topbar
                model={model}
                onSearchOpen={onSearchOpen}
                menuTrigger={(
                  <button
                    ref={mobileTrigger}
                    type="button"
                    aria-label={inboxUnread > 0 ? `Open menu, ${inboxUnread} unread in Inbox` : "Open menu"}
                    aria-haspopup="dialog"
                    aria-expanded={drawerOpen}
                    aria-controls={drawerOpen ? drawerId : undefined}
                    onClick={(event) => openNav(event.currentTarget)}
                    className={buttonClasses({ variant: "ghost", icon: true })}
                  >
                    <span aria-hidden="true" className="relative">
                      <Menu className="h-4 w-4" />
                      {/* The Inbox is behind this button; the count is in there, on its row. */}
                      {inboxUnread > 0 ? <span data-unread-dot className="absolute -right-1 -top-1 size-2 rounded-full bg-kh-primary ring-2 ring-kh-bg-raised" /> : null}
                    </span>
                  </button>
                )}
              />
              {accessNotice && <p role="status" className="border-b border-kh-border bg-kh-bg p-3 text-body">You no longer have access to this workspace.<button aria-label="Dismiss access notice" className="ml-3 underline" onClick={() => setAccessNotice(false)}>Dismiss</button></p>}
              {!authorization.confirmed && !authorization.revoked && <p role="alert" className="bg-kh-bg p-3 text-body text-kh-danger">Unable to confirm workspace access. Changes are paused. <button className="underline" onClick={() => void authorization.refresh()}>Retry</button></p>}
              <div className="flex min-h-0 flex-1">
                <aside aria-label="Workspace navigation" data-nav-restoring={navReady ? undefined : ""} className={`relative hidden shrink-0 border-r border-kh-border bg-kh-bg-sunken lg:flex lg:flex-col ${sidebarWidth}`}>
                  <div className={`flex h-12 shrink-0 items-center gap-1 px-2 ${compact ? "justify-center" : ""}`}>
                    {!compact && (
                      <>
                        <BrandMark />
                        <span className="min-w-0 flex-1 truncate text-caption font-semibold text-kh-text">Knowledge Hub</span>
                        <InboxHeaderLink workspaceId={workspaceId} unread={inboxUnread} />
                      </>
                    )}
                    <Tooltip label={desktopToggleLabel} shortcut={NAV_TOGGLE_SHORTCUT} side={compact ? "right" : "bottom"}>
                      <button
                        ref={desktopTrigger}
                        type="button"
                        onClick={() => toggleNav()}
                        aria-label={desktopToggleLabel}
                        aria-keyshortcuts={NAV_TOGGLE_SHORTCUT}
                        aria-expanded={!compact}
                        aria-controls={desktopNavId}
                        className={buttonClasses({ variant: "ghost", icon: true, size: compact ? "md" : "sm" })}
                      >
                        {compact ? <PanelLeftOpen className="h-4 w-4" aria-hidden="true" /> : <PanelLeftClose className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    </Tooltip>
                  </div>
                  <WorkspaceSidebarContent model={model} knowledgeSlot={setDesktopKnowledgeSlot} compact={compact} inboxUnread={compact ? inboxUnread : undefined} id={desktopNavId} />
                  {compact ? null : <NavWidthHandle navId={desktopNavId} />}
                </aside>
                {authorization.revoked ? content : <DocumentActionsProvider workspaceId={workspaceId}><PeekHost>{content}</PeekHost></DocumentActionsProvider>}
              </div>
              <Drawer
                id={drawerId}
                side="left"
                open={drawerOpen}
                onOpenChange={setNavOpen}
                title="Menu"
                surfaceClassName="!w-[17rem] bg-kh-bg-sunken"
                contentClassName="flex flex-col"
                finalFocus={() => restoreNavFocus.current && drawerOpener()}
              >
                <div onClick={closeDrawerForLink} className="flex min-h-0 flex-1 flex-col pt-2">
                  <WorkspaceSidebarContent model={model} knowledgeSlot={setDrawerKnowledgeSlot} inboxUnread={inboxUnread} />
                </div>
              </Drawer>
              {!authorization.revoked && (
                <WorkspaceKnowledgeNavigation
                  userId={model.identityId}
                  workspaceId={workspaceId}
                  sources={sources}
                  target={drawerOpen && drawerKnowledgeSlot ? drawerKnowledgeSlot : desktopKnowledgeSlot}
                  onClick={closeDrawerForLink}
                />
              )}
            </div>
          </TooltipProvider>
        </ToastProvider>
      </DocumentTopbarContext.Provider>
    </WorkspaceAuthorizationContext.Provider>
  );
}
