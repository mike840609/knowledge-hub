import { documentPath, workspaceBase, workspacePath } from "@/lib/hub-paths";
import Link from "next/link";
import { DocumentListLink } from "@/components/actions/document-actions";
import {notFound,redirect} from "next/navigation";
import {FileText} from "lucide-react";
import {Timestamp} from "@/components/ui/timestamp";
import {personalProfileRequest} from "@/server/personal-profile";
import {profilePeriod} from "@/modules/personal/application/personal-profile-service";
import {PageHeader} from "@/components/shell/page-header";
import {buttonClasses} from "@/components/ui/button";
const titles:Record<string,string>={all:"Knowledge documents",synced:"Synced documents",notes:"Knowledge notes",agent:"Agent documents","agent-unviewed":"Unopened Agent documents",unread:"Unread updates",archived:"Archived documents",added:"Recently added",updated:"Recently updated","recent-archived":"Recently archived"};
export const dynamic="force-dynamic";
export async function generateMetadata({searchParams}:{searchParams:Promise<{filter?:string|string[]}>}){
 const {filter="all"}=await searchParams;
 // An unknown filter is a page not found, and that page still has a name.
 return {title:typeof filter==="string"&&Object.hasOwn(titles,filter)?titles[filter]:"Insights"};
}
export default async function ProfileArticlesPage({params,searchParams}:{params:Promise<{workspaceId:string}>;searchParams:Promise<{filter?:string;days?:string;after?:string}>}){
 const {workspaceId}=await params,q=await searchParams,filter=q.filter??"all";
 // Favorites is a list on Home; Insights linked to its own until 2026-12-24.
 if(filter==="favorites")redirect(workspacePath(workspaceId,"/home"));
 const result=await personalProfileRequest((s,c)=>s.personalProfile.documents(c,workspaceId,{filter,days:q.days,after:q.after}));
 if(!result)notFound();const days=profilePeriod(q.days),base=workspaceBase(workspaceId);
 const period=["added","updated","recent-archived"].includes(filter);
 const next=new URLSearchParams({filter,days:String(days)});if(result.nextCursor)next.set("after",result.nextCursor);
 return <div className="kh-page pb-6"><PageHeader location="Insights" locationHref={`${base}/profile?days=${days}`} title={titles[filter]} description={`${result.total} ${result.total===1?"document":"documents"}${period?` with a recorded change in the past ${days} days`:""}`}/>
 {period?<p className="mt-4 text-caption text-kh-text-muted">Each document is counted once in this category. Links open its current saved version.</p>:null}
 <ul className="-mx-3 mt-6 space-y-0.5">{result.items.map(d=><DocumentListLink
  key={d.documentId} documentId={d.documentId} sourceId={d.sourceId} title={d.title} archived={d.archived}
  className="kh-focus-ring flex min-h-8 items-center gap-3 rounded-md px-3"
  href={`${documentPath(workspaceId, d.sourceId, d.documentId)}${d.archived?"?includeArchived=true":""}`}>
  <FileText size={14} aria-hidden="true" className="shrink-0 text-kh-text-muted"/>
  <span className="min-w-0 flex-1 py-1 sm:flex sm:items-baseline sm:gap-2"><span className="block min-w-0 truncate text-body font-medium text-kh-text">{d.title}</span><span className="block min-w-0 truncate text-caption text-kh-text-muted">{d.sourceName}{d.sourcePath?` · ${d.sourcePath}`:""}</span></span>
  <span className="shrink-0 text-caption tabular-nums text-kh-text-muted">{d.archived?"Archived · ":""}<Timestamp value={d.updatedAt} variant="short" label="Updated"/></span>
 </DocumentListLink>)}</ul>
 {!result.items.length?<p className="mt-6 text-body text-kh-text-muted">No documents match this view.</p>:null}
 {result.nextCursor?<Link className={`${buttonClasses({variant:"secondary"})} mt-6`} href={`?${next}`}>Next page</Link>:null}
 </div>;
}
