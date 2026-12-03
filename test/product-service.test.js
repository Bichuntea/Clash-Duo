import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNativeService } from '../src/native-service.js';
test('HTTP and SOCKS links import as nodes without subscription downloads; normal mode needs no back',async()=>{
  const dataDir=await mkdtemp(join(tmpdir(),'clash-duo-import-'));let service,downloads=0,route;
  const runtime={recover:async()=>{},disconnect:async()=>{},status:async()=>({connected:false,systemProxy:'OFF'}),connect:async(config,front,exit,options)=>{route={config,front,exit,options};return{connected:true};}};
  try{
    service=await createNativeService({dataDir,runtime,fetcher:async()=>{downloads++;throw Error('Must not download a node URI');}});
    const call=async(path,payload)=>{const response=await fetch(`http://127.0.0.1:${service.port}${path}`,{method:'POST',headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},body:JSON.stringify(payload)});return {status:response.status,data:await response.json()};};
    for(const input of ['http://127.0.0.1:18081','socks5://127.0.0.1:18082','https://user:synthetic@127.0.0.1:18083']){
      const result=await call('/item/add',{role:'back',input});assert.equal(result.status,200);assert.equal(result.data.item.nodes.length,1);assert.equal(result.data.item.kind,'uri');
    }
    const front=await call('/item/add',{role:'front',input:'http://127.0.0.1:18084'});assert.equal(front.status,200);assert.equal(downloads,0);
    await call('/item/select',{id:front.data.item.id,name:front.data.item.nodes[0].name});await call('/preferences',{routeType:'normal'});
    assert.equal((await call('/connect',{catalog:true})).status,200);assert.ok(route.config.proxies.every(node=>!node['dialer-proxy']));
  }finally{if(service)await new Promise(done=>service.server.close(done));await rm(dataDir,{recursive:true,force:true});}
});
