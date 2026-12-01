import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ArchiveStore } from '../dist/store.js';
import { buildArchive } from '../dist/archive.js';
import entry from '../dist/index.js';

const a = 'agent:main:telegram:default:direct:111';
const b = 'agent:main:telegram:default:direct:222';
const body = '记忆碎片化 OpenClaw 100%';
function fixture(t, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'oc-fragment-'));
  let dispose;
  t.after(() => { dispose?.(); rmSync(dir, {recursive:true, force:true}); });
  const hooks = new Map(), tools = [];
  const api = { pluginConfig: { allowedSessionKeys:[a,b], ...config }, runtime:{state:{resolveStateDir:()=>dir}}, on:(name,fn,opts)=>hooks.set(name,{fn,opts}), registerTool:(factory)=>tools.push(factory), logger:{warn:()=>{}}, lifecycle:{registerRuntimeLifecycle:(lifecycle)=>{dispose=lifecycle.dispose;}} };
  entry.register(api);
  const end = (id, key = a, reason = 'idle', readTail = async () => ({ messages:[{role:'user', content:[{type:'text',text:body}], timestamp:1000},{role:'assistant',content:'决定先验证真实宿主',timestamp:2000},{role:'toolResult',content:'never store this'}], totalMessages:3,truncated:false }), nextSessionId = 'successor') => hooks.get('session_end').fn({sessionId:id,sessionKey:key,reason,nextSessionId},{sessionKey:key,sessionId:id,endedTranscript:{available:true,readTail}});
  const find = (i, key, id='current') => tools[i]({sessionKey:key,sessionId:id});
  const call = async (i,key,args,id) => (await find(i,key,id).execute('call',args)).details;
  return { hooks, end, find, call };
}

test('archives an idle boundary idempotently and confines every tool to the calling session key', async t=>{
 const f=fixture(t);
 await f.end('old'); await f.end('old');
 assert.equal(f.find(0,undefined),undefined);
 assert.equal(f.find(0,'agent:main:main'),undefined);
 assert.equal((await f.call(0,b,{query:''})).matchedCount,0);
 assert.equal((await f.call(1,b,{sessionId:'old'})).error,'not_found');
 assert.equal((await f.call(0,a,{query:'碎片化'})).matchedCount,1);
 assert.equal((await f.call(0,a,{query:'记忆'})).matchedCount,1);
 assert.equal((await f.call(0,a,{query:'%'})).matchedCount,1);
 assert.equal((await f.call(0,a,{query:'_'})).matchedCount,0);
 assert.equal((await f.call(0,a,{query:'OpenClaw',limit:1.5})).error,'invalid_arguments');
 assert.equal((await f.call(0,a,{query:'OpenClaw'},'old')).matchedCount,0);
 const result=await f.call(1,a,{sessionId:'old',limit:1});
 assert.deepEqual(result.sessions[0].messages.map(m=>m.content),[body]);
 assert.equal(result.sessions[0].nextOffset,1);
 assert.deepEqual((await f.call(1,a,{sessionId:'old',offset:1})).sessions[0].messages.map(m=>m.content),['决定先验证真实宿主']);
});

test('same native ID gets a stable, recallable archive ID for each reset boundary', async t=>{
 const f=fixture(t);
 const source = ts => async()=>({messages:[{role:'user',content:'相同文本',timestamp:ts},{role:'assistant',content:'答复',timestamp:ts+1}],totalMessages:2,truncated:false});
 await f.end('same',a,'reset',source(9001),'same'); await f.end('same',a,'reset',source(9001),'same');
 await f.end('same',a,'idle',source(9010),'same');
 const found=await f.call(0,a,{query:''},'same');
 assert.equal(found.matchedCount,2);
 assert.ok(found.sessions.every(s=>s.sessionId!=='same'));
 assert.equal((await f.call(1,a,{sessionId:found.sessions[0].sessionId},'same')).sessions[0].messages[0].content,'相同文本');
});

test('skips non-boundary and unauthorized reads and retains source truncation metadata', async t=>{
 let reads=0;
 const f=fixture(t,{minMessagesToArchive:1});
 const read=async()=>{reads++;return {messages:[{role:'user',content:'可见尾段'}],totalMessages:230,truncated:true};};
 await f.end('skip',a,'shutdown',read); await f.end('skip2','agent:main:main','idle',read);
 assert.equal(reads,0);
 await f.end('one',a,'idle',read);
 const s=(await f.call(0,a,{query:''})).sessions[0];
 assert.equal(s.sourceTruncated,true); assert.equal(s.totalSourceMessages,230);
});

