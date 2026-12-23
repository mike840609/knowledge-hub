"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Globe, LockKeyhole, Users, X } from "lucide-react";
import { Dialog } from "@base-ui-components/react/dialog";
import { Popover } from "@base-ui-components/react/popover";
import { writeLinkToClipboard, type ShareTarget } from "@/components/actions/action-menu";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Timestamp } from "@/components/ui/timestamp";
import { useToast } from "@/components/ui/toast";
import {
  GovernanceError,
  governanceFailure,
  governanceRequest,
  type GovernanceFailure,
} from "@/components/workspaces/governance-error";
import { dialogBackdropClasses, dialogPopupClasses } from "@/components/ui/dialog";
import { DialogCloseButton } from "@/components/ui/dialog-close";
import { NamedShareRecipients } from "./named-share-recipients";
import { peopleCount } from "./people-count";
import { RecipientPicker, type Recipient } from "./recipient-picker";
import { ShareLinksSkeleton } from "./knowledge-skeletons";
import { announceShareLinksChanged } from "./shared-folders";

type ShareLink = {
  id: string;
  label: string | null;
  path: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  active: boolean;
  totalViews: number;
  lastViewedAt: string | null;
  audience: "LINK" | "NAMED";
  recipientCount: number | null;
};

type Mode = "LINK" | "NAMED";

/** Link first: it is the default, needs nothing filled in, and works for people outside the Hub. */
const MODES: readonly { value: Mode; label: string }[] = [
  { value: "LINK", label: "Anyone with the link" },
  { value: "NAMED", label: "Specific people" },
];

/** What a holder is given: a named share opens through the sign-in-aware route. */
const sharePath = (link: ShareLink) => (link.audience === "NAMED" ? `${link.path}/open` : link.path);

const EXPIRY_OPTIONS = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
] as const;

const DEFAULT_EXPIRY_DAYS = 30;

/** A shared folder a document is also visible through (folder share spec §8). */
type ViaFolder = { folderNodeId: string; name: string };
type ViaSource = { sourceId: string; name: string };

const targetKey = (target: ShareTarget | null) => (target === null ? null : "documentId" in target ? `document:${target.documentId}` : "folderNodeId" in target ? `folder:${target.folderNodeId}` : `source:${target.sourceId}`);
const linksUrl = (target: ShareTarget) => ("documentId" in target ? `/api/documents/${target.documentId}/share-links` : "folderNodeId" in target ? `/api/tree-nodes/${target.folderNodeId}/share-links` : `/api/sources/${target.sourceId}/share-links`);

const views = (link: ShareLink) => `${link.totalViews} ${link.totalViews === 1 ? "view" : "views"}`;

/**
 * Where the popover hangs: the button, or the place it was last seen. A refused request pauses the workspace's
 * permissions, which takes the Share button off the page while the popover still has the reason to show.
 */
function lastSeen(button: HTMLElement) {
  let seen: DOMRect | null = null;
  return {
    contextElement: button,
    getBoundingClientRect: () => {
      const now = button.getBoundingClientRect();
      if (seen === null || now.width > 0) seen = now;
      return seen;
    },
  };
}

