import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createNativeService} from '../src/native-service.js';
test('UI revision stays stable for polling, changes on catalog/preferences, and keeps latency rounds intact',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'duo-044-ui-'));let samples=0;const service=await createNativeService({dataDir:directory,runtime:{recover:async()=>{},status:async()=>({connected:false}),disconnect:async()=>({connected:false})},diagnose:async()=>{samples++;return{available:true,delay:10};}});const call=async(path,payload)=>(await fetch(`http://127.0.0.1:${service.port}${path}`,{method:payload===undefined?'GET':'POST',headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},body:payload===undefined?undefined:JSON.stringify(payload)})).json();
 try{const first=await call('/state');assert.equal((await call('/state')).uiRevision,first.uiRevision);const value=await call('/item/add',{role:'front',input:'proxies:\n - {name: Fixture, type: socks5, server: 192.0.2.1, port: 1}\n'});const added=await call('/state');assert.ok(added.uiRevision>first.uiRevision);assert.equal((await call('/state')).uiRevision,added.uiRevision);await call('/item/select',{id:value.item.id,name:'Fixture'});await call('/preferences',{routeType:'normal',language:'en'});assert.ok((await call('/state')).uiRevision>added.uiRevision);const result=await call('/check',{kind:'front',id:value.item.id,name:'Fixture'});assert.equal(result.successfulRounds,1);assert.equal(samples,1);
 }finally{await service.cancelChecks();await new Promise(done=>service.server.close(done));await rm(directory,{recursive:true,force:true});}
});
