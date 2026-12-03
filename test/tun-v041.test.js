import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,connect} from 'node:net';
import {createHash} from 'node:crypto';
import {CoreManager,coreListenerReady} from '../src/core-manager.js';
import {TunBroker, TUN_CORE_SHA256} from '../src/tun-broker.js';
import {access,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {createNativeService} from '../src/native-service.js';
test('ordinary startup with saved TUN neither installs, elevates nor connects',async()=>{
 const root=resolve('dist'),directory=await mkdtemp(join(root,'.v041-saved-tun-'));let installs=0,connects=0;await writeFile(join(directory,'preferences.json'),JSON.stringify({network:'tun',routeType:'normal'}));const runtime={recover:async()=>{},status:async()=>({connected:false,systemProxy:'OFF'}),connect:async()=>{connects++;},tunBroker:{status:async()=>({installed:false}),install:async()=>{installs++;throw Error('Must never run at startup');}}};const service=await createNativeService({dataDir:directory,runtime});try{const result=await fetch(`http://127.0.0.1:${service.port}/state`,{headers:{'X-Lian-Token':service.token}});const state=await result.json();assert.equal(state.preferences.network,'tun');assert.equal(state.connected,false);assert.equal(installs,0);assert.equal(connects,0);}finally{await new Promise(done=>service.server.close(done));if(!resolve(directory).startsWith(root+sep))throw Error('Unsafe fixture');await rm(directory,{recursive:true,force:true});}
});
test('TUN proxy delay uses restricted broker with signal; GLOBAL preflight uses exact readable route',async()=>{
 const manager=new CoreManager('.','.unused');manager.child={exitCode:null};manager.secret='not-the-privileged-secret';manager.network='tun';const calls=[];manager.tunBroker={controller:async(method,path,body,signal)=>{calls.push({method,path,signal});return path.includes('/delay?')?{delay:23}:{now:'different-exit'};}};
 const abort=new AbortController();assert.equal((await manager.checkProxy('Front node',abort.signal)).delay,23);assert.equal(calls[0].signal,abort.signal);assert.match(calls[0].path,/^\/proxies\/Front%20node\/delay\?/);manager.mode='global';manager.exitName='selected-exit';await assert.rejects(manager.checkChainDelay(abort.signal));assert.equal(calls[1].path,'/proxies/GLOBAL');abort.abort();await assert.rejects(manager.controller('GET','/rules',undefined,abort.signal));
});
test('a timed-out IPC channel is destroyed; delayed response cannot satisfy next request',async()=>{
 let connections=0,received=0;const server=createServer(socket=>{connections++;socket.on('error',()=>{});socket.on('data',()=>{received++;setTimeout(()=>{if(!socket.destroyed)socket.write('{"ok":true,"data":"late old reply"}\n');},80);});});await new Promise(done=>server.listen(0,'127.0.0.1',done));const socket=connect(server.address().port,'127.0.0.1');await new Promise(done=>socket.once('connect',done));const broker=new TunBroker('.','.',{requestTimeout:15});try{await assert.rejects(broker.request(socket,{action:'status'}),/timed out/);assert.equal(socket.destroyed,true);await assert.rejects(broker.request(socket,{action:'logs'}),/closed/);assert.equal(connections,1);assert.equal(received,1);}finally{socket.destroy();await new Promise(done=>server.close(done));}
});

test('packed TUN installation prepares the pinned core beside the signed helper on demand', async () => {
 const dir = await mkdtemp(join(resolve('dist'), '.tun-staging-'));
 try {
  const target = join(dir, 'mihomo.exe');
  const bundledCorePath = resolve('third_party/mihomo/mihomo.exe');
  const broker = new TunBroker(dir, join(dir, 'ProxySettings.exe'), {bundledCorePath});
  await assert.rejects(access(target), {code:'ENOENT'});
  await broker.prepareCore();
  assert.equal(createHash('sha256').update(await readFile(target)).digest('hex'), TUN_CORE_SHA256);
  await broker.prepareCore();
  const incorrect = new TunBroker(dir, join(dir, 'other', 'ProxySettings.exe'), {
   bundledCorePath:join(dir, 'missing.exe'),
  });
  await assert.rejects(incorrect.prepareCore(), /missing or invalid/);
  const existing = await mkdtemp(join(dir, 'existing-'));
  const existingCore = join(existing, 'mihomo.exe');
  await writeFile(existingCore, 'unrelated core');
  await assert.rejects(new TunBroker(existing, join(existing, 'ProxySettings.exe'), {bundledCorePath}).prepareCore(), /different Mihomo/);
  assert.equal(await readFile(existingCore, 'utf8'), 'unrelated core');
 } finally {
  await rm(dir, {recursive:true,force:true});
 }
});

test('TUN readiness accepts the broker configuration shape and checks the actual controller', async () => {
 const calls=[];
 const ready=await coreListenerReady('tun',async path=>{
  calls.push(path);
  return path==='/configs'?{tun:{enable:true}}:{version:'v1.19.33'};
 });
 assert.equal(ready,true);
 assert.deepEqual(calls,['/configs','/version']);
 assert.equal(await coreListenerReady('tun',async path=>path==='/configs'?{tun:{enable:true}}:null),false);
 assert.equal(await coreListenerReady('tun',async ()=>({tun:{enable:false}})),false);
 assert.equal(await coreListenerReady('system',async ()=>({'mixed-port':17890})),true);
 assert.equal(await coreListenerReady('system',async ()=>({tun:{enable:true}})),false);
});

test('uninstall requires a disconnected TUN and restores the system preference only on success', async () => {
 const root=resolve('dist');
 const directory=await mkdtemp(join(root,'.tun-removal-'));
 const path=join(directory,'preferences.json');
 let connected=true, cancelled=true, attempts=0;
 const runtime={
  recover:async()=>{},status:async()=>({connected}),
  tunBroker:{
   status:async()=>({installed:true}),
   uninstall:async()=>{
    attempts++;
    if(cancelled)throw new Error('Cancelled fixture');
    return {installed:false,running:false};
   },
  },
 };
 let service;
 try {
  await writeFile(path,JSON.stringify({network:'tun',routeType:'normal'}));
  service=await createNativeService({dataDir:directory,runtime});
  const headers={'X-Lian-Token':service.token,'Content-Type':'application/json'};
  const url='http://127.0.0.1:'+service.port+'/tun/uninstall';
  const remove=()=>fetch(url,{method:'POST',headers,body:'{}'});
  const network=async()=>JSON.parse(await readFile(path,'utf8')).network;
  assert.equal((await remove()).status,400);
  assert.equal(attempts,0);
  connected=false;
  assert.ok((await remove()).status>=400);
  assert.equal(await network(),'tun');
  cancelled=false;
  const response=await remove();
  assert.equal(response.status,200);
  assert.equal((await response.json()).installed,false);
  assert.equal(await network(),'system');
 } finally {
  if(service)await new Promise(done=>service.server.close(done));
  if(!resolve(directory).startsWith(root+sep))throw Error('Unsafe fixture');
  await rm(directory,{recursive:true,force:true});
 }
});
