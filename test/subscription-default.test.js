import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createNativeService } from '../src/native-service.js';

const yaml = name => 'proxies:\n- {name: ' + name + ', type: http, server: 127.0.0.1, port: 9}\n';
async function fixture(dir, run) {
  let connections = 0;
  const runtime = {
    recover: async () => {},
    status: async () => ({ connected:false }),
    disconnect: async () => ({ connected:false }),
    connect: async () => { connections++; return { connected:true }; },
  };
  const service = await createNativeService({ dataDir:dir, runtime });
  async function call(route, payload) {
    const response = await fetch('http://127.0.0.1:'+service.port+route, {
      method:payload?'POST':'GET',
      headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},
      body:payload?JSON.stringify(payload):undefined,
    });
    const result=await response.json();
    assert.equal(response.status,200,JSON.stringify(result));
    return result;
  }
  try { await run(call); assert.equal(connections,0); }
  finally { await new Promise(resolve=>service.server.close(resolve)); }
}

test('adds the first subscription as current for each role and preserves later explicit selections', async () => {
  const dir=await mkdtemp(join(tmpdir(),'duo-default-sub-'));
  try {
    let preferred;
    await fixture(dir,async call=>{
      const add=(role,name)=>call('/item/add',{role,input:yaml(name),label:name});
      const first=(await add('front','First')).item;
      const second=await add('front','Second');
      const back=await add('back','Exit');
      assert.equal(first.selected,true);
      assert.equal(first.selectedName,'First');
      assert.equal(second.selectedFrontId,first.id);
      assert.equal(back.selectedBackId,back.item.id);
      await call('/item/select',{id:second.item.id,name:'Second'});
      preferred=second.item.id;
      assert.equal((await add('front','Third')).selectedFrontId,preferred);
      const replaced=await call('/item/remove',{id:first.id});
      assert.equal(replaced.selectedFrontId,preferred);
    });
    await fixture(dir,async call=>{
      const catalog=await call('/state');
      assert.equal(catalog.selectedFrontId,preferred);
      const after=await call('/item/remove',{id:preferred});
      const remaining=after.items.find(item=>item.role==='front');
      assert.equal(after.selectedFrontId,remaining.id);
      assert.equal(remaining.selectedName,'Third');
    });
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('fills missing current subscriptions on upgrade without changing the saved node of a usable entry', async () => {
  const dir=await mkdtemp(join(tmpdir(),'duo-legacy-default-sub-'));
  try {
    const item=(id,name)=>({id,role:'front',kind:'yaml',label:name,content:yaml(name),yaml:yaml(name),
      nodes:[{name,type:'http'}],selectedName:name,updatedAt:new Date().toISOString()});
    const expired={...item('expired','Expired'),usage:{expire:1}};
    const valid=item('valid','Existing Node');
    const saved={version:1,selectedFrontId:null,selectedBackId:null,items:[expired,valid]};
    await writeFile(join(dir,'subscriptions.json'),JSON.stringify(saved));
    await fixture(dir,async call=>{
      const catalog=await call('/state');
      assert.equal(catalog.selectedFrontId,'valid');
      assert.equal(catalog.items.find(row=>row.id==='valid').selectedName,'Existing Node');
    });
    assert.equal(JSON.parse(await readFile(join(dir,'subscriptions.json'),'utf8')).selectedFrontId,'valid');
  } finally { await rm(dir,{recursive:true,force:true}); }
});
