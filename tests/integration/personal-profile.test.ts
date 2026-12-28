import { PersonalProfileService } from "@/modules/personal/application/personal-profile-service";
import { ensureAgentDocumentsSource } from "@/modules/sources/application/ensure-agent-documents-source";
import {beforeAll,beforeEach,afterAll,expect,it} from "vitest";
import type {Pool} from "mariadb";
import {provisionIsolatedDatabase,disposeIsolatedDatabase} from "../../scripts/db/test-database";
import {runMigrations,type IsolatedDatabaseHandle} from "../../scripts/db/migrate";
import {databaseConfig} from "@/infrastructure/database/mariadb/config";
import {createDatabasePool} from "@/infrastructure/database/mariadb/pool";
import {MariaDbUnitOfWork} from "@/infrastructure/database/mariadb/transaction";
import {buildApplicationServices} from "@/server/composition";
import {createSourceFixture,createDocumentFixture,fixtureCaller,secondFixtureIdentity} from "../fixtures/knowledge";
import {prepareReadingImport} from "../fixtures/folder-reading";
let pool:Pool,handle:IsolatedDatabaseHandle,uow:MariaDbUnitOfWork,s:ReturnType<typeof buildApplicationServices>,ws:string,noteSource:string,folder:string;
beforeAll(async()=>{handle=await provisionIsolatedDatabase("test");pool=createDatabasePool({...databaseConfig("test"),database:handle.databaseName});await runMigrations(pool);uow=new MariaDbUnitOfWork(pool);s=buildApplicationServices(pool);});
beforeEach(async()=>{if(ws)await pool.query("UPDATE workspaces SET workspace_type='TEAM',personal_owner_user_id=NULL WHERE id=?",[ws]);const fixture=await createSourceFixture(pool);ws=fixture.workspaceId;noteSource=fixture.source.id;folder=fixture.folderId;await pool.query("UPDATE workspaces SET name='My Space',workspace_type='PERSONAL',personal_owner_user_id=? WHERE id=?",[fixtureCaller().identity.id,ws]);});
afterAll(async()=>{await pool?.end();if(handle)await disposeIsolatedDatabase(handle);});
async function apply(files:{path:string;text:string}[],sourceId:string|null=null){const result=await s.imports.apply.apply(fixtureCaller(),await prepareReadingImport(uow,ws,sourceId,files));if(result.kind!=="APPLIED")throw Error("fixture");return result;}
const files=(count:number)=>Array.from({length:count},(_,i)=>({path:`${i}.md`,text:`---\nknowledge_id: profile-${i}\n---\n# Article ${i}\nOriginal`}));
it("counts active articles and folders without loading Markdown or counting drafts",async()=>{
  expect(s).toHaveProperty("personalProfile");
  const note=await createDocumentFixture(pool,noteSource,folder);
  await s.personal.put(fixtureCaller(),ws,`favorite:${note.documentId}`,{favorite:true},0);
  await s.personal.put(fixtureCaller(),ws,"draft:new",{title:"Unsaved",markdown:"draft",baseRevisionId:null},0);
  await apply(files(3));
  const result=await s.personalProfile.get(fixtureCaller(),ws,7);
  expect(result.counts).toEqual({articles:4,synced:3,notes:1,agent:0,agentBrowsed:0,archived:0,folders:1,unread:0,browsed:0,syncedBrowsed:0});
  expect(result.sync).toEqual({successful:1,failed:0,neverSynced:0,pending:0});
  expect(result.sources[0].articles).toBe(3);
});
it("deduplicates latest unread versions and period changes, excludes move-only changes, and matches drilldowns",async()=>{
  const source=await apply(files(2));
  const edited=files(2).map(f=>({...f,text:f.text.replace("Original","Updated")}));
  await apply(edited,source.sourceId);await apply(edited.map(f=>({...f,path:`moved/${f.path}`})),source.sourceId);
  let result=await s.personalProfile.get(fixtureCaller(),ws,7);
  expect(result.counts.unread).toBe(2);expect(result.changes).toEqual({added:2,updated:2,archived:0});
  const unread=await s.personalProfile.documents(fixtureCaller(),ws,{filter:"unread",days:7});
  expect(unread.total).toBe(2);expect(unread.items).toHaveLength(2);
  const doc=await s.queries.getDocument(fixtureCaller(),unread.items[0].documentId);
  const old=await s.queries.getRevision(fixtureCaller(),doc.documentId,1);
  await s.documentReadProgress.markRead(fixtureCaller(),{workspaceId:ws,documentId:doc.documentId,revisionId:old.id});
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).counts.unread).toBe(2);
  await s.documentReadProgress.markRead(fixtureCaller(),{workspaceId:ws,documentId:doc.documentId,revisionId:doc.currentRevision.id});
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).counts.unread).toBe(1);
  await pool.query("UPDATE sync_runs SET completed_at=DATE_SUB(NOW(6),INTERVAL 10 DAY) WHERE source_id=? AND status='APPLIED'",[source.sourceId]);
  result=await s.personalProfile.get(fixtureCaller(),ws,7);expect(result.changes.added).toBe(0);
  expect((await s.personalProfile.get(fixtureCaller(),ws,30)).changes).toEqual({added:2,updated:2,archived:0});
  expect((await s.personalProfile.documents(fixtureCaller(),ws,{filter:"updated",days:30})).total).toBe(2);
});
it("counts only private current previews and separates previews from completed sync attempts",async()=>{
  const source=await apply(files(1));
  const preview=await prepareReadingImport(uow,ws,source.sourceId,files(1));
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).sync).toEqual({successful:1,failed:0,neverSynced:0,pending:1});
  const pending=await s.personalProfile.syncItems(fixtureCaller(),ws,{filter:"pending"});expect(pending.total).toBe(1);expect(pending.items[0].previewId).toBe(preview);
  await pool.query("UPDATE source_import_snapshots SET expires_at=DATE_SUB(NOW(6),INTERVAL 1 SECOND) WHERE id=?",[preview]);
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).sync.pending).toBe(0);
});
it("counts a folder with two previews awaiting Apply once, and still lists both previews",async()=>{
  const source=await apply(files(1));
  const first=await prepareReadingImport(uow,ws,source.sourceId,files(1));
  const second=await prepareReadingImport(uow,ws,source.sourceId,files(1));
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).sync.pending).toBe(1);
  const pending=await s.personalProfile.syncItems(fixtureCaller(),ws,{filter:"pending"});
  expect(pending.items.map(item=>item.previewId).sort()).toEqual([first,second].sort());
  expect(new Set(pending.items.map(item=>item.sourceId))).toEqual(new Set([source.sourceId]));
});
it("paginates exact matching article totals and excludes archived sources from active counts",async()=>{
  const source=await apply(files(53));
  const first=await s.personalProfile.documents(fixtureCaller(),ws,{filter:"all",days:7});expect(first.total).toBe(53);expect(first.items).toHaveLength(50);expect(first.nextCursor).toBeTruthy();
  const second=await s.personalProfile.documents(fixtureCaller(),ws,{filter:"all",days:7,after:first.nextCursor!});expect(second.items).toHaveLength(3);expect(second.nextCursor).toBeNull();expect(new Set([...first.items,...second.items].map(d=>d.documentId)).size).toBe(53);
  await uow.run(r=>r.documents.updateStatus(first.items[0].documentId,"ARCHIVED",fixtureCaller().identity.id));
  await s.personal.put(fixtureCaller(),ws,`favorite:${first.items[0].documentId}`,{favorite:true},0);
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).counts).toMatchObject({articles:52,archived:1,unread:0});
  await pool.query("UPDATE knowledge_sources SET status='ARCHIVED',archived_at=NOW(6),archived_by=? WHERE id=?",[fixtureCaller().identity.id,source.sourceId]);
  expect((await s.personalProfile.get(fixtureCaller(),ws,7)).counts).toMatchObject({articles:0,archived:53,folders:0,unread:0});
  expect((await s.personalProfile.documents(fixtureCaller(),ws,{filter:"archived",days:7})).total).toBe(53);
});
it("denies Team and another user's profile and rejects invalid detail filters",async()=>{
  await expect(s.personalProfile.get(fixtureCaller(secondFixtureIdentity),ws,7)).rejects.toMatchObject({code:"WORKSPACE_NOT_FOUND"});
  await expect(s.personalProfile.documents(fixtureCaller(),ws,{filter:"invalid",days:7})).rejects.toMatchObject({code:"INVALID_REQUEST"});
  await expect(s.personalProfile.get(fixtureCaller(),ws,8)).rejects.toMatchObject({code:"INVALID_REQUEST"});
  await pool.query("UPDATE workspaces SET workspace_type='TEAM',personal_owner_user_id=NULL WHERE id=?",[ws]);
  await expect(s.personalProfile.get(fixtureCaller(),ws,7)).rejects.toMatchObject({code:"WORKSPACE_NOT_FOUND"});
});
it("includes new-folder previews and hides stale or other-creator previews",async()=>{
 const initial=await prepareReadingImport(uow,ws,null,files(1));
 expect((await s.personalProfile.get(fixtureCaller(),ws,7)).sync.pending).toBe(1);
 expect((await s.personalProfile.syncItems(fixtureCaller(),ws,{filter:"pending"})).items[0].sourceId).toBeNull();
 await pool.query("UPDATE source_import_snapshots SET expires_at=DATE_SUB(NOW(6),INTERVAL 1 SECOND) WHERE id=?",[initial]);
 const source=await apply(files(1));
 const stale=await prepareReadingImport(uow,ws,source.sourceId,files(1));
 await pool.query("UPDATE knowledge_sources SET sync_version=sync_version+1 WHERE id=?",[source.sourceId]);
 expect((await s.personalProfile.get(fixtureCaller(),ws,7)).sync.pending).toBe(0);
 await pool.query("UPDATE knowledge_sources SET sync_version=sync_version-1 WHERE id=?",[source.sourceId]);
 await pool.query("UPDATE source_import_snapshots SET created_by=? WHERE id=?",[secondFixtureIdentity.id,stale]);
 expect((await s.personalProfile.get(fixtureCaller(),ws,7)).sync.pending).toBe(0);
 expect((await s.personalProfile.syncItems(fixtureCaller(),ws,{filter:"folders"})).total).toBe(1);
});
it("does not mistake a no-change sync for missing historical changes",async()=>{
 const source=await apply(files(1));await apply(files(1),source.sourceId);
 expect((await s.personalProfile.get(fixtureCaller(),ws,7)).legacyChangesUnavailable).toBe(false);
 await pool.query("DELETE c FROM sync_run_changes c JOIN sync_runs r ON r.id=c.run_id WHERE r.source_id=?",[source.sourceId]);
 const result=await s.personalProfile.get(fixtureCaller(),ws,7);
 expect(result.legacyChangesUnavailable).toBe(true);expect(result.changes).toEqual({added:0,updated:0,archived:0});
});
it("keeps overview totals and distribution consistent when a sync commits during the read",async()=>{
 const source=await apply(files(1));const raw=await pool.getConnection();
 try{
  await raw.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");await raw.beginTransaction();let changed=false;
  const {MariaDbPersonalProfileRepository}=await import("@/infrastructure/database/mariadb/repositories/personal-profile");
  const repository=new MariaDbPersonalProfileRepository({query:async(sql:string,params?:unknown[])=>{const result=await raw.query(sql,params);if(!changed){changed=true;await apply(files(2),source.sourceId);}return result;}} as never);
  const result=await repository.overview({userId:fixtureCaller().identity.id,workspaceId:ws,since:new Date(Date.now()-7*86400000),now:new Date()});
  expect(result.sources.reduce((sum,source)=>sum+source.articles,0)).toBeLessThanOrEqual(result.counts.synced);
  await raw.commit();
 }finally{await raw.rollback();raw.release();}
});
it("keeps detail totals and items consistent when an article appears during the read",async()=>{
 const raw=await pool.getConnection();
 try{
  await raw.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");await raw.beginTransaction();let changed=false;
  const {MariaDbPersonalProfileRepository}=await import("@/infrastructure/database/mariadb/repositories/personal-profile");
  const repository=new MariaDbPersonalProfileRepository({query:async(sql:string,params?:unknown[])=>{const result=await raw.query(sql,params);if(!changed){changed=true;await createDocumentFixture(pool,noteSource,folder);}return result;}} as never);
  const result=await repository.documents({userId:fixtureCaller().identity.id,workspaceId:ws,since:new Date(Date.now()-7*86400000),now:new Date()},"all");
  expect(result.items.length).toBeLessThanOrEqual(result.total);
  await raw.commit();
 }finally{await raw.rollback();raw.release();}
});

