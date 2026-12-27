"use client";

import { workspacePath } from "@/lib/hub-paths";
import { shareAddress } from "@/lib/share-paths";
import { ReaderLink } from "./reader-link";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, Database, Folder, Search } from "lucide-react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Timestamp } from "@/components/ui/timestamp";
import { EmptyState } from "@/components/ui/empty-state";
import { Illustration } from "@/components/knowledge/illustration";
import { SharesHeader } from "./shares-navigation";
import { applyAndSearch, LiveSearch } from "@/components/search/live-search-submit";
import { navigateListRows } from "@/lib/list-row-navigation";
import type { NamedShareView, SavedShareList } from "@/modules/knowledge/domain/saved-share";
export function SavedSharesView({ workspaceId,model,filterError,discussionsUnread=0,sharedWithYou=[] }: { workspaceId:string;model:SavedShareList;filterError?:string;discussionsUnread?:number;sharedWithYou?:NamedShareView[] }) {
  const router=useRouter(),pending=useRef(false);
  const [status,setStatus]=useState<string>(model.query.status);
  const filterForm=useRef<HTMLFormElement>(null);
  useEffect(()=>setStatus(model.query.status),[model.query.status]);
  const [busy,setBusy]=useState<string|null>(null),[error,setError]=useState(""),[removed,setRemoved]=useState(new Set<string>());
  // Optimistic removals belong to this server snapshot; a refresh may contain a re-saved link.
  useEffect(()=>setRemoved(new Set()),[model.items]);
  const items=model.items.filter(item=>!removed.has(item.id));
  const filtered=!!model.query.q||model.query.status!=="all"||model.query.page>1;
  const base=workspacePath(workspaceId, "/shares"),clear=`${base}?tab=saved`;
  const href=(page:number)=>`${base}?${new URLSearchParams({tab:"saved",q:model.query.q,status:model.query.status,page:String(page)})}`;
  async function remove(id:string){
    if(pending.current)return;
    pending.current=true;setBusy(id);setError("");
    try{const response=await fetch(`/api/saved-shares/${id}`,{method:"DELETE"});if(!response.ok)throw new Error();setRemoved(current=>new Set([...current,id]));router.refresh();}
    catch{setError("Could not remove this saved share. Try again.");}
    finally{pending.current=false;setBusy(null);}
  }
  return <div className="kh-page pb-6">
    <SharesHeader workspaceId={workspaceId} active="saved" discussionsUnread={discussionsUnread} description="What others shared with you by name, and the links you saved. Saving a link does not extend its access."/>
    <form ref={filterForm} action={base} method="get" aria-label="Filter shares" className="mt-4 flex flex-wrap items-center gap-2">
      <Input type="hidden" name="tab" value="saved"/>
      <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-auto"><label className="sr-only" htmlFor="saved-shares-query">Find shares</label><Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-kh-text-muted"/><Input id="saved-shares-query" name="q" defaultValue={model.query.q} placeholder="Find title or sharing person…" maxLength={200} className="kh-search-field"/></div>
      <label className="sr-only" htmlFor="saved-shares-status">Share status</label><SelectMenu id="saved-shares-status" name="status" value={status} onValueChange={(value)=>applyAndSearch(filterForm.current,()=>setStatus(value))} options={[{value:"all",label:"All statuses"},{value:"available",label:"Available"},{value:"unavailable",label:"Unavailable"}]}/>
      <LiveSearch/>
      {filtered&&<Link className="kh-focus-ring rounded-md text-body-sm text-kh-link" href={clear}>Clear filters</Link>}
    </form>
    {(error||filterError)&&<p role="alert" className="mt-3 text-body-sm text-kh-danger">{filterError||error}</p>}
    {/* Not paged, and listed only while they open: a later page or the Unavailable filter has none. */}
    {sharedWithYou.length>0&&<section aria-label="Shared by name" className="mt-6">
      <h2 className="text-body font-medium text-kh-text">Shared by name</h2>
      <p className="text-caption text-kh-text-muted">Documents, folders and sources whose owner named you. Nothing to save: they stay here while the link is open.</p>
      <ul onKeyDown={navigateListRows} className="mt-2 space-y-2">{sharedWithYou.map(item=><li key={item.linkId} className="rounded-md border border-kh-border bg-kh-bg p-3 hover:bg-kh-bg-hover focus-within:bg-kh-bg-hover">
        <ReaderLink prefetch={false} data-list-row className="kh-focus-ring block truncate rounded-md text-body font-medium text-kh-text hover:text-kh-link" href={item.href}>{item.title}</ReaderLink>
        <p className="truncate text-caption text-kh-text-muted">{item.sharedByName&&<>Shared by {item.sharedByName} · </>}<Timestamp value={item.addedAt}/></p>
      </li>)}</ul>
    </section>}
    {sharedWithYou.length>0&&<h2 className="mt-6 text-body font-medium text-kh-text">Saved</h2>}
    {!filterError&&items.length===0&&<EmptyState icon={Bookmark} illustration={!filtered?<Illustration kind="shares"/>:undefined} title={filtered?"No saved shares match these filters.":"No saved shares yet."} description={filtered?"Clear the filters to see your other saved shares.":"Open an article shared with you and choose Save while signed in. Find it here on any device; the sender can still revoke access."} action={filtered?<Link className={buttonClasses({variant:"secondary"})} href={clear}>Clear filters</Link>:undefined}/>}
    {items.length>0&&<div aria-hidden="true" className="mt-4 hidden grid-cols-[minmax(0,1fr)_7rem_7rem_5rem] gap-3 border-b border-kh-border px-3 py-2 text-caption text-kh-text-muted md:grid"><span>Title / shared by</span><span>Saved</span><span>Expires</span><span/></div>}
    <ul aria-label="Saved shares" onKeyDown={navigateListRows} className="mt-4 space-y-2 md:mt-0 md:space-y-0">{items.map(item=><li key={item.id} className="group rounded-md border border-kh-border bg-kh-bg p-3 hover:bg-kh-bg-hover focus-within:bg-kh-bg-hover md:rounded-none md:border-x-0 md:border-t-0 md:py-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 md:grid-cols-[minmax(0,1fr)_7rem_7rem_5rem]">
        <div className="min-w-0">{(()=>{const name=<>{item.kind==="SOURCE"&&<><Database size={15} aria-hidden="true" className="shrink-0 text-kh-text-muted"/><span className="sr-only">Source </span></>}{item.kind==="FOLDER"&&<><Folder size={15} aria-hidden="true" className="shrink-0 text-kh-text-muted"/><span className="sr-only">Folder </span></>}<span className="min-w-0 truncate">{item.title}</span></>;return item.path?<ReaderLink prefetch={false} data-list-row className="kh-focus-ring flex min-w-0 items-center gap-1.5 rounded-md text-body font-medium text-kh-text hover:text-kh-link" href={shareAddress(item.path)}>{name}</ReaderLink>:<span className="flex min-w-0 items-center gap-1.5 text-body font-medium text-kh-text">{name}</span>;})()}
          <p className="truncate text-caption text-kh-text-muted">Shared by {item.sharedByName}</p>
          <p className="text-caption text-kh-text-muted">{item.status==="available"?<>Available{item.updatedAt&&<> · Updated <Timestamp value={item.updatedAt}/></>}</>:item.status==="expired"?"Expired":"Link unavailable"}</p>
        </div>
        <span className="col-start-1 row-start-2 text-caption text-kh-text-muted md:col-auto md:row-auto"><span className="md:sr-only">Saved </span><Timestamp value={item.savedAt}/></span>
        <span className="col-span-2 text-caption text-kh-text-muted md:col-span-1"><span className="md:sr-only">Expires </span>{item.expiresAt?<Timestamp value={item.expiresAt} variant="date"/>:"No expiry"}</span>
        <Button variant="ghost" size="sm" className="col-start-2 row-start-1 justify-self-end md:col-auto md:row-auto" aria-label={`Remove saved share: ${item.title}`} disabled={busy!==null} onClick={()=>void remove(item.id)}>Remove</Button>
      </div>
    </li>)}</ul>
    {(model.query.page>1||model.hasNext)&&<nav aria-label="Saved share pages" className="mt-4 flex gap-4 text-body-sm"><span className="text-kh-text-muted">Page {model.query.page}</span>{model.query.page>1&&<Link className="kh-focus-ring rounded-md text-kh-link" href={href(model.query.page-1)}>Previous</Link>}{model.hasNext&&<Link className="kh-focus-ring rounded-md text-kh-link" href={href(model.query.page+1)}>Next</Link>}</nav>}
  </div>;
}
