import { UPDATES_READ_KEY } from "@/modules/personal/domain/updates-read";
import { readingDates } from "@/modules/personal/domain/reading-activity";
import { PROFILE_SOURCES, type ProfileSourceKind, type ProfileActivity, type ProfileChanges } from "@/modules/personal/domain/personal-profile";
import type {PersonalProfileRepository,ProfileScope} from "@/modules/personal/ports/personal-profile-repository";
import type {PersonalProfileStats,ProfileDocumentFilter,ProfileDocument,ProfilePage,ProfileSyncFilter,ProfileSyncItem} from "@/modules/personal/domain/personal-profile";
import {asDate,asNumber,asNullableDate,type QueryConnection,type DbRow} from "./shared";
const active="d.status='ACTIVE' AND s.status='ACTIVE'";
const agent = "s.source_role <=> 'AGENT_DOCUMENTS'";
const knowledge = `s.source_type <> 'FOLDER_SYNC' AND NOT (${agent})`;
const archived="(d.status='ARCHIVED' OR s.status='ARCHIVED')";
// Only the current published revision's recorded content changes count as unread.
// Legacy imports without a permanent change journal are not invented as events.
// A folder's first import (version 0) is not news, and Mark all read clears what was synced up to its moment.
const cleared = "COALESCE(CAST(REPLACE(REPLACE(JSON_VALUE(cleared.payload,'$.through'),'T',' '),'Z','') AS DATETIME(6)),'1970-01-01')";
const unread=`s.source_type='FOLDER_SYNC' AND r.revision_no>COALESCE(p.revision_no,0) AND EXISTS (
 SELECT 1 FROM sync_run_changes c JOIN sync_runs run ON run.id=c.run_id AND run.status='APPLIED' AND run.based_on_version>0 AND run.completed_at>${cleared}
 WHERE c.document_id=d.id AND c.source_id=s.id AND c.workspace_id=s.workspace_id AND c.kind='DOCUMENT'
 AND c.after_revision_no=r.revision_no AND c.after_revision_no>COALESCE(c.before_revision_no,0)
 AND (JSON_CONTAINS(c.labels,'"ADDED"') OR JSON_CONTAINS(c.labels,'"UPDATED"')))`;
const documentsFrom=`FROM knowledge_documents d JOIN knowledge_sources s ON s.id=d.source_id
 JOIN knowledge_revisions r ON r.id=d.current_revision_id AND r.document_id=d.id
 LEFT JOIN document_read_progress p ON p.user_id=? AND p.workspace_id=s.workspace_id AND p.document_id=d.id
 LEFT JOIN personal_items cleared ON cleared.user_id=? AND cleared.workspace_id=s.workspace_id AND cleared.item_key='${UPDATES_READ_KEY}'
 WHERE s.workspace_id=?`;
const latestAttempt=`(SELECT status FROM sync_runs run WHERE run.source_id=s.id AND run.status IN ('APPLIED','FAILED') ORDER BY run.started_at DESC,run.id DESC LIMIT 1)`;
const lastSuccessful=`(SELECT MAX(completed_at) FROM sync_runs run WHERE run.source_id=s.id AND run.status='APPLIED')`;
const pendingFrom=`FROM source_import_snapshots i LEFT JOIN knowledge_sources s ON s.id=i.source_id AND s.workspace_id=i.workspace_id
 WHERE i.workspace_id=? AND i.created_by=? AND i.state='READY' AND i.has_blockers=0 AND i.expires_at>?
 AND (i.source_id IS NULL OR (s.status='ACTIVE' AND s.source_type='FOLDER_SYNC' AND i.based_on_version=s.sync_version))`;
