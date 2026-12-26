import { test, expect } from './fixtures/test';
import { chooseDisplay } from './fixtures/select-menu';
import { stageReadingFolder } from './fixtures/folder-reading';
test('source attention filter preserves latest successful sync and opens pending preview', async ({page,request}) => {
 const nav=await (await request.get('/api/workspaces')).json();const ws=nav.items.find((w:{type:string})=>w.type==='PERSONAL').id;
 const snapshot=await stageReadingFolder(request,{workspaceId:ws,sourceName:'Attention fixture',fixture:'reading-flow-v1'});
 const apply=await request.post(`/api/source-imports/${snapshot}/apply`,{data:{}});expect(apply.ok()).toBe(true);const sourceId=(await apply.json()).sourceId;
 await stageReadingFolder(request,{workspaceId:ws,sourceId,sourceName:'Attention fixture',fixture:'reading-flow-v1'});
 await page.goto(`/w/${ws}/sources`);await page.getByRole('checkbox',{name:/Needs attention/}).check();
 await expect(page.locator('a[data-list-row]').filter({hasText:'Attention fixture'})).toBeVisible();
 await expect(page.getByText('Awaiting Apply · Review preview',{exact:true})).toBeVisible();
 await chooseDisplay(page, 'Last successful sync');
 await page.getByRole('link',{name:'Awaiting Apply · Review preview',exact:true}).click();await expect(page).toHaveURL(/\/sources\/imports\//);
});