it("records unique daily article views without rewriting history or inflating period totals",async()=>{
 const one=await createDocumentFixture(pool,noteSource,folder);
 const two=await createDocumentFixture(pool,noteSource,folder);
 const {readingDate,readingDates}=await import("@/modules/personal/domain/reading-activity");
 const now=new Date(),dates=readingDates(now,30);
 const record=(doc:typeof one,date:Date)=>uow.run(r=>r.documentReadProgress.advance({userId:fixtureCaller().identity.id,workspaceId:ws,documentId:doc.documentId,revisionId:doc.revisionId,revisionNo:1,readAt:date}));
 await record(one,now);await record(one,now);await record(two,now);
 await record(one,new Date(now.getTime()-86400000));
 await record(two,new Date(now.getTime()-10*86400000));
 const week=await s.personalProfile.get(fixtureCaller(),ws,7);
 expect(week.reading).toMatchObject({articles:2,activeDays:2});
 expect(week.reading.daily).toHaveLength(7);
 expect(week.reading.daily.at(-1)).toEqual({date:readingDate(now),articles:2});
 expect(week.reading.daily.reduce((total,day)=>total+day.articles,0)).toBe(3);
 expect(week.reading.trackedSince).toBeTruthy();
 const month=await s.personalProfile.get(fixtureCaller(),ws,30);
 expect(month.reading).toMatchObject({articles:2,activeDays:3});
 expect(month.reading.daily.map(day=>day.date)).toEqual(dates);
 await uow.run(r=>r.documents.updateStatus(one.documentId,"ARCHIVED",fixtureCaller().identity.id));
 const archived=await s.personalProfile.get(fixtureCaller(),ws,7);
 expect(archived.reading.articles).toBe(2);expect(archived.counts.browsed).toBe(1);
 expect(Number((await pool.query("SELECT COUNT(*) total FROM document_read_activity WHERE workspace_id=?",[ws]))[0].total)).toBe(4);
});
it("reports how much of each synced folder has been viewed",async()=>{
 const note=await createDocumentFixture(pool,noteSource,folder);
 const source=await apply(files(3));
 // A first import is not news; what a later sync changes is.
 await apply(files(3).map(f=>({...f,text:f.text.replace("Original","Updated")})),source.sourceId);
 const docs=(await s.personalProfile.documents(fixtureCaller(),ws,{filter:"synced",days:7})).items;
 const read=async(documentId:string)=>{const doc=await s.queries.getDocument(fixtureCaller(),documentId);await s.documentReadProgress.markRead(fixtureCaller(),{workspaceId:ws,documentId,revisionId:doc.currentRevision.id});};
 let result=await s.personalProfile.get(fixtureCaller(),ws,7);
 expect(result.sources).toMatchObject([{sourceId:source.sourceId,articles:3,viewed:0}]);
 await read(docs[0].documentId);await read(docs[0].documentId);await read(docs[1].documentId);await read(note.documentId);
 // Another user's read of the same document is not the caller's.
 await pool.query("INSERT INTO document_read_progress (user_id,workspace_id,document_id,revision_id,revision_no,read_at) SELECT ?,workspace_id,?,revision_id,revision_no,read_at FROM document_read_progress WHERE document_id=? LIMIT 1",[secondFixtureIdentity.id,docs[2].documentId,docs[0].documentId]);
 result=await s.personalProfile.get(fixtureCaller(),ws,7);
 expect(result.sources).toMatchObject([{articles:3,viewed:2}]);
 expect(result.counts).toMatchObject({browsed:3,syncedBrowsed:2,unread:1});
 await uow.run(r=>r.documents.updateStatus(docs[0].documentId,"ARCHIVED",fixtureCaller().identity.id));
 result=await s.personalProfile.get(fixtureCaller(),ws,7);
 expect(result.sources).toMatchObject([{articles:2,viewed:1}]);
 expect(result.counts).toMatchObject({browsed:2,syncedBrowsed:1});
});