function count(row:DbRow,key:string){return asNumber(row[key]??0,`profile ${key}`);}
// Share the same document-level change set between the chart and paginated details.
// A sync can touch the same document repeatedly. A Hub save can also create many
// revisions. Collapse those before counting, keeping the first addition date.
const changeSet = `
period AS (SELECT ? workspace_id, CAST(? AS DATETIME(6)) starts, CAST(? AS DATETIME(6)) ends),
changes AS (
 SELECT d.id document_id, 'synced' origin,
   MIN(IF(JSON_CONTAINS(c.labels,'"ADDED"'), run.completed_at, NULL)) added_at,
   MAX(JSON_CONTAINS(c.labels,'"UPDATED"')) edited,
   MAX(JSON_CONTAINS(c.labels,'"ARCHIVED"')) removed
 FROM period t JOIN sync_run_changes c ON c.workspace_id=t.workspace_id
 JOIN sync_runs run ON run.id=c.run_id AND run.status='APPLIED'
 JOIN knowledge_documents d ON d.id=c.document_id AND d.source_id=c.source_id
 JOIN knowledge_sources s ON s.id=d.source_id AND s.workspace_id=c.workspace_id
 WHERE c.kind='DOCUMENT' AND s.source_type='FOLDER_SYNC' AND d.current_revision_id IS NOT NULL
   AND run.completed_at BETWEEN t.starts AND t.ends
 GROUP BY d.id
 UNION ALL
 SELECT d.id, IF(${agent},'agent','notes'),
   IF(d.created_at BETWEEN t.starts AND t.ends, d.created_at, NULL),
   EXISTS (SELECT 1 FROM knowledge_revisions rev WHERE rev.document_id=d.id
     AND rev.revision_no>1 AND rev.created_at BETWEEN t.starts AND t.ends),
   IF(d.archived_at BETWEEN t.starts AND t.ends,1,0)
 FROM period t JOIN knowledge_sources s ON s.workspace_id=t.workspace_id
 JOIN knowledge_documents d ON d.source_id=s.id
 WHERE s.source_type<>'FOLDER_SYNC' AND d.current_revision_id IS NOT NULL
   AND (d.created_at>=t.starts OR d.updated_at>=t.starts OR d.archived_at>=t.starts)
)`;
const changeFilters = { added: "added_at IS NOT NULL", updated: "edited=1", "recent-archived": "removed=1" };
function parseRows(value: unknown): DbRow[] {
  return (typeof value === "string" ? JSON.parse(value) : value ?? []) as DbRow[];
}
function summarizeActivity(row: DbRow, dates: string[]) {
  const empty = (): ProfileChanges => ({ added: 0, updated: 0, archived: 0 });
  const changes = empty();
  const activity: ProfileActivity = {
    bySource: { notes: empty(), agent: empty(), synced: empty() },
    dailyAdded: dates.map(date => ({date, added: 0, bySource: {notes: 0, agent: 0, synced: 0}})),
    agents: [], createdByAgents: 0, updatedByAgents: 0,
  };
  for (const group of parseRows(row.change_json)) {
    const origin = group.origin as ProfileSourceKind;
    if (!PROFILE_SOURCES.includes(origin)) throw new Error("Invalid change origin");
    for (const key of ["added", "updated", "archived"] as const) {
      const value = count(group, key);
      activity.bySource[origin][key] += value;
      changes[key] += value;
    }
    const day = activity.dailyAdded.find(day => day.date === group.day);
    if (day) {
      const added = count(group, "added");
      day.added += added;
      day.bySource[origin] += added;
    }
  }
  for (const group of parseRows(row.agent_json)) {
    const created = count(group, "created"), updated = count(group, "updated");
    // ROLLUP gives distinct totals even if two agents changed the same note.
    if (group.name === null) {
      activity.createdByAgents = created;
      activity.updatedByAgents = updated;
    } else {
      activity.agents.push({name: String(group.name) || null, created, updated});
    }
  }
  return { changes, activity };
}
function documentPredicate(filter:ProfileDocumentFilter):string {
  switch(filter){case "all":return active;case "synced":return `${active} AND s.source_type='FOLDER_SYNC'`;case "notes":return `${active} AND ${knowledge}`;
    case "agent":return `${active} AND ${agent}`;
    case "agent-unviewed":return `${active} AND ${agent} AND p.document_id IS NULL`;
    case "unread":return `${active} AND ${unread}`;case "archived":return archived;case "added":case "updated":case "recent-archived":
      return `d.id IN (SELECT document_id FROM changes WHERE ${changeFilters[filter]})`;
  }
}
function periodParams(scope: ProfileScope) { return [scope.workspaceId,scope.since,scope.now]; }
function page<T>(rows:T[],total:number,cursor:(item:T)=>string):ProfilePage<T>{const items=rows.slice(0,50);return {items,total,nextCursor:rows.length>50?cursor(items[items.length-1]):null};}
export class MariaDbPersonalProfileRepository implements PersonalProfileRepository {
  constructor(private readonly connection:QueryConnection){}
  async overview(scope:ProfileScope):Promise<PersonalProfileStats>{
    const dates = readingDates(scope.now, scope.days ?? Math.round((scope.now.getTime() - scope.since.getTime()) / 86400000));
    // One statement gives every statistic the same InnoDB read view, even during sync.
    const rows=await this.connection.query<DbRow[]>(`WITH ${changeSet}, article_stats AS (SELECT
     COALESCE(SUM(${active}),0) articles,
     COALESCE(SUM(${active} AND s.source_type='FOLDER_SYNC'),0) synced,
     COALESCE(SUM(${active} AND ${knowledge}),0) notes,
     COALESCE(SUM(${active} AND ${agent}),0) agent,
     COALESCE(SUM(${active} AND ${agent} AND p.document_id IS NOT NULL),0) agent_browsed,
     COALESCE(SUM(${archived}),0) archived,
     COUNT(DISTINCT CASE WHEN ${active} AND p.document_id IS NOT NULL THEN d.id END) browsed,
     COUNT(DISTINCT CASE WHEN ${active} AND s.source_type='FOLDER_SYNC' AND p.document_id IS NOT NULL THEN d.id END) synced_browsed,
     COALESCE(SUM(${active} AND ${unread}),0) unread ${documentsFrom}),
sync_stats AS (SELECT COUNT(*) folders,COALESCE(SUM(last_status='APPLIED'),0) successful,COALESCE(SUM(last_status='FAILED'),0) failed,COALESCE(SUM(last_status IS NULL),0) never_synced FROM (SELECT s.id,${latestAttempt} last_status FROM knowledge_sources s WHERE s.workspace_id=? AND s.status='ACTIVE' AND s.source_type='FOLDER_SYNC') states),
pending_stats AS (SELECT COUNT(DISTINCT COALESCE(i.source_id,i.id)) total ${pendingFrom}),
source_stats AS (SELECT s.id,s.name,COUNT(d.id) articles,COUNT(p.document_id) viewed,${lastSuccessful} last_synced_at FROM knowledge_sources s LEFT JOIN knowledge_documents d ON d.source_id=s.id AND d.status='ACTIVE' AND d.current_revision_id IS NOT NULL LEFT JOIN document_read_progress p ON p.user_id=? AND p.workspace_id=s.workspace_id AND p.document_id=d.id WHERE s.workspace_id=? AND s.status='ACTIVE' AND s.source_type='FOLDER_SYNC' GROUP BY s.id,s.name ORDER BY articles DESC,s.name,s.id LIMIT 3),
change_stats AS (
 SELECT origin, DATE_FORMAT(added_at + INTERVAL 8 HOUR,'%Y-%m-%d') added_day,
   COUNT(added_at) added, SUM(edited) updated, SUM(removed) archived
 FROM changes GROUP BY origin, added_day
),
agent_stats AS (
 SELECT COALESCE(JSON_VALUE(e.payload,'$.agent'),'') agent_name,
   COUNT(DISTINCT IF(e.event_type='AGENT_DOCUMENT_CREATED',d.id,NULL)) created,
   COUNT(DISTINCT IF(e.event_type='AGENT_DOCUMENT_REVISED',d.id,NULL)) updated
 FROM period t JOIN workspace_audit_events e ON e.workspace_id=t.workspace_id
 JOIN knowledge_documents d ON d.id=e.target_id
 JOIN knowledge_sources s ON s.id=d.source_id AND s.workspace_id=e.workspace_id
 WHERE e.event_type IN ('AGENT_DOCUMENT_CREATED','AGENT_DOCUMENT_REVISED')
   AND e.target_type='KNOWLEDGE_DOCUMENT' AND ${agent}
   AND e.created_at BETWEEN t.starts AND t.ends
 GROUP BY agent_name WITH ROLLUP
),
legacy_stats AS (SELECT EXISTS(SELECT 1 FROM sync_runs run JOIN knowledge_sources s ON s.id=run.source_id WHERE s.workspace_id=? AND run.status='APPLIED' AND run.completed_at>=? AND run.completed_at<=? AND COALESCE(JSON_CONTAINS(run.summary,'false','$.changed'),0)=0 AND NOT EXISTS(SELECT 1 FROM sync_run_changes c WHERE c.run_id=run.id)) missing)
SELECT article_stats.*,sync_stats.*,pending_stats.total pending_total,
 legacy_stats.missing,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('origin',origin,'day',added_day,'added',added,'updated',updated,'archived',archived)) FROM change_stats) change_json,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('name',agent_name,'created',created,'updated',updated)
    ORDER BY created+updated DESC,agent_name) FROM agent_stats) agent_json,
 (SELECT COUNT(DISTINCT document_id) FROM document_read_activity WHERE user_id=? AND workspace_id=? AND activity_date BETWEEN ? AND ? AND opened_at<=?) reading_articles,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('date',DATE_FORMAT(activity_date,'%Y-%m-%d'),'articles',articles)) FROM
   (SELECT activity_date,COUNT(*) articles FROM document_read_activity WHERE user_id=? AND workspace_id=? AND activity_date BETWEEN ? AND ? AND opened_at<=? GROUP BY activity_date) daily) reading_daily,
 (SELECT started_at FROM reading_activity_tracking WHERE id=1) tracked_since,
 (SELECT JSON_ARRAYAGG(JSON_OBJECT('id',id,'name',name,'articles',articles,'viewed',viewed,'last_synced_at',DATE_FORMAT(last_synced_at,'%Y-%m-%dT%H:%i:%s.%fZ')) ORDER BY articles DESC,name,id) FROM source_stats) source_json
 FROM article_stats CROSS JOIN sync_stats CROSS JOIN pending_stats CROSS JOIN legacy_stats`,[...periodParams(scope),scope.userId,scope.userId,scope.workspaceId,scope.workspaceId,scope.workspaceId,scope.userId,scope.now,scope.userId,scope.workspaceId,scope.workspaceId,scope.since,scope.now,scope.userId,scope.workspaceId,dates[0],dates.at(-1),scope.now,scope.userId,scope.workspaceId,dates[0],dates.at(-1),scope.now]);
    const row=rows[0],syncRow=row;
    const pending=[{total:row.pending_total}];
    const { changes, activity } = summarizeActivity(row, dates);
    const legacy=[{missing:row.missing}];
    const sources:DbRow[]=typeof row.source_json==='string'?JSON.parse(row.source_json):row.source_json??[];
    const dailyRows: { date: string; articles: number }[] = typeof row.reading_daily === "string" ? JSON.parse(row.reading_daily) : row.reading_daily ?? [];
    const daily = dates.map(date => ({date, articles: Number(dailyRows.find(item => item.date === date)?.articles ?? 0)}));
    return {reading: {articles: count(row,"reading_articles"), activeDays: daily.filter(day => day.articles > 0).length, trackedSince: asNullableDate(row.tracked_since)?.toISOString() ?? null, daily},counts:{articles:count(row,"articles"),synced:count(row,"synced"),notes:count(row,"notes"),agent:count(row,"agent"),agentBrowsed:count(row,"agent_browsed"),archived:count(row,"archived"),folders:count(syncRow,"folders"),unread:count(row,"unread"),browsed:count(row,"browsed"),syncedBrowsed:count(row,"synced_browsed")},changes,activity,sync:{successful:count(syncRow,"successful"),failed:count(syncRow,"failed"),neverSynced:count(syncRow,"never_synced"),pending:count(pending[0],"total")},sources:sources.map(source=>({sourceId:String(source.id),name:String(source.name),articles:count(source,"articles"),viewed:count(source,"viewed"),lastSyncedAt:asNullableDate(source.last_synced_at)?.toISOString()??null})),legacyChangesUnavailable:Boolean(count(legacy[0],"missing"))};
  }
  async documents(scope:ProfileScope,filter:ProfileDocumentFilter,after?:string):Promise<ProfilePage<ProfileDocument>>{
    const period = Object.hasOwn(changeFilters, filter);
    const from = `${documentsFrom} AND (${documentPredicate(filter)})`;
    const params = [...(period ? periodParams(scope) : []), scope.userId, scope.userId, scope.workspaceId];
    const rows=await this.connection.query<DbRow[]>(`WITH ${period ? changeSet + "," : ""} filtered AS (SELECT d.id,s.id source_id,r.title,r.created_at updated_at,s.name source_name,(${archived}) archived,(SELECT source_path FROM source_entries e WHERE e.source_id=s.id AND e.document_id=d.id AND e.entry_type='DOCUMENT' ORDER BY e.id LIMIT 1) source_path ${from}), totals AS (SELECT COUNT(*) total FROM filtered), items AS (SELECT * FROM filtered ${after?"WHERE id>?":""} ORDER BY id LIMIT 51) SELECT totals.total,items.* FROM totals LEFT JOIN items ON TRUE ORDER BY items.id`,[...params,...(after?[after]:[])]);
    return page(rows.filter(row=>row.id!=null).map(row=>({documentId:String(row.id),sourceId:String(row.source_id),title:String(row.title),sourceName:String(row.source_name),sourcePath:row.source_path==null?null:String(row.source_path),updatedAt:asDate(row.updated_at).toISOString(),archived:Boolean(count(row,"archived"))})),count(rows[0],"total"),d=>d.documentId);
  }
  async syncItems(scope:ProfileScope,filter:ProfileSyncFilter,after?:string):Promise<ProfilePage<ProfileSyncItem>>{
    const pending=filter==="pending";
    const from=pending?pendingFrom:`FROM knowledge_sources s WHERE s.workspace_id=? AND s.status='ACTIVE' AND s.source_type='FOLDER_SYNC' ${filter==="folders"?"":`AND ${latestAttempt}=?`}`;
    const params=pending?[scope.workspaceId,scope.userId,scope.now]:[scope.workspaceId,...(filter==="folders"?[]:[filter==="successful"?"APPLIED":"FAILED"])];
    const select=pending?"i.id,i.source_id,COALESCE(s.name,i.proposed_source_name,i.root_name) name,i.id preview_id,NULL last_synced_at":`s.id,s.id source_id,s.name,NULL preview_id,${lastSuccessful} last_synced_at`;
    const rows=await this.connection.query<DbRow[]>(`WITH filtered AS (SELECT ${select} ${from}), totals AS (SELECT COUNT(*) total FROM filtered), items AS (SELECT * FROM filtered ${after?"WHERE id>?":""} ORDER BY id LIMIT 51) SELECT totals.total,items.* FROM totals LEFT JOIN items ON TRUE ORDER BY items.id`,[...params,...(after?[after]:[])]);
    return page(rows.filter(row=>row.id!=null).map(row=>({id:String(row.id),sourceId:row.source_id==null?null:String(row.source_id),name:String(row.name),previewId:row.preview_id==null?null:String(row.preview_id),lastSyncedAt:asNullableDate(row.last_synced_at)?.toISOString()??null})),count(rows[0],"total"),item=>item.id);
  }
}
