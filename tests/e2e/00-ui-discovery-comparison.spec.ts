import { test, expect } from './fixtures/test';
import { unique } from './fixtures/document-composer';
import { mySpacePaths, personalWorkspaceId } from './fixtures/my-space';
import { chooseOption } from './fixtures/select-menu';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { stageReadingFolder } from './fixtures/folder-reading';
test('discovery UI comparison and responsive layout', async ({page,request},testInfo) => {
 test.setTimeout(120000);
 const output=process.env.KM_UI_SCREENSHOTS??testInfo.outputPath("ui-comparison"); await mkdir(output,{recursive:true});
 const nav=await (await request.get('/api/workspaces')).json(); const ws=nav.items.find((w:{type:string})=>w.type==='PERSONAL').id;
 const snapshot=await stageReadingFolder(request,{workspaceId:ws,sourceName:'Engineering handbook',fixture:'reading-flow-v1'});
 expect((await request.post(`/api/source-imports/${snapshot}/apply`,{data:{}})).ok()).toBe(true);
 await stageReadingFolder(request,{workspaceId:ws,sourceName:'Product handbook',fixture:'reading-flow-v1'});
 const created=await request.post(`/api/workspaces/${ws}/documents`,{data:{title:'Release checklist',markdown:'# Release checklist\n\nReview the release before deployment.'}}); expect(created.ok()).toBe(true);
 const doc=await created.json();
 const shared=await request.post(`/api/documents/${doc.documentId}/share-links`,{data:{label:'Release review'}});expect(shared.ok()).toBe(true);
 const urls=['graph?view=list', 'search', 'shares'];
  for(const route of urls) {await page.goto(`/w/${ws}/${route}`); await expect(page.getByRole('heading',{name:route.startsWith('profile')?'Insights':route==='home'?'Home':route.startsWith('graph')?'Graph':route==='search'?'Search':route==='shares'?'Shares':route==='agent-context'?'Agents':'Sources',exact:true}).first()).toBeVisible();
   if(route==='agent-context'){await page.getByLabel('Find documents').fill('Release checklist');await page.getByRole('checkbox',{name:/Select Release checklist/}).check();await page.getByLabel('Find documents').fill('handbook');}
   for(const [size,width,height] of [['desktop',1280,900],['mobile',390,844]] as const){await page.setViewportSize({width,height});await page.screenshot({path:path.join(output,`${route.split('?')[0]}-${size}.png`),fullPage:true,animations:'disabled'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
  }

});

test('find feedback and submit a report from a sortable graph', async ({page,request}) => {
 const ws = await personalWorkspaceId(page);
 const title = unique('Graph guide');
 const created = await request.post(`/api/workspaces/${ws}/documents`, {data:{title,markdown:'Graph body.'}});
 expect(created.ok()).toBe(true);
 await page.goto(`/w/${ws}/sources`);
 await expect(page.locator('main details').filter({hasText:'Report a problem'})).toHaveCount(0);
 await page.getByRole('button',{name:/^Account:/}).click();
 await page.getByRole('menuitem',{name:'Report a problem',exact:true}).click();
 const report=page.getByRole('dialog',{name:'Report a problem',exact:true});
 await expect(report).toBeVisible();
 const empId=report.getByLabel('Employee ID');
 await expect(empId).toHaveAttribute('readonly','');await expect(empId).toHaveValue(/\S/);await expect(empId).not.toBeFocused();
 // Always available: with nothing filled in it says what is missing (2026-12-28-ui-review-fourth-round-design.md §3).
 await report.getByRole('button',{name:'Send report'}).click();
 await expect(report.getByRole('alert')).toHaveText('Choose a category.');
 await page.keyboard.press('Escape');await expect(report).toBeHidden();
 await expect(page.getByRole('button',{name:/^Account:/})).toBeFocused();
 await page.goto(`/w/${ws}/graph?view=list`);await page.getByLabel('Find a document').fill(title);
 const findHelpId = await page.getByLabel('Find a document').getAttribute('aria-describedby');
 await expect(page.locator(`[id="${findHelpId}"]`)).toContainText('1 match');
 await expect(page.locator('tbody tr')).toHaveCount(1);
 await page.getByRole('button',{name:/^Account:/}).click();
 await page.getByRole('menuitem',{name:'Report a problem',exact:true}).click();
 await chooseOption(report.getByLabel('Category'),'Sync');
 await report.getByLabel('What happened?').fill('Graph issue');
 const sent=page.waitForResponse(r=>r.url().endsWith('/api/feedback-reports')&&r.request().method()==='POST');
 await report.getByRole('button',{name:'Send report'}).click();
 const response=await sent;expect(response.status()).toBe(201);
 expect(response.request().postDataJSON()).toEqual({category:'Sync',description:'Graph issue',pagePath:`${mySpacePaths(ws).base}/graph`});
 await expect(report.getByRole('status')).toContainText('Report sent');
 await expect(report.getByLabel('What happened?')).toHaveValue('');
 await report.getByRole('button',{name:'Close',exact:true}).click();

 await page.getByRole('button',{name:'Links in',exact:true}).click();
 await expect(page.getByRole('columnheader',{name:/Links in/})).toHaveAttribute('aria-sort','descending');
 await page.getByRole('button',{name:'Clear find'}).click();await expect(page.getByLabel('Find a document')).toHaveValue('');
});

test('search disclosure and safe share cancellation', async ({page,request}) => {
 const ws = await personalWorkspaceId(page);
 const title = unique('Feedback guide');
 const created = await request.post(`/api/workspaces/${ws}/documents`, {data:{title,markdown:'Feedback body.'}});
 expect(created.ok()).toBe(true);
 const doc = await created.json();
 expect((await request.post(`/api/documents/${doc.documentId}/share-links`,{data:{label:'Safe cancel'}})).ok()).toBe(true);
 await page.goto(`/w/${ws}/search?q=Feedback`);await expect(page.getByLabel('Path',{exact:true})).toBeHidden();
 await page.locator('summary').filter({hasText:'Path'}).click();await page.getByLabel('Path',{exact:true}).fill('docs');
 await expect(page).toHaveURL(/[?&]path=docs/);await expect(page.getByLabel('Active search filters')).toContainText('Path: docs');
 await page.getByRole('link',{name:'Remove filter Path: docs'}).click();await expect(page).not.toHaveURL(/[?&]path=/);await expect(page).toHaveURL(/[?&]q=Feedback/);await expect(page.getByLabel('Active search filters')).toHaveCount(0);
 await page.goto(`/w/${ws}/search?q=Feedback&path=docs&sort=newest`);await expect(page.getByRole('link',{name:'Remove filter Sort: Newest first'})).toBeVisible();
 await page.getByRole('link',{name:'Clear filters'}).click();await expect(page).not.toHaveURL(/[?&]path=/);await expect(page.getByLabel('Search knowledge')).toHaveValue('Feedback');
 await page.goto(`/w/${ws}/shares?q=Feedback`);await expect(page.getByRole('button',{name:`Copy share link for ${title} · Safe cancel`})).toBeVisible();
 await page.getByRole('button',{name:`Share actions for ${title} · Safe cancel`}).click();await page.getByRole('menuitem',{name:'Revoke',exact:true}).click();
 const dialog=page.getByRole('alertdialog',{name:'Revoke share link?'});await expect(dialog.getByRole('button',{name:'Keep',exact:true})).toBeFocused();await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
 await expect(page.getByRole('list',{name:'Share links'})).toContainText('Active');
});
