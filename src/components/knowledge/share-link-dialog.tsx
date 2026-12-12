"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@base-ui-components/react/dialog";
import { SHARE_REQUEST_EVENT, writeLinkToClipboard, type ShareTarget } from "@/components/actions/action-menu";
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

function parseTarget(detail: Partial<{ documentId: unknown; folderNodeId: unknown; sourceId: unknown; name: unknown }> | null | undefined): ShareTarget | null {
  if (typeof detail?.documentId === "string") return { documentId: detail.documentId };
  if (typeof detail?.folderNodeId === "string") return { folderNodeId: detail.folderNodeId, name: typeof detail.name === "string" ? detail.name : undefined };
  if (typeof detail?.sourceId === "string") return { sourceId: detail.sourceId, name: typeof detail.name === "string" ? detail.name : undefined };
  return null;
}

/**
 * Mounted once by the knowledge layout. Any surface — row menu, palette,
 * document header — opens it through requestShare(), the same way they ask
 * for the details panel.
 */
export function ShareLinkDialogHost() {
  const [target, setTarget] = useState<ShareTarget | null>(null);
  useEffect(() => {
    const open = (event: Event) => {
      const next = parseTarget((event as CustomEvent<Parameters<typeof parseTarget>[0]>).detail);
      if (next) setTarget(next);
    };
    window.addEventListener(SHARE_REQUEST_EVENT, open);
    return () => window.removeEventListener(SHARE_REQUEST_EVENT, open);
  }, []);
  return (
    <ShareLinkDialog
      target={target}
      onRetarget={setTarget}
      onOpenChange={(next) => {
        if (!next) setTarget(null);
      }}
    />
  );
}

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
  const [editingGeneral, setEditingGeneral] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  const isDocument = target !== null && "documentId" in target;
  const [expiresInDays, setExpiresInDays] = useState<number>(DEFAULT_EXPIRY_DAYS);
  const [mode, setMode] = useState<Mode>("LINK");
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [managing, setManaging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GovernanceFailure | null>(null);
  const [confirmingRevoke, setConfirmingRevoke] = useState<string | null>(null);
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
    setEditingGeneral(false);
    setAddingGroup(false);
    setExpiresInDays(DEFAULT_EXPIRY_DAYS);
    setMode("LINK");
    setRecipients([]);
    setManaging(null);
    setError(null);
    setConfirmingRevoke(null);
    setCopied(null);
    setCreated(null);
    if (targetRef.current) void load(targetRef.current);
  }, [key, load]);

  // Copying runs on the reader's own click, never after a network wait: a
  // clipboard write that has outlived its click is refused by some browsers.
  const copy = async (link: ShareLink) => {
    if (await writeLinkToClipboard(sharePath(link))) {
      setCopied(link.id);
    } else {
      setError({ code: "COPY_FAILED", message: "The browser blocked the clipboard. Select the link above and copy it instead." });
    }
  };

  const onRecipientCount = useCallback((linkId: string, count: number) => {
    setLinks((existing) => existing?.map((link) => (link.id === linkId ? { ...link, recipientCount: count } : link)) ?? existing);
  }, []);

  const documentScope = isSource
    ? "every document in this source, including documents added later"
    : isFolder
      ? "every document in this folder and its subfolders, including documents added later"
      : "this document";
  const active = links?.filter((link) => link.active) ?? [];
  const inactive = links?.filter((link) => !link.active) ?? [];

  const general = active.filter(link => link.audience === "LINK");
  const groups = active.filter(link => link.audience === "NAMED");
  const publicAccess = general.length > 0;

  useEffect(() => {
    setEditingGeneral(false);
  }, [publicAccess]);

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
    if (!target || !isDocument || busy) return;
    readGeneration.current += 1;
    setBusy(true);
    setError(null);
    try {
      await governanceRequest(linksUrl(target), "PATCH", { generalAccess: "RESTRICTED" });
      announceShareLinksChanged();
      if (current.current !== key) return;
      setEditingGeneral(false);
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
    const Description = isDocument ? "p" : Dialog.Description;
    const audienceSummary = named
      ? "Only the people you choose can open this link after signing in. It has no expiry."
      : `Anyone with this link can open it without signing in. It expires after ${expiresInDays} ${expiresInDays === 1 ? "day" : "days"}.`;
    return (
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const id = key;
          if (!target || busy || (named && recipients.length === 0)) return;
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
            if (named) setAddingGroup(false);
            else setEditingGeneral(false);
            if (named) setRecipients([]);
            setLinks((existing) => [link, ...(existing ?? [])]);
            setCreated(link.id);
          } catch (failure) {
            if (current.current === id) setError(governanceFailure(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Label className="min-w-0 flex-1">
          {isDocument && named ? "Group label" : "Label"} <span className="text-kh-text-muted">(optional)</span>
          <Input className="mt-1" value={label} maxLength={200} disabled={busy} placeholder="For the backend team" onChange={(event) => setLabels({ ...labels, [audience]: event.target.value })} />
        </Label>
        {named ? (
          <div className="basis-full">
            <Label htmlFor="share-recipients" className="mb-1">People who can open it</Label>
            <RecipientPicker id="share-recipients" label="People who can open it" value={recipients} onChange={setRecipients} disabled={busy} />
          </div>
        ) : (
          <Label>
            Expires after
            <SelectMenu
              aria-label="Expires after"
              className="mt-1 flex w-full"
              value={expiresInDays}
              disabled={busy}
              onValueChange={setExpiresInDays}
              options={EXPIRY_OPTIONS.map((option) => ({ value: option.days, label: option.label }))}
            />
          </Label>
        )}
        <div className="flex w-full flex-col items-end gap-3 sm:flex-row sm:items-start sm:justify-between">
          <Description className="min-w-0 text-body-sm text-kh-text-muted">
            {audienceSummary}{!isDocument && <> Viewers can read and download the latest Markdown, including frontmatter, for {documentScope}.</>}
            {!named && reviewCapability.read && <> Anyone with a valid link can read existing comments.{reviewCapability.write ? " Sign in to add comments and replies." : " Adding comments is currently disabled."}</>}
          </Description>
          <Button variant={isDocument ? "secondary" : "primary"} type="submit" disabled={busy || !target || (named && recipients.length === 0)}>{busy ? "Creating…" : isDocument && named ? "Add people" : "Create link"}</Button>
        </div>
      </form>
    );
  };

  const linkRows = (items: ShareLink[]) => items.length > 0 && (
    <ul className="divide-y divide-kh-border rounded-md border border-kh-border">
      {items.map((link) => (
        <li key={link.id} className="space-y-2 px-3 py-2" data-share-link={link.path}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-body text-kh-text">
                {link.label ?? "Untitled link"}
                {created === link.id ? <span className="ml-2 text-caption text-kh-text-muted">Created</span> : null}
              </p>
              <p className="text-caption text-kh-text-muted">
                {link.expiresAt ? <>Expires <Timestamp value={link.expiresAt} variant="date" /></> : "No expiry"}
                {link.audience === "NAMED" && link.recipientCount !== null ? <> · {peopleCount(link.recipientCount)}</> : null} · {link.totalViews} {link.totalViews === 1 ? "view" : "views"}
              </p>
            </div>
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
                      setError(governanceFailure(failure));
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
          {/* Spec §4 shows the full link, which also leaves a way to
              copy it by hand when the clipboard is refused. */}
          <Input
            size="sm"
            readOnly
            aria-label={`Link for ${link.label ?? "untitled link"}`}
            value={`${origin}${sharePath(link)}`}
            onFocus={(event) => event.currentTarget.select()}
          />
          {(isDocument ? link.audience === "NAMED" : managing === link.id) ? <NamedShareRecipients linkId={link.id} onCount={onRecipientCount} /> : null}
        </li>
      ))}
    </ul>
  );

  return (
    <Dialog.Root open={target !== null} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <Dialog.Portal>
        <Dialog.Backdrop className={dialogBackdropClasses()} />
        <Dialog.Popup className={dialogPopupClasses("max-h-[85vh] w-[min(36rem,92vw)] overflow-y-auto")}>
          <Dialog.Title className="text-title font-semibold">{isSource ? (sourceName ? `Share source ${sourceName}` : "Share source") : isFolder ? (folderName ? `Share folder ${folderName}` : "Share folder") : "Share link"}</Dialog.Title>
          <div className="mt-3"><GovernanceError error={error} /></div>

          {viaFolders.length > 0 ? (
            // A reminder, not a gate: nothing here asks for confirmation or stops the link below.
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

          {isDocument ? (
            <>
              <Dialog.Description className="mt-2 text-body-sm text-kh-text-muted">
                Viewers can read and download the latest Markdown, including frontmatter.
              </Dialog.Description>
              {links === null ? (error ? <Button variant="secondary" onClick={() => { setError(null); void load(target); }}>Retry</Button> : <ShareLinksSkeleton />) : (
                <>
                  <section aria-label="People with access" className="mt-4 space-y-3">
                    <h3 className="font-medium">People with access</h3>
                    {publicAccess && <p role="note" className="rounded-md bg-kh-bg-hover px-3 py-2 text-body-sm">
                      Anyone with a general link can still read this document, even after you remove them from a group.
                    </p>}
                    {groups.length > 0 && <p className="text-body-sm text-kh-text-muted">Sign-in required · No expiry. Removing someone affects only that group.</p>}
                    {linkRows(groups)}
                    {groups.length > 0 && <Button variant="ghost" size="sm" disabled={busy} aria-expanded={addingGroup} onClick={() => setAddingGroup(!addingGroup)}>
                      {addingGroup ? "Cancel new group" : "Create separate group"}
                    </Button>}
                    {(groups.length === 0 || addingGroup) && creationForm("NAMED")}
                  </section>
                  <section aria-label="General access" className="mt-5 space-y-3 border-t border-kh-border pt-4">
                    <h3 className="font-medium">General access</h3>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span role="status" className="text-body">{publicAccess ? "Anyone with the link" : "Restricted"}</span>
                      <Button variant="secondary" size="sm" disabled={busy} aria-expanded={editingGeneral} onClick={() => setEditingGeneral(!editingGeneral)}>
                        {editingGeneral ? "Cancel" : publicAccess ? "Switch to Restricted" : "Allow anyone with the link"}
                      </Button>
                    </div>
                    {editingGeneral && publicAccess && <div className="space-y-2 text-body-sm">
                      <p>Revoke all general links for this document? People in named groups keep access. Folder and source links stay active.</p>
                      <Button variant="danger" disabled={busy} onClick={() => void restrict()}>Confirm restriction</Button>
                    </div>}
                    {!publicAccess && !editingGeneral && <p className="text-body-sm text-kh-text-muted">No general links to this document. Folder and source access still applies.</p>}
                    {linkRows(general)}
                    {publicAccess ? <details><summary className="cursor-pointer text-body-sm kh-focus-ring">Create another general link</summary>{creationForm("LINK")}</details>
                      : editingGeneral && creationForm("LINK")}
                  </section>
                </>
              )}
            </>
          ) : (
            <>
                <fieldset className="mt-4 flex gap-1 rounded-md border border-kh-border p-1" disabled={busy}>
                  <legend className="sr-only">Who can open it</legend>
                  {MODES.map((option) => (
                    <label
                      key={option.value}
                      className="relative flex flex-1 cursor-pointer flex-col rounded-sm border border-transparent px-3 py-2 text-body hover:bg-kh-bg-hover has-[:checked]:border-kh-primary has-[:checked]:bg-kh-bg-selected has-[:checked]:font-medium has-[:checked]:text-kh-selected-text has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-kh-focus has-[:disabled]:cursor-default has-[:disabled]:text-kh-text-muted has-[:disabled]:hover:bg-transparent"
                    >
                      <input type="radio" name="share-audience" value={option.value} className="sr-only" checked={mode === option.value} onChange={() => setMode(option.value)} />
                      <span>{option.label}</span>
                      <span className="text-caption font-normal text-kh-text-muted">{option.hint}</span>
                    </label>
                  ))}
                </fieldset>

                {creationForm(mode)}
                <section aria-label="Active links" className="mt-5">
                  {links === null ? (
                    <ShareLinksSkeleton />
                  ) : active.length === 0 ? (
                    <p className="text-body-sm text-kh-text-muted">No active links.</p>
                  ) : (
                    linkRows(active)
                  )}
                </section>
            </>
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
