import { expect, it, vi } from 'vitest';
import type { CallerContext } from '@/modules/identity/domain/caller-context';
import { SourceNotFoundError } from '@/modules/knowledge/domain/errors';
const mocks=vi.hoisted(()=>({services:vi.fn()}));
vi.mock('@/server/composition',()=>({applicationServices:mocks.services}));
import SourceLayout from '@/app/w/[workspaceId]/knowledge/[sourceId]/layout';
import { ScriptsFirst } from '@/components/shell/scripts-first';
import { getKnowledgeExplorerModel, getWorkspaceShellModel } from '@/server/knowledge-read';
it('enumerates other sources without reading their trees even for the sidebar bootstrap',async()=>{
 const current={id:'s',workspaceId:'w',name:'Current'},other={id:'other',workspaceId:'w',name:'Other'};
 const listTree=vi.fn(async()=>[]);
 mocks.services.mockReturnValue({establishTrustedCaller:async()=>({caller:{}}),workspaceAccess:{navigation:async()=>({items:[{id:'w'}]})},queries:{getSource:async()=>current,listSources:async()=>[current,other],listTree}});
 const result=await getKnowledgeExplorerModel('w','s',{includeArchived:true,includeCollections:true});
 expect(listTree).toHaveBeenCalledTimes(1);expect(result?.sources).toHaveLength(2);expect(result?.collections).toHaveLength(1);
});

const source={id:'s',workspaceId:'w',name:'Current'};
function hub(overrides:{items?:{id:string}[];getSource?:()=>Promise<unknown>;sources?:unknown[]}={}){
 const listTree=vi.fn(async()=>[]);
 const establishTrustedCaller=vi.fn(async()=>({caller:{name:'established'},identity:{id:'u'}}));
 const seen:unknown[]=[];
 const as=<T,>(value:T)=>async(caller:unknown)=>{seen.push(caller);return value;};
 mocks.services.mockReturnValue({establishTrustedCaller,
  workspaceAccess:{navigation:as({items:overrides.items??[{id:'w'}]}),workspaceState:as({})},
  queries:{getSource:async(caller:unknown)=>{seen.push(caller);return overrides.getSource?overrides.getSource():source;},listSources:as(overrides.sources??[source]),listTree:async(caller:unknown)=>{seen.push(caller);return listTree();}}});
 return {listTree,establishTrustedCaller,seen};
}
const openLayout=()=>SourceLayout({params:Promise.resolve({workspaceId:'w',sourceId:'s'}),children:'page'});
it('settles the address of a source without reading its tree, which the page under it reads for itself',async()=>{
 const {listTree}=hub();
 await openLayout();
 expect(listTree).not.toHaveBeenCalled();
});
it('has the scripts of the page here before the loading screen of the route under it',async()=>{
 hub();
 const [first,page]=(await openLayout()).props.children;
 expect(first.type).toBe(ScriptsFirst);
 expect(page).toBe('page');
});
it.each([
 ['the reader has no such workspace',{items:[{id:'other'}]}],
 ['the source is in another workspace',{getSource:async()=>({...source,workspaceId:'other'})}],
 ['the workspace does not list the source',{sources:[{...source,id:'other'}]}],
 ['the source is hidden from the reader',{getSource:async()=>{throw new SourceNotFoundError();}}],
])('answers a source address with a 404 when %s',async(_when,overrides)=>{
 hub(overrides);
 await expect(openLayout()).rejects.toMatchObject({digest:'NEXT_HTTP_ERROR_FALLBACK;404'});
});
it('leaves a read that broke to the error page',async()=>{
 hub({getSource:async()=>{throw new Error('connect ETIMEDOUT');}});
 await expect(openLayout()).rejects.toThrow('connect ETIMEDOUT');
});
it('reads as the caller it is given, so a route handler establishes one only once',async()=>{
 const {establishTrustedCaller,seen}=hub();
 const caller={name:'given',identity:{id:'u',name:'U',emp_id:'E'}} as unknown as CallerContext;
 expect(await getKnowledgeExplorerModel('w','s',{caller})).toMatchObject({source});
 expect(await getWorkspaceShellModel('w',caller)).toMatchObject({identityId:'u',identityName:'U',identityEmpId:'E'});
 expect(establishTrustedCaller).not.toHaveBeenCalled();
 expect(seen.length).toBeGreaterThan(0);
 expect(new Set(seen)).toEqual(new Set([caller]));
});