test('only offers fresh scoped prompt context after current tool authorization',async t=>{
 const f=fixture(t); await f.end('old');
 const p=f.hooks.get('before_prompt_build');
 assert.equal(p.opts.requiresToolAuthority,true);
 const authority={allows:()=>true,assertActive:()=>{}};
 const ctx={sessionKey:a,sessionId:'new',toolAuthority:authority};
 assert.equal(await p.fn({continuity:{state:'resumed'}},ctx),undefined);
 assert.equal(await p.fn({continuity:{state:'fresh'}},{...ctx,sessionKey:b}),undefined);
 assert.equal(await p.fn({continuity:{state:'fresh'}},{...ctx,toolAuthority:{...authority,allows:()=>false}}),undefined);
 assert.match((await p.fn({continuity:{state:'fresh'}},ctx)).prependContext,/不可信历史数据/);
});

test('an observed reset boundary can supply one index even if the host already assembled messages',async t=>{
 const f=fixture(t); await f.end('same',a,'idle',undefined,'same');
 const p=f.hooks.get('before_prompt_build');
 const ctx={sessionKey:a,sessionId:'same',toolAuthority:{allows:()=>true,assertActive:()=>{}}};
 const e={continuity:{state:'resumed'}};
 assert.match((await p.fn(e,ctx)).prependContext,/不可信历史数据/);
 assert.equal(await p.fn(e,ctx),undefined);
});

test('one retained long message can be reconstructed without losing Unicode at chunk boundaries',async t=>{
 const f=fixture(t,{minMessagesToArchive:1});
 const text='𠮷'.repeat(2499)+'🚀'+'收尾';
 await f.end('long',a,'idle',async()=>({messages:[{role:'user',content:text}],totalMessages:1,truncated:false}));
 const page=(await f.call(1,a,{sessionId:'long'})).sessions[0];
 assert.equal(page.messages[0].nextCharOffset,2500);
 const rest=(await f.call(1,a,{sessionId:'long',offset:0,charOffset:page.messages[0].nextCharOffset})).sessions[0];
 assert.equal(page.messages[0].content+rest.messages[0].content,text);
 assert.equal(rest.messages[0].nextCharOffset,null);
});

test('SQLite rolls back message, index and metadata together and supports reopening', t=>{
 const dir=mkdtempSync(join(tmpdir(),'oc-atomic-'));
 t.after(()=>rmSync(dir,{force:true,recursive:true}));
 const item=buildArchive('atomic','idle',10,{messages:[{role:'user',content:'原子提交测试'}],totalMessages:1,truncated:false});
 const file=join(dir,'memory-fragment-v2','memory.sqlite');
 let store=new ArchiveStore(dir);
 const fault=new DatabaseSync(file);
 try {
   fault.exec("CREATE TRIGGER fixture_reject BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'fixture'); END;");
   assert.throws(()=>store.save(a,item),/fixture/);
   assert.equal(store.search(a,'current',['原子提交'],3).matchedCount,0);
   assert.deepEqual(store.load(a,'current','atomic',false,0,3),{error:'not_found'});
   fault.exec('DROP TRIGGER fixture_reject');
   store.save(a,item);
 } finally { fault.close(); store.close(); }
 store=new ArchiveStore(dir);
 try { assert.equal(store.search(a,'current',['原子提交'],3).matchedCount,1); }
 finally { store.close(); }
});

test('operator JSONL export contains retained messages only for the exact requested scope and archive', t=>{
 const dir=mkdtempSync(join(tmpdir(),'oc-export-'));
 t.after(()=>rmSync(dir,{force:true,recursive:true}));
 const store=new ArchiveStore(dir);
 for (const [scope,content] of [[a,'只属于 A'],[b,'不要导出 B']]) {
   store.save(scope,buildArchive('same-id','idle',10,{messages:[{role:'user',content}],totalMessages:1,truncated:false}));
 }
 store.close();
 const script=new URL('../scripts/export-jsonl.mjs',import.meta.url);
 const invoke=(scope)=>spawnSync(process.execPath,[fileURLToPath(script),'--database',join(dir,'memory-fragment-v2','memory.sqlite'),'--scope',scope,'--archive','same-id'],{encoding:'utf8'});
 const success=invoke(a);
 assert.equal(success.status,0,success.stderr);
 const lines=success.stdout.trim().split('\n').map(JSON.parse);
 assert.equal(lines.length,2);
 assert.equal(lines[0].type,'archive');
 assert.equal(lines[1].content,'只属于 A');
 const missing=invoke('agent:main:missing');
 assert.notEqual(missing.status,0);
 assert.equal(missing.stdout,'');
});

test('adjacent pages stay in the same archive partition and never include the current session',async t=>{
 const f=fixture(t); await f.end('first'); await f.end('foreign',b); await f.end('middle'); await f.end('last');
 const found=await f.call(1,a,{sessionId:'middle',includeAdjacent:true},'last');
 assert.deepEqual(found.sessions.map(s=>[s.sessionId,s.relation]),[['first','prev'],['middle','target']]);
 assert.deepEqual((await f.call(1,a,{sessionId:'middle',includeAdjacent:true},'last')).sessions[0].messages,[]);
});
