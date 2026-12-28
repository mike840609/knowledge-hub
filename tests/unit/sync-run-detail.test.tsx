import {expect,it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {SyncRunDetailView} from "@/components/sources/sync-run-detail";
import type {SyncRunDetail} from "@/modules/sources/application/get-sync-run-detail";
it("shows the persisted document summary before the reading actions",()=>{
 const detail={source:{id:"s",workspaceId:"w",name:"Folder"},run:{id:"r",status:"APPLIED",resultVersion:2,basedOnVersion:1,summary:{documents:{added:1,updated:2,archived:3},warnings:0},startedAt:new Date("2026-10-03"),completedAt:new Date("2026-10-03")},workspaceType:"PERSONAL",hasRecordedChanges:false,changes:[],nextOrdinal:null} as unknown as SyncRunDetail;
 const html=renderToStaticMarkup(<SyncRunDetailView detail={detail}/>);
 expect(html).toContain("Added 1 · Updated 2 · Archived 3 · Warnings 0");expect(html.indexOf("Added 1")).toBeLessThan(html.indexOf("Browse this folder"));
 // The status is a label, not the stored enum.
 expect(html).toContain(">Synced<");expect(html).not.toContain("APPLIED");
 expect(html).toContain("Document details were not recorded");expect(html).not.toMatch(/[Aa]rticle/);
});
it("names each recorded change in words, never as its stored label codes",()=>{
 const change={id:"c1",labels:["MOVED","ADDED"],title:"Leave policy",href:"/w/w/knowledge/s/d",previousPath:"old/leave.md",sourcePath:"hr/leave.md",diagnostics:[],diff:null,revisionUnavailable:false};
 const detail={source:{id:"s",workspaceId:"w",name:"Folder"},run:{id:"r",status:"APPLIED",resultVersion:2,basedOnVersion:1,summary:{documents:{added:1},warnings:0},startedAt:new Date("2026-10-03"),completedAt:new Date("2026-10-03")},workspaceType:"PERSONAL",hasRecordedChanges:true,changes:[change],nextOrdinal:null,unchangedWithWarnings:0,unchanged:false} as unknown as SyncRunDetail;
 const html=renderToStaticMarkup(<SyncRunDetailView detail={detail}/>);
 expect(html).toContain("Added + Moved");
 for (const code of ["ADDED","MOVED"]) expect(html).not.toContain(code);
});

const applied={source:{id:"s",workspaceId:"w",name:"Folder"},run:{id:"r",status:"APPLIED",resultVersion:2,basedOnVersion:1,summary:{documents:{added:0},warnings:45},startedAt:new Date("2026-10-03"),completedAt:new Date("2026-10-03")},workspaceType:"PERSONAL",hasRecordedChanges:true,changes:[],nextOrdinal:null,unchangedWithWarnings:45,unchanged:false};
const draw=(more:object)=>renderToStaticMarkup(<SyncRunDetailView detail={{...applied,...more} as unknown as SyncRunDetail}/>);
it("counts the unchanged files with warnings in one line, and lists them when asked",()=>{
 const html=draw({});
 expect(html).toContain("No files changed.");
 expect(html).toContain("45 unchanged files have warnings.");
 expect(html).toContain("/runs/r?unchanged=1");
 expect(draw({unchangedWithWarnings:1})).toContain("1 unchanged file has warnings.");
 expect(draw({unchangedWithWarnings:0})).not.toContain("unchanged file");
});
it("offers no comparison on an unchanged file, and pages through them as unchanged",()=>{
 const change={id:"c1",labels:["UNCHANGED"],title:"Leave policy",href:"/d/x",previousPath:null,sourcePath:"leave.md",diagnostics:[{message:"A link has no target."}],diff:{titleChanges:null,metadataChanges:[],lines:[{kind:"context",text:"Same"}],truncated:false},revisionUnavailable:false};
 const html=draw({unchanged:true,changes:[change],nextOrdinal:50});
 expect(html).toContain("A link has no target.");expect(html).not.toContain("View changes");
 expect(html).toContain("?unchanged=1&amp;after=50");expect(html).toContain("Show changed files");
});