it("separates sources, reading coverage and distinct agent contributions", async () => {
  const caller = fixtureCaller();
  const agent = { ...caller, personalWorkspaceOnly: ws };
  const source = await ensureAgentDocumentsSource(uow, caller, ws);
  const input = { title: "Build notes", markdown: "First", metadata: {}, newDocument: false };
  const audit = { bindingId: caller.identity.id, agent: "codex" };
  const doc = await s.agentDocuments.create(agent, source, input, audit);
  const next = await s.agentDocuments.update(agent, {
    documentId: doc.documentId, expectedCurrentRevisionId: doc.revisionId, markdown: "Second", metadata: {},
  }, audit);
  await s.agentDocuments.update(agent, {
    documentId: doc.documentId, expectedCurrentRevisionId: next.revisionId, markdown: "Third", metadata: {},
  }, { bindingId: audit.bindingId });
  await createDocumentFixture(pool, noteSource, folder);
  await apply(files(2));

  const overview = await s.personalProfile.get(caller, ws);
  expect(overview.counts).toMatchObject({ articles: 4, agent: 1, notes: 1, synced: 2, agentBrowsed: 0 });
  expect(overview.changes).toEqual({ added: 4, updated: 1, archived: 0 });
  expect(overview.activity.bySource.agent).toEqual({ added: 1, updated: 1, archived: 0 });
  expect(overview.activity.bySource.synced.added).toBe(2);
  expect(overview.activity.dailyAdded).toHaveLength(7);
  expect(overview.activity.dailyAdded.reduce((sum, day) => sum + day.added, 0)).toBe(4);
  for (const key of ["notes", "agent", "synced"] as const) {
    expect(overview.activity.dailyAdded.reduce((sum, day) => sum + day.bySource[key], 0))
      .toBe(overview.activity.bySource[key].added);
  }
  expect(overview.activity.agents).toEqual([
    { name: "codex", created: 1, updated: 1 },
    { name: null, created: 0, updated: 1 },
  ]);
  expect(overview.activity.updatedByAgents).toBe(1);
  expect(overview.activity.createdByAgents).toBe(1);
  const list = (filter: string) => s.personalProfile.documents(caller, ws, { filter });
  for (const filter of ["agent", "agent-unviewed", "updated"]) {
    expect((await list(filter)).items.map(item => item.documentId)).toEqual([doc.documentId]);
  }
  const current = await s.queries.getDocument(caller, doc.documentId);
  expect((await list("agent")).items[0].updatedAt).toBe(current.currentRevision.createdAt.toISOString());
  expect((await list("notes")).total).toBe(1);
  expect((await list("added")).total).toBe(4);
  await s.documentReadProgress.markRead(caller, {workspaceId:ws,documentId:doc.documentId,revisionId:doc.revisionId});
  expect((await list("agent-unviewed")).total).toBe(0);
  expect((await s.personalProfile.get(caller, ws)).counts.agentBrowsed).toBe(1);
});

