"use client";

import { shareAddress } from "@/lib/share-paths";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Globe, LockKeyhole, Users } from "lucide-react";
import { Dialog } from "@base-ui-components/react/dialog";
import { writeLinkToClipboard, type ShareTarget } from "@/components/actions/action-menu";
import { Button } from "@/components/ui/button";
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
import { Label } from "@/components/ui/label";
import { saveOpenEditor, UnsavedDocumentError } from "./document-flush";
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
const MODES: readonly { value: Mode; label: string; hint: string }[] = [
  { value: "LINK", label: "Anyone with the link", hint: "Expires · no sign-in" },
  { value: "NAMED", label: "Specific people", hint: "Permanent · sign-in required" },
];

/** What a holder is given: a named share opens through the sign-in-aware route. */
const sharePath = (link: ShareLink) => shareAddress(link.path, link.audience);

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

export function ShareLinkDialog({
  target,
  onOpenChange,
  onRetarget,
}: {
  target: ShareTarget | null;
  onOpenChange: (open: boolean) => void;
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
  // Whether the last touch on the choice was a press, and whether the field for people is to take the caret once it is there.
  const pressed = useRef(false);
  const focusPeople = useRef(false);
  useEffect(() => {
    if (focusPeople.current) document.getElementById("share-recipients")?.focus();
    focusPeople.current = false;
  }, [mode]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [managing, setManaging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GovernanceFailure | null>(null);
  const [confirmingRevoke, setConfirmingRevoke] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const createdCopy = useRef<HTMLButtonElement>(null);
  const summaryId = useId();
  // The new link can be far below the form on a phone. Bring its next action into view.
  useEffect(() => {
    if (created) createdCopy.current?.focus();
  }, [created]);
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
  const targetName = target?.name?.trim() || (isDocument ? "Untitled" : undefined);
  const popup = useRef<HTMLDivElement>(null);

  // A phone keyboard can shrink the visual viewport without changing dvh. Keep the whole
  // scroller above it, including when the browser pans to bring a focused field into view.
  useEffect(() => {
    if (!key) return;
    if (popup.current) popup.current.scrollTop = 0;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = (event?: Event) => {
      const panel = popup.current;
      if (!panel) return;
      const reduced = viewport.scale === 1 && viewport.height < window.innerHeight;
      panel.style.top = reduced ? `${viewport.offsetTop + viewport.height / 2}px` : "";
      panel.style.maxHeight = reduced ? `${viewport.height * 0.9}px` : "";
      // Follow the viewport when it pans without undoing a scroll away from the field.
      if (!reduced || event?.type === "scroll") return;
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && panel.contains(field)) field.scrollIntoView({ block: "center" });
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [key]);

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
      setLinks(null);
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
    // A save can outlive the dialog, even if it reopens on the same page.
    return () => { readGeneration.current += 1; };
  }, [key, load]);

  // Copying runs on the reader's own click, never after a network wait: a
  // clipboard write that has outlived its click is refused by some browsers.
  const copy = async (link: ShareLink) => {
    if (await writeLinkToClipboard(sharePath(link))) {
      setError(previous => previous?.code === "COPY_FAILED" ? null : previous);
      setCopied(link.id);
    } else {
      setCopied(null);
      setManualCopy(link.id);
      setError({ code: "COPY_FAILED", message: "The browser blocked the clipboard. Select the URL and copy it manually." });
    }
  };

  const onRecipientCount = useCallback((linkId: string, count: number) => {
    setLinks((existing) => existing?.map((link) => (link.id === linkId ? { ...link, recipientCount: count } : link)) ?? existing);
  }, []);

  const documentScope = isSource
    ? "every document in this source, including documents added later"
    : isFolder
      ? "every document in this folder and its subfolders, including documents added later"
      : "only this document";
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
    if (!key || !links || busy) return;
    const earliest = Math.min(...links.flatMap(link => link.active && link.expiresAt ? [Date.parse(link.expiresAt)] : []));
    if (!Number.isFinite(earliest)) return;
    const timer = window.setTimeout(() => {
      if (targetRef.current) void load(targetRef.current);
    }, Math.min(2147483647, Math.max(1000, earliest - Date.now() + 100)));
    return () => window.clearTimeout(timer);
  }, [links, key, load, busy]);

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
      if (current.current === key) setError(governanceFailure(failure));
    } finally {
      setBusy(false);
    }
  };

  const creationForm = (audience: Mode) => {
    const named = audience === "NAMED";
    const label = labels[audience];
    // Wait for the target's comment permissions before offering to grant access.
    const disabled = busy || !target || !links || (named && recipients.length === 0);
    const audienceSummary = named
      ? "Only you and the people you choose can open this link after signing in. They’ll receive it in their Inbox. It has no expiry."
      : `Anyone with this link can read without signing in, even if it’s forwarded. It expires after ${expiresInDays} ${expiresInDays === 1 ? "day" : "days"}.`;
    return (
      <form
        className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!target || disabled) return;
          const generation = ++readGeneration.current;
          const stillHere = () => current.current === key && generation === readGeneration.current;
          setBusy(true);
          setError(null);
          try {
            // A link opens the saved revision. Never grant access to an older copy if the edit failed.
            if (isDocument) await saveOpenEditor(target.documentId);
            if (!stillHere()) return;
            // A named share never expires: the server refuses an `expiresInDays` beside `recipients`, even null.
            const { link } = await governanceRequest<{ link: ShareLink }>(linksUrl(target), "POST", {
              label: label.trim() === "" ? undefined : label,
              ...(named ? { recipients: recipients.map((person) => person.id) } : { expiresInDays }),
            });
            announceShareLinksChanged();
            if (!stillHere()) return;
            setLabels((previous) => ({ ...previous, [audience]: "" }));
            setConfirmingRestriction(false);
            if (named) setRecipients([]);
            setLinks((existing) => [link, ...(existing ?? [])]);
            setCreated(link.id);
          } catch (failure) {
            if (stillHere()) setError(failure instanceof UnsavedDocumentError
              ? { code: "UNSAVED", message: "Your changes were not saved. No link was created. Save the document and try again." }
              : governanceFailure(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        {named && (
          <div className="col-span-full min-w-0">
            <Label htmlFor="share-recipients" className="mb-1">People who can open it</Label>
            <RecipientPicker id="share-recipients" label="People who can open it" value={recipients} onChange={setRecipients} disabled={busy} />
          </div>
        )}
        {!named && (
          <div className="min-w-0">
            <Label htmlFor="share-expiry">Expires after</Label>
            <SelectMenu
              id="share-expiry"
              aria-label="Expires after"
              className="mt-1 w-full"
              value={expiresInDays}
              disabled={busy}
              onValueChange={setExpiresInDays}
              options={EXPIRY_OPTIONS.map((option) => ({ value: option.days, label: option.label }))}
            />
          </div>
        )}
        <Label className={named ? "col-span-full min-w-0" : "min-w-0"}>
          Label <span className="text-kh-text-muted">(optional)</span>
          <Input className="mt-1" value={label} maxLength={200} disabled={busy} placeholder="For the backend team" onChange={(event) => setLabels({ ...labels, [audience]: event.target.value })} />
        </Label>
        <Dialog.Description id={summaryId} className="col-span-full space-y-1 text-body-sm text-kh-text-secondary">
          <span className="block font-medium text-kh-text">{audienceSummary}</span>
          <span className="block">
            This link shares {documentScope}. Readers see the latest saved {isDocument ? "version" : "versions"}{reviewCapability.read && ", visible comments"} and future updates.
            They can download the latest Markdown, including frontmatter, but can’t edit {isDocument ? "the document" : "documents"}.
          </span>
          {reviewCapability.read && <span className="block">{reviewCapability.write ? "Signed-in readers can comment and reply." : "Adding comments and replies is currently disabled."}</span>}
        </Dialog.Description>
        <Button className="col-span-full w-full sm:w-auto sm:justify-self-end" type="submit" aria-describedby={summaryId} disabled={disabled}>
          {busy ? "Creating…" : "Create share link"}
        </Button>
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
    <ul className="divide-y divide-kh-border rounded-md border border-kh-border">
      {items.map((link) => (
        <li key={link.id} className="space-y-2 px-3 py-2" data-share-link={shareAddress(link.path)}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="min-w-0 basis-full sm:flex-1">
              <p className="truncate text-body text-kh-text">
                {link.label ?? (isDocument ? <><span>Created </span><Timestamp value={link.createdAt} /></> : "Untitled link")}
                {created === link.id && (!isDocument || link.label) ? <span className="ml-2 text-caption text-kh-text-muted">Created</span> : null}
              </p>
              <p className="text-caption text-kh-text-muted">
                {link.expiresAt ? <>Expires <Timestamp value={link.expiresAt} variant={isDocument ? "datetime" : "date"} /></> : "No expiry"}
                {link.audience === "NAMED" && link.recipientCount !== null ? <> · {peopleCount(link.recipientCount)}</> : null}{!isDocument && <> · {link.totalViews} {link.totalViews === 1 ? "view" : "views"}</>}
              </p>
            </div>
            {!isDocument && link.audience === "NAMED" ? (
              <Button variant="ghost" size="sm" type="button" aria-expanded={managing === link.id} onClick={() => setManaging((open) => (open === link.id ? null : link.id))}>Manage people</Button>
            ) : null}
            <Button ref={created === link.id ? createdCopy : undefined} variant={created === link.id ? "primary" : "secondary"} size="sm" type="button" onClick={() => void copy(link)}>
              {copied === link.id ? "Copied" : "Copy share link"}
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
                    // Unmount this link's recipient panel now, cancelling grants still waiting for a save.
                    setRevokingId(link.id);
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
                      setError(governanceFailure(failure));
                    } finally {
                      setRevokingId(null);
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
          {isDocument ? (
            <details
              open={manualCopy === link.id}
              onToggle={event => {
                if (!event.currentTarget.open && manualCopy === link.id) setManualCopy(null);
              }}
              className="text-caption text-kh-text-muted"
            >
              <summary className="cursor-pointer kh-focus-ring">Link details · {link.totalViews} {link.totalViews === 1 ? "view" : "views"}</summary>
              {address(link)}
            </details>
          ) : address(link)}
          {(isDocument ? link.audience === "NAMED" && revokingId !== link.id : managing === link.id) ? (
            <NamedShareRecipients linkId={link.id} documentId={isDocument ? target.documentId : undefined} onCount={onRecipientCount} />
          ) : null}
        </li>
      ))}
    </ul>
  );

  const pendingLinks = error && target
    ? <Button variant="secondary" onClick={() => { setError(null); void load(target); }}>Retry</Button>
    : <ShareLinksSkeleton />;

  return (
    <Dialog.Root open={target !== null} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup ref={popup} className={dialogPopupClasses("max-h-[90dvh] w-[min(36rem,92vw)] overflow-y-auto overscroll-contain [overflow-wrap:anywhere] sm:max-h-[85dvh]")}>
          <Dialog.Title className="max-w-[calc(100%-2.5rem)] text-body-sm font-medium text-kh-text-muted">
            {isSource ? "Share source" : isFolder ? "Share folder" : "Share link for"}{" "}
            <span className="block text-title font-semibold text-kh-text">{targetName}</span>
          </Dialog.Title>
          <fieldset className="mt-4 grid min-w-0 grid-cols-1 gap-1 rounded-md border border-kh-border p-1 sm:grid-cols-2" disabled={busy} onPointerDown={() => { pressed.current = true; }} onKeyDown={() => { pressed.current = false; }}>
            <legend className="sr-only">{isDocument ? "Create a link for" : "Who can open it"}</legend>
            {/* Choosing people is the start of naming them. Only for a press: from the arrow keys the choice is still being made. */}
            {MODES.map((option) => (
              <label
                key={option.value}
                className="relative flex min-w-0 cursor-pointer flex-col rounded-sm border border-transparent px-3 py-2 text-body hover:bg-kh-bg-hover has-[:checked]:border-kh-primary has-[:checked]:bg-kh-bg-selected has-[:checked]:font-medium has-[:checked]:text-kh-selected-text has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kh-focus has-[:disabled]:cursor-default has-[:disabled]:text-kh-text-muted has-[:disabled]:hover:bg-transparent"
              >
                <input type="radio" name="share-audience" value={option.value} className="sr-only" checked={mode === option.value} onChange={() => { focusPeople.current = pressed.current && option.value === "NAMED"; setMode(option.value); }} />
                <span>{option.label}</span>
                <span className="text-caption font-normal text-kh-text-muted">{option.hint}</span>
              </label>
            ))}
          </fieldset>

          {creationForm(mode)}
          <div className="mt-3"><GovernanceError error={error} /></div>

          {isDocument ? (
            <section aria-label="Current access" className="mt-5 space-y-3 border-t border-kh-border pt-4">
              <h3 className="font-semibold">Current access</h3>
              {links === null ? (
                pendingLinks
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
            <section aria-label="Active links" className="mt-5">
              {links === null ? (
                pendingLinks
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
                    {link.label ?? "Untitled link"} · {link.revokedAt ? "Revoked" : "Expired"} · {link.totalViews} {link.totalViews === 1 ? "view" : "views"}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <div className="mt-6 flex justify-end">
            <Button variant="secondary" type="button" disabled={busy} onClick={() => onOpenChange(false)}>Done</Button>
          </div>
          <DialogCloseButton disabled={busy} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
