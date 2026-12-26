"use client";

import { workspacePath } from "@/lib/hub-paths";
import { createContext, useContext, useEffect, useRef, useState, useCallback, startTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { WorkspaceAccessView, WorkspaceNavigationModel } from "@/server/workspace-admin";
import { writeStored } from "@/components/shell/use-persisted-state";

export type WorkspaceAuthorization = {
  access: WorkspaceAccessView;
  navigation: WorkspaceNavigationModel;
  confirmed: boolean;
  refresh: () => Promise<void>;
};
export const WorkspaceAuthorizationContext = createContext<WorkspaceAuthorization | null>(null);
export function useWorkspaceAuthorization() {
  const value = useContext(WorkspaceAuthorizationContext);
  if (!value) throw new Error("Workspace authorization requires the Workspace shell.");
  return value;
}

/**
 * Only lifecycle-level 409s say anything about Workspace authorization. Import,
 * editor and tree commands also use 409 for ordinary content conflicts; treating
 * those as access changes pauses in-flight work and hides the real domain error.
 *
 * An uncoded 409 remains conservative because the caller has not given us enough
 * information to distinguish lifecycle from content. A 403 is an explicit denial
 * and pauses immediately. A 404 is intentionally ambiguous (it may hide revocation
 * or simply mean a nested resource disappeared), so it revalidates without first
 * discarding the last confirmed Workspace authorization.
 */
const WORKSPACE_CONFLICTS_REQUIRING_REFRESH: ReadonlySet<string> = new Set([
  "WORKSPACE_ARCHIVED",
  "WORKSPACE_LIFECYCLE_VIOLATION",
]);

export function requestWorkspaceAccessCheck(status: number, code?: string) {
  if (status === 404) {
    window.dispatchEvent(new Event("kh:workspace-access-refresh"));
    return;
  }
  if (status === 409 && code !== undefined && !WORKSPACE_CONFLICTS_REQUIRING_REFRESH.has(code)) return;
  if (status === 403 || status === 409) window.dispatchEvent(new Event("kh:workspace-access-check"));
}

/** Navigation and capabilities are re-read for the affected browser, not just the actor. */
export function useWorkspaceAuthorizationRefresh(initialAccess: WorkspaceAccessView, initialNavigation: WorkspaceNavigationModel) {
  const router = useRouter();
  const pathname = usePathname();
  const [access, setAccess] = useState(initialAccess);
  const [navigation, setNavigation] = useState(initialNavigation);
  const [confirmed, setConfirmed] = useState(true);
  const [revoked, setRevoked] = useState(false);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const current = useRef(initialAccess);
  const currentNav = useRef(initialNavigation);
  const workspaceId = initialAccess.workspace.id;

  const navigationExpiry = useRef<{ workspaceId: string; until: number } | null>(null);
  const revalidate = useCallback(async (pageChange = false) => {
    // Only a page change may reuse the workspace picker. Access is always checked
    // directly, and explicit refreshes invalidate the picker even if they fail.
    const reuse = pageChange && navigationExpiry.current?.workspaceId === workspaceId && navigationExpiry.current.until > Date.now();
    if (!reuse) navigationExpiry.current = null;
    const request = ++generation.current;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    try {
      // Navigation is a projection, not the authorization authority. A focus
      // refresh can race SSO/group/navigation data and momentarily omit an
      // otherwise accessible Workspace. Always verify the current Workspace
      // directly before treating an omission as revocation. Neither read
      // depends on the other, so issue both at once.
      const [navResponse, response] = await Promise.all([
        reuse ? null : fetch("/api/workspaces", { cache: "no-store", signal: abort.signal }),
        fetch(`/api/workspaces/${workspaceId}`, { cache: "no-store", signal: abort.signal }),
      ]);
      if (navResponse && !navResponse.ok) throw new Error("Could not refresh workspace navigation.");
      const nav = navResponse ? await navResponse.json() as WorkspaceNavigationModel : currentNav.current;
      const mySpace = nav.items.find((item) => item.type === "PERSONAL");
      if (!mySpace) throw new Error("Personal workspace unavailable.");
      if (!response.ok && response.status !== 404) throw new Error("Could not refresh workspace access.");
      const fresh = response.ok ? await response.json() as WorkspaceAccessView : null;
      if (request !== generation.current) return;
      // A save dispatches `kh:workspace-mutation`, so this refresh usually
      // resolves inside save's push transition carrying values identical to
      // what the shell already shows. Applying them as urgent state would
      // re-render the shell mid-transition and discard the navigation (#63)
      // or the arrival refresh (#64). Unchanged values never reach state; a
      // real change arrives as a transition, never interrupting one in flight.
      if (JSON.stringify(currentNav.current) !== JSON.stringify(nav)) {
        currentNav.current = nav;
        startTransition(() => setNavigation(nav));
      }
      if (!fresh) {
        setConfirmed(false);
        setRevoked(true);
        // A document navigation drops the App Router cache and all mounted scope state.
        writeStored("session", "kh:workspace-access-notice", "1");
        window.location.replace(workspacePath(mySpace.id, "/knowledge?notice=access-changed"));
        return;
      }
      if (!reuse) navigationExpiry.current = { workspaceId, until: Date.now() + 10_000 };
      const changed = JSON.stringify(current.current) !== JSON.stringify(fresh);
      current.current = fresh;
      // Same race as above: an identical access view is the common case
      // after a mutation, and must not re-render the shell mid-transition.
      // `setConfirmed(true)` below already bails out when nothing changed.
      if (changed) startTransition(() => setAccess(fresh));
      setConfirmed(true);
      if (pathname.includes(workspacePath(workspaceId, "/settings")) && !fresh.actions.canOpenSettings) {
        router.replace(workspacePath(workspaceId, "/knowledge"));
      } else if (changed) {
        router.refresh();
      }
    } catch {
      // A timer/focus refresh is advisory. Keep the last confirmed access on a
      // transient network/server failure; every mutation is still authorized by
      // the server. A request that actually looked like access loss goes through
      // the "denied" event below, which sets confirmed=false before refreshing,
      // so a failed verification remains safely paused.
    }
  }, [workspaceId, pathname, router]);

  const refresh = useCallback(() => revalidate(), [revalidate]);
  useEffect(() => {
    void revalidate(true);
    let timer: ReturnType<typeof setInterval> | undefined;
    const schedule = () => {
      clearInterval(timer);
      if (document.visibilityState === "visible") timer = setInterval(() => void refresh(), 30_000);
    };
    const visible = () => {
      schedule();
      if (document.visibilityState === "visible") void refresh();
    };
    const trigger = () => { void refresh(); };
    const denied = () => { setConfirmed(false); void refresh(); };
    schedule();
    window.addEventListener("focus", trigger);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("kh:workspace-mutation", trigger);
    window.addEventListener("kh:workspace-access-refresh", trigger);
    window.addEventListener("kh:workspace-access-check", denied);
    return () => {
      ++generation.current;
      controller.current?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", trigger);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("kh:workspace-mutation", trigger);
      window.removeEventListener("kh:workspace-access-refresh", trigger);
      window.removeEventListener("kh:workspace-access-check", denied);
    };
  }, [refresh, revalidate]);
  return { access, navigation, confirmed, refresh, revoked };
}
