import {expect,it,vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {PersonalProfileView} from "@/components/personal/personal-profile-view";
import type {PersonalProfile} from "@/modules/personal/domain/personal-profile";
vi.mock("@/components/shell/user-menu",()=>({UserMenu:()=> <button>Preferences</button>}));
vi.mock("@/components/personal/profile-refresh",()=>({ProfileRefresh:()=> <button>Refresh statistics</button>}));
const profile:PersonalProfile={
 activity:{
  bySource:{notes:{added:2,updated:3,archived:1},agent:{added:4,updated:2,archived:0},synced:{added:2,updated:18,archived:1}},
  agents:[{name:"codex",created:4,updated:2}],createdByAgents:4,updatedByAgents:2,
  dailyAdded:[{date:"2026-10-04",added:8,bySource:{notes:2,agent:4,synced:2}}],
 },
 reading:{articles:0,activeDays:0,trackedSince:null,daily:[]},workspaceId:"ws",identityName:"Mike Chen",days:7,since:"2026-09-27T14:32:00Z",generatedAt:"2026-10-04T14:32:00Z",counts:{articles:128,synced:110,notes:10,agent:8,agentBrowsed:3,archived:9,folders:6,unread:12,browsed:24,syncedBrowsed:20},changes:{added:8,updated:23,archived:2},sync:{successful:5,failed:1,neverSynced:0,pending:2},sources:[{sourceId:"work",name:"Work Wiki",articles:48,viewed:12,lastSyncedAt:"2026-10-04T10:00:00Z"},{sourceId:"engineering",name:"Engineering notes",articles:32,viewed:0,lastSyncedAt:null},{sourceId:"reading",name:"Reading notes",articles:12,viewed:3,lastSyncedAt:null}],legacyChangesUnavailable:false};
it("renders analysis without duplicating Home identity and counters and matching drilldown/period links",()=>{
 const html=renderToStaticMarkup(<PersonalProfileView profile={profile}/>);
 expect(html).not.toContain("Mike Chen");expect(html).toContain(">Insights</h1>");expect(html).not.toContain("Knowledge overview");expect(html).toContain("Synced folders");expect(html).toContain("Recent changes");expect(html).toContain("Sync overview");expect(html).not.toContain("Continue reading");
 expect(html).toContain('/w/ws/profile/articles?filter=synced');expect(html).toContain('/w/ws/sources?sync=successful');expect(html).toContain('/w/ws/sources?sync=failed');expect(html).toContain('/w/ws/sources?sync=pending');expect(html).toContain('/w/ws/sources?sync=folders');expect(html).not.toContain('/profile/sync');expect(html).toContain('/w/ws/profile?days=30');expect(html).toContain("3 other folders");expect(html).toContain("My Space only");expect(html).toContain("How counts work");
});
it("renders useful empty states and explains incomplete legacy history",()=>{
 const html=renderToStaticMarkup(<PersonalProfileView profile={{...profile,counts:{articles:0,synced:0,notes:0,agent:0,agentBrowsed:0,archived:0,folders:0,unread:0,browsed:0,syncedBrowsed:0},sources:[],legacyChangesUnavailable:true}}/>);
 expect(html).toContain("Review pending previews");expect(html).toContain('href="/w/ws/sources?sync=pending"');expect(html).toContain("Older syncs");expect(html).not.toContain("NaN");expect(html).not.toContain("Infinity");
});
it("shows unread updates and how much of each folder has been viewed",()=>{
 const html=renderToStaticMarkup(<PersonalProfileView profile={profile}/>);
 expect(html).toMatch(/href="\/w\/ws\/profile\/articles\?filter=unread&amp;days=7"><span>Unread updates<\/span><strong>12<\/strong>/);
 expect(html).toContain("12 of 48 viewed");expect(html).toContain("0 of 32 viewed");expect(html).toContain("3 of 12 viewed");
 // 110 synced − 92 listed = 18 documents elsewhere; 20 viewed − 15 listed = 5.
 expect(html).toContain("5 of 18 viewed");
 expect(html).toContain("width:25%");expect(html).toContain("24<span> of 128 documents, all time</span>");
});
it("draws no viewed share for a folder without documents",()=>{
 const html=renderToStaticMarkup(<PersonalProfileView profile={{...profile,counts:{...profile.counts,synced:0,folders:1,syncedBrowsed:0},sources:[{sourceId:"empty",name:"Empty",articles:0,viewed:0,lastSyncedAt:null}]}}/>);
 expect(html).toContain("0 documents");expect(html).not.toContain("NaN");expect(html).not.toContain("of 0 viewed");
});

it("uses separate source links and all-time coverage alongside period totals", () => {
  const html = renderToStaticMarkup(<PersonalProfileView profile={{...profile, days: 30}}/>);
  for (const key of ["notes", "synced", "agent", "agent-unviewed", "added", "updated", "recent-archived"]) {
    expect(html).toContain(`/profile/articles?filter=${key}&amp;days=30`);
  }
  expect(html).toContain("3 of 8</span><strong>38%");
  expect(html).toContain("1 of 10</span><strong>10%");
  expect(html).toContain("20 of 110</span><strong>18%");
  expect(html).toContain("Unopened documents</span><strong>5");
  expect(html).toContain("codex</th><td>4</td><td>2");
  expect(html).toContain("8 documents added, Knowledge 2, Agent 4, Folder Sync 2");
  expect(html).toContain("Knowledge sources");
});

it("distributes rounding remainders without changing the document counts", () => {
  for (const [notes, agent, synced, expected] of [
    [27, 18, 36, ["33%", "22%", "45%"]],
    [1, 1, 4, ["17%", "17%", "66%"]],
    [1, 1, 1, ["34%", "33%", "33%"]],
    [0, 9, 0, ["0%", "100%", "0%"]],
    [0, 0, 0, ["—", "—", "—"]],
  ] as const) {
    const counts = {...profile.counts, notes, agent, synced, articles: notes + agent + synced, browsed: 0, agentBrowsed: 0, syncedBrowsed: 0};
    const html = renderToStaticMarkup(<PersonalProfileView profile={{...profile, counts}}/>);
    const composition = html.split('id="knowledge-composition"')[1].split("</section>")[0];
    expect([...composition.matchAll(/<span>([0-9]+%|—)<\/span>/g)].map(match => match[1])).toEqual(expected);
  }
});

it("leads to what a person's images take up, once there are any", () => {
  const images = { images: 128, bytes: 44_354_765, copyBytes: 0, unused: { images: 0, bytes: 0 } };
  const html = renderToStaticMarkup(<PersonalProfileView profile={profile} images={images}/>);
  expect(html).toContain('href="/w/ws/profile/images"');
  expect(html).toContain("128 images · 42.3 MB");
  for (const none of [undefined, { ...images, images: 0, bytes: 0 }]) {
    expect(renderToStaticMarkup(<PersonalProfileView profile={profile} images={none}/>)).not.toContain("/profile/images");
  }
});