it("uses the same Taipei midnight boundary for daily additions, archived notes and details", async () => {
  const caller = fixtureCaller();
  const early = await createDocumentFixture(pool, noteSource, folder);
  const first = await createDocumentFixture(pool, noteSource, folder);
  const profile = new PersonalProfileService(uow, () => new Date("2031-07-07T06:00:00Z"));
  await pool.query("UPDATE knowledge_documents SET created_at=? WHERE id=?", [new Date("2031-06-30T15:59:59Z"), early.documentId]);
  await pool.query("UPDATE knowledge_documents SET created_at=? WHERE id=?", [new Date("2031-06-30T16:00:00Z"), first.documentId]);
  await s.hub.archiveDocument(caller, first.documentId);
  await pool.query("UPDATE knowledge_documents SET archived_at=? WHERE id=?", [new Date("2031-07-06T07:00:00Z"), first.documentId]);
  const overview = await profile.get(caller, ws);
  expect(overview.activity.bySource.notes).toEqual({added: 1, updated: 0, archived: 1});
  expect(overview.activity.dailyAdded[0]).toEqual({date: "2031-07-01", added: 1, bySource: {notes: 1, agent: 0, synced: 0}});
  for (const filter of ["added", "recent-archived"]) {
    const list = await profile.documents(caller, ws, {filter});
    expect(list.items.map(item => item.documentId)).toEqual([first.documentId]);
  }
  expect((await profile.get(caller, ws, 30)).changes.added).toBe(2);
});