/** Under `anchor`, the button that asked, or a centred dialog where there is none. What it holds is the same. */
export function ShareLinkDialog({
  target,
  anchor = null,
  onOpenChange,
  onBusyChange,
  onRetarget,
}: {
  target: ShareTarget | null;
  anchor?: HTMLElement | null;
  onOpenChange: (open: boolean) => void;
  /** Whether a request is out. */
  onBusyChange?: (busy: boolean) => void;
  /** Where "Also visible through the shared folder" goes: the same dialog, for that folder. */
  onRetarget?: (target: ShareTarget) => void;
}) {
  const toast = useToast();
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [labels, setLabels] = useState({ LINK: "", NAMED: "" });
  const [confirmingRestriction, setConfirmingRestriction] = useState(false);
  const isDocument = target !== null && "documentId" in target;
  const [expiresInDays, setExpiresInDays] = useState<number>(DEFAULT_EXPIRY_DAYS);
  const [mode, setMode] = useState<Mode>("LINK");
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [managing, setManaging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const notifyBusy = useRef(onBusyChange);
  notifyBusy.current = onBusyChange;
  useEffect(() => notifyBusy.current?.(busy), [busy]);
  const place = useMemo(() => (anchor ? lastSeen(anchor) : null), [anchor]);
  const popup = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<GovernanceFailure | null>(null);
  const [confirmingRevoke, setConfirmingRevoke] = useState<string | null>(null);
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [reviewCapability, setReviewCapability] = useState({ read: false, write: false });
  const [origin, setOrigin] = useState("");
  const [viaFolders, setViaFolders] = useState<ViaFolder[]>([]);
  const [viaSources, setViaSources] = useState<ViaSource[]>([]);
  // The document or folder the dialog is open for right now. A response for any
  // other — the dialog was closed and reopened elsewhere before it arrived — is
  // dropped rather than shown with this one's buttons.
  const key = targetKey(target);
  const current = useRef<string | null>(key);
  current.current = key;
  const isFolder = target !== null && "folderNodeId" in target;
  const isSource = target !== null && "sourceId" in target;
  const sourceName = isSource ? target.name : undefined;
  const folderName = target !== null && "folderNodeId" in target ? target.name : undefined;

  // A change that fails after the reader has moved on has no form left to say so in.
  const failed = (asked: string | null, failure: unknown) => {
    const reason = governanceFailure(failure);
    if (current.current === asked) setError(reason);
    else toast({ message: reason.message, tone: "danger" });
  };

  const readGeneration = useRef(0);
  const load = useCallback(async (next: ShareTarget) => {
    const loadingKey = targetKey(next);
    const generation = ++readGeneration.current;
    try {
      const result = await governanceRequest<{ links: ShareLink[]; viaFolders?: ViaFolder[]; viaSources?: ViaSource[]; reviewReadAvailable?: boolean; reviewWritesEnabled?: boolean }>(linksUrl(next));
      if (current.current !== loadingKey || generation !== readGeneration.current) return;
      setLinks(result.links);
      setViaFolders(Array.isArray(result.viaFolders) ? result.viaFolders : []);
      setViaSources(Array.isArray(result.viaSources) ? result.viaSources : []);
      setReviewCapability({ read: result.reviewReadAvailable === true, write: result.reviewWritesEnabled === true });
    } catch (failure) {
      if (current.current !== loadingKey || generation !== readGeneration.current) return;
      if ("documentId" in next) setLinks(null);
      setError(governanceFailure(failure));
    }
  }, []);

  // Keyed on the target's identity, not the object: the host hands the same folder a new object per request.
  const targetRef = useRef(target);
  targetRef.current = target;
  useEffect(() => {
    setOrigin(window.location.origin);
    setLinks(null);
    setViaFolders([]);
    setViaSources([]);
    setReviewCapability({ read: false, write: false });
    setLabels({ LINK: "", NAMED: "" });
    setConfirmingRestriction(false);
    setExpiresInDays(DEFAULT_EXPIRY_DAYS);
    setMode("LINK");
    setRecipients([]);
    setManaging(null);
    setError(null);
    setConfirmingRevoke(null);
    setManualCopy(null);
    setCopied(null);
    setCreated(null);
    if (targetRef.current) void load(targetRef.current);
  }, [key, load]);

  // Copying runs on the reader's own click, never after a network wait: a
  // clipboard write that has outlived its click is refused by some browsers.
  const copy = async (link: ShareLink) => {
    if (await writeLinkToClipboard(sharePath(link))) {
      setError(previous => previous?.code === "COPY_FAILED" ? null : previous);
      setManualCopy(null);
      setCopied(link.id);
    } else {
      setCopied(null);
      setManualCopy(link.id);
      setError({ code: "COPY_FAILED", message: "The browser blocked the clipboard. Select the address below and copy it manually." });
    }
  };

  const onRecipientCount = useCallback((linkId: string, count: number) => {
    setLinks((existing) => existing?.map((link) => (link.id === linkId ? { ...link, recipientCount: count } : link)) ?? existing);
  }, []);

  // A folder's or a source's link opens more than what is on the screen, so that is said first.
  const covers = isSource
    ? "Covers every document in this source, including documents added later. "
    : isFolder
      ? "Covers every document in this folder and its subfolders, including documents added later. "
      : "";
  const active = links?.filter((link) => link.active) ?? [];
  const inactive = links?.filter((link) => !link.active) ?? [];

  const general = active.filter(link => link.audience === "LINK");
  const groups = active.filter(link => link.audience === "NAMED");
  const publicAccess = general.length > 0;
  const canRevokeAll = general.length > 1;

  useEffect(() => {
    setConfirmingRestriction(false);
  }, [general.length]);

  // Ask the server again at expiry, including for a dialog left open overnight.
  useEffect(() => {
    if (!isDocument || !links || busy) return;
    const earliest = Math.min(...links.flatMap(link => link.active && link.expiresAt ? [Date.parse(link.expiresAt)] : []));
    if (!Number.isFinite(earliest)) return;
    const timer = window.setTimeout(() => {
      if (targetRef.current) void load(targetRef.current);
    }, Math.min(2147483647, Math.max(1000, earliest - Date.now() + 100)));
    return () => window.clearTimeout(timer);
  }, [links, isDocument, load, busy]);

  const restrict = async () => {
    if (!target || !isDocument || busy || !canRevokeAll) return;
    readGeneration.current += 1;
    setBusy(true);
    setError(null);
    try {
      await governanceRequest(linksUrl(target), "PATCH", { generalAccess: "RESTRICTED" });
      announceShareLinksChanged();
      if (current.current !== key) return;
      setConfirmingRestriction(false);
      setConfirmingRevoke(null);
      await load(target);
    } catch (failure) {
      failed(key, failure);
    } finally {
      setBusy(false);
    }
  };

  const Surface = anchor ? Popover : Dialog;

  const creationForm = (audience: Mode) => {
    const named = audience === "NAMED";
    const label = labels[audience];
    const audienceSummary = named
      ? "Only the people you choose can open it, after signing in. It does not expire."
      : `Opens without signing in and expires after ${expiresInDays} ${expiresInDays === 1 ? "day" : "days"}.`;
    return (
      <form
        className="mt-3 space-y-2"
        onSubmit={async (event) => {
          event.preventDefault();
          const id = key;
          if (!target || busy || (isDocument && !links) || (named && recipients.length === 0)) return;
          if (isDocument) readGeneration.current += 1;
          setBusy(true);
          setError(null);
          try {
            // A named share never expires: the server refuses an `expiresInDays` beside `recipients`, even null.
            const { link } = await governanceRequest<{ link: ShareLink }>(linksUrl(target), "POST", {
              label: label.trim() === "" ? undefined : label,
              ...(named ? { recipients: recipients.map((person) => person.id) } : { expiresInDays }),
            });
            announceShareLinksChanged();
            if (current.current !== id) return;
            setLabels((previous) => ({ ...previous, [audience]: "" }));
            setConfirmingRestriction(false);
            if (named) setRecipients([]);
            setLinks((existing) => [link, ...(existing ?? [])]);
            setCreated(link.id);
          } catch (failure) {
            failed(id, failure);
          } finally {
            setBusy(false);
          }
        }}
      >
        {named ? <RecipientPicker label="People who can open it" value={recipients} onChange={setRecipients} disabled={busy} /> : null}
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <Input className="min-w-0 basis-full sm:flex-1 sm:basis-0" aria-label="Label (optional)" value={label} maxLength={200} disabled={busy} placeholder="Label (optional)" autoComplete="off" onChange={(event) => setLabels({ ...labels, [audience]: event.target.value })} />
          {named ? null : (
            <SelectMenu
              aria-label="Expires after"
              className="w-28 flex-1 sm:flex-none"
              value={expiresInDays}
              disabled={busy}
              onValueChange={setExpiresInDays}
              options={EXPIRY_OPTIONS.map((option) => ({ value: option.days, label: option.label }))}
            />
          )}
          <Button type="submit" className="shrink-0" disabled={busy || !target || (isDocument && !links) || (named && recipients.length === 0)}>{busy ? "Creating…" : "Create link"}</Button>
        </div>
        <Surface.Description className="text-body-sm text-kh-text-muted">
          {covers}{audienceSummary} Shows the latest version, with Markdown and frontmatter to download.
          {!named && reviewCapability.read ? ` Comments can be read; ${reviewCapability.write ? "adding one needs a sign-in." : "adding them is off."}` : null}
        </Surface.Description>
      </form>
    );
  };

  const address = (link: ShareLink) => (
    <Input
      size="sm"
      readOnly
      aria-label={`Link for ${link.label ?? "untitled link"}`}
      value={`${origin}${sharePath(link)}`}
      onFocus={(event) => event.currentTarget.select()}
    />
  );

  const linkRows = (items: ShareLink[]) => items.length > 0 && (
    <ul className="divide-y divide-kh-border">
      {items.map((link) => (
        <li key={link.id} className="space-y-2 py-2" data-share-link={link.path}>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-32 flex-1">
              <p className="truncate text-body text-kh-text">
                {link.label ?? (isDocument ? <><span>Created </span><Timestamp value={link.createdAt} /></> : "Untitled link")}
                {created === link.id && (!isDocument || link.label) ? <span className="ml-2 text-caption text-kh-text-muted">Created</span> : null}
              </p>
              <p className="text-caption text-kh-text-muted">
                {link.expiresAt ? <>Expires <Timestamp value={link.expiresAt} variant={isDocument ? "datetime" : "date"} /></> : "No expiry"}
                {link.audience === "NAMED" && link.recipientCount !== null ? <> · {peopleCount(link.recipientCount)}</> : null}
                {" · "}<span className="whitespace-nowrap">{views(link)}</span>
              </p>
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {!isDocument && link.audience === "NAMED" ? (
                <Button variant="ghost" size="sm" type="button" aria-expanded={managing === link.id} onClick={() => setManaging((open) => (open === link.id ? null : link.id))}>Manage people</Button>
              ) : null}
              <Button variant={created === link.id ? "primary" : "secondary"} size="sm" type="button" onClick={() => void copy(link)}>
                {copied === link.id ? "Copied" : "Copy link"}
              </Button>
              {confirmingRevoke === link.id ? (
                <span className="flex items-center gap-1">
                  <Button
                    disabled={busy}
                    variant="danger"
                    size="sm"
                    type="button"
                    onClick={async () => {
                      const revoking = target;
                      readGeneration.current += 1;
                      setBusy(true);
                      setError(null);
                      try {
                        await governanceRequest<null>(`/api/share-links/${link.id}/revoke`, "POST");
                        announceShareLinksChanged();
                        setConfirmingRevoke(null);
                        // A revoked link moves to the inactive list, where its people are not managed.
                        setManaging((open) => (open === link.id ? null : open));
                        if (revoking) await load(revoking);
                        toast({ message: `Link revoked. Other sharing settings are unchanged.` });
                      } catch (failure) {
                        failed(targetKey(revoking), failure);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Confirm revoke
                  </Button>
                  <Button variant="ghost" size="sm" type="button" onClick={() => setConfirmingRevoke(null)}>Keep</Button>
                </span>
              ) : (
                <Button variant="ghost" size="sm" type="button" onClick={() => setConfirmingRevoke(link.id)}>Revoke</Button>
              )}
            </div>
          </div>
          {manualCopy === link.id ? address(link) : null}
          {(isDocument ? link.audience === "NAMED" : managing === link.id) ? <NamedShareRecipients linkId={link.id} onCount={onRecipientCount} /> : null}
        </li>
      ))}
    </ul>
  );

  const title = isSource ? (sourceName ? `Share source ${sourceName}` : "Share source") : isFolder ? (folderName ? `Share folder ${folderName}` : "Share folder") : "Share link";
  const content = (
    <>
      <Surface.Title className={`truncate pr-8 font-semibold ${anchor ? "text-body" : "text-title"}`} title={title}>{title}</Surface.Title>
      <fieldset className="mt-3 flex gap-1 rounded-md border border-kh-border p-1" disabled={busy}>
        <legend className="sr-only">{isDocument ? "Create a link for" : "Who can open it"}</legend>
        {MODES.map((option) => (
          <label
            key={option.value}
            className="relative flex min-h-7 flex-1 cursor-pointer items-center justify-center rounded-sm border border-transparent px-2 text-body-sm hover:bg-kh-bg-hover has-[:checked]:border-kh-primary has-[:checked]:bg-kh-bg-selected has-[:checked]:font-medium has-[:checked]:text-kh-selected-text has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kh-focus has-[:disabled]:cursor-default has-[:disabled]:text-kh-text-muted has-[:disabled]:hover:bg-transparent"
          >
            <input type="radio" name="share-audience" value={option.value} className="sr-only" checked={mode === option.value} onChange={() => setMode(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>

      {creationForm(mode)}
      {error ? <div className="mt-3"><GovernanceError error={error} /></div> : null}

      {isDocument ? (
        <section aria-label="Current access" className="mt-4 space-y-2 border-t border-kh-border pt-3">
          <h3 className="text-body-sm font-medium text-kh-text-secondary">Current access</h3>
          {links === null ? (
            error ? <Button variant="secondary" onClick={() => { setError(null); void load(target); }}>Retry</Button> : <ShareLinksSkeleton />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {publicAccess ? <Globe size={16} aria-hidden /> : <LockKeyhole size={16} aria-hidden />}
                  <span role="status" className="text-body font-medium">
                    {publicAccess ? `Anyone with the link (${general.length})` : "No active public links"}
                  </span>
                </div>
                {canRevokeAll && <Button variant="secondary" size="sm" disabled={busy} aria-expanded={confirmingRestriction} onClick={() => setConfirmingRestriction(!confirmingRestriction)}>
                  {confirmingRestriction ? "Cancel" : "Revoke all public links"}
                </Button>}
              </div>
              {canRevokeAll && confirmingRestriction && <div className="space-y-2 text-body-sm">
                <p>Revoke all {general.length} public links for this document? Named recipients keep access. Folder and source links stay active.</p>
                <Button variant="danger" disabled={busy} onClick={() => void restrict()}>Confirm revoke all</Button>
              </div>}
              {linkRows(general)}
              {groups.length > 0 && (
                <>
                  <h4 className="flex items-center gap-2 text-body font-medium">
                    <Users size={16} aria-hidden /> Specific people
                    <span className="text-caption font-normal text-kh-text-muted">Sign-in required</span>
                  </h4>
                  {publicAccess && <p role="note" className="text-body-sm text-kh-text-muted">
                    Anyone with a public link can still read this document, even after you remove them below.
                  </p>}
                  {linkRows(groups)}
                </>
              )}
            </>
          )}
          {viaFolders.length > 0 ? (
            <ul aria-label="Also shared through folders" className="mt-3 space-y-1">
              {viaFolders.map((folder) => (
                <li key={folder.folderNodeId} className="text-body-sm text-kh-text-muted">
                  Also visible through the shared folder{" "}
                  <button type="button" aria-label={`${folder.name} — open share links for this folder`} disabled={busy} onClick={() => onRetarget?.({ folderNodeId: folder.folderNodeId, name: folder.name })} className="rounded-sm font-medium text-kh-text underline kh-focus-ring">{folder.name}</button>
                </li>
              ))}
            </ul>
          ) : null}

          {viaSources.length > 0 ? <ul aria-label="Also shared through sources" className="mt-3 space-y-1">
            {viaSources.map((source) => <li key={source.sourceId} className="text-body-sm text-kh-text-muted">Also visible through the shared source{" "}<button type="button" aria-label={`${source.name} — open share links for this source`} disabled={busy} onClick={() => onRetarget?.({ sourceId: source.sourceId, name: source.name })} className="rounded-sm font-medium text-kh-text underline kh-focus-ring">{source.name}</button>.</li>)}
          </ul> : null}

        </section>
      ) : (
        <section aria-label="Active links" className="mt-4 border-t border-kh-border pt-3">
          {links === null ? (
            <ShareLinksSkeleton />
          ) : active.length === 0 ? (
            <p className="text-body-sm text-kh-text-muted">No active links.</p>
          ) : (
            linkRows(active)
          )}
        </section>
      )}

      {inactive.length > 0 ? (
        <details className="mt-4">
          <summary className="cursor-pointer rounded-md text-body-sm text-kh-text-muted kh-focus-ring">Expired or revoked ({inactive.length})</summary>
          <ul className="mt-2 space-y-1">
            {inactive.map((link) => (
              <li key={link.id} className="text-caption text-kh-text-muted">
                {link.label ?? "Untitled link"} · {link.revokedAt ? "Revoked" : "Expired"} · {views(link)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );

  // Back to the button, unless the press that closed it put focus somewhere of its own.
  const focusAfter = () => {
    const now = document.activeElement;
    return now === null || now === document.body || popup.current?.contains(now) ? anchor : false;
  };

  if (anchor) return (
    <Popover.Root
      open={target !== null}
      modal="trap-focus"
      onOpenChange={(next, details) => {
        // A press on the button it hangs from is that button's to answer.
        if (busy || (details.reason === "outside-press" && anchor.contains(details.event.target as Node))) return;
        onOpenChange(next);
      }}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={place} side="bottom" align="end" sideOffset={6} collisionPadding={16} className="z-50">
          {/* The people list floats over what follows it, so the popup is tall enough to hold one. */}
          <Popover.Popup ref={popup} finalFocus={focusAfter} className={`max-h-[var(--available-height)] w-[28rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-kh-border bg-kh-bg p-4 shadow-popover outline-none transition-[opacity,transform] duration-120 ease-out data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 ${mode === "NAMED" ? "min-h-[min(22rem,var(--available-height))]" : ""}`}>
            {content}
            <Popover.Close aria-label="Close" disabled={busy} className={buttonClasses({ variant: "ghost", icon: true, size: "sm", className: "absolute right-3 top-3.5" })}>
              <X className="h-4 w-4" aria-hidden="true" />
            </Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );

  return (
    <Dialog.Root open={target !== null} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup className={dialogPopupClasses(`max-h-[85vh] w-[min(31rem,92vw)] overflow-y-auto ${mode === "NAMED" ? "min-h-[min(24rem,85vh)]" : ""}`)}>
          {content}
          <DialogCloseButton disabled={busy} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
