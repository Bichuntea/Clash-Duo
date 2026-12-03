import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile,writeFile } from 'node:fs/promises';
import { resolve,join,sep } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import YAML from 'yaml';
import { createNativeService } from '../src/native-service.js';
import { ConfigError } from '../src/errors.js';
import { CoreManager,prepareCoreConfig } from '../src/core-manager.js';
import { DEFAULT_PREFERENCES,manualProxy,compareVersions,checkUpdate,delayRounds,parseDns } from '../src/client-features.js';

test('software update starts from 1.0.0 and ignores an older release',async()=>{
 const result=await checkUpdate('software','https://updates.example.test/manifest.json',{
  fetchJson:async()=>({version:'0.9.9'}),
 });
 assert.equal(result.currentVersion,'1.0.0');
 assert.equal(result.remoteVersion,'0.9.9');
 assert.equal(result.result,'up-to-date');
});

test('core update handles a forbidden GitHub API by checking the official stable release redirect',async()=>{
 const options={currentVersion:'1.19.33',fetchJson:async()=>{throw Error('HTTP 403');},
  fetchCoreReleaseLocation:async url=>{
   assert.equal(url,'https://github.com/MetaCubeX/mihomo/releases/latest');
   return '/MetaCubeX/mihomo/releases/tag/v1.19.34';
  }};
 const available=await checkUpdate('core','',options);
 assert.equal(available.result,'update-available');
 assert.equal(available.remoteVersion,'v1.19.34');
 assert.equal(available.source,'https://github.com/MetaCubeX/mihomo/releases/latest');
 const invalid=await checkUpdate('core','',{...options,
  fetchCoreReleaseLocation:async()=> 'https://example.test/MetaCubeX/mihomo/releases/tag/v1.19.34'});
 assert.equal(invalid.result,'error');
 assert.match(invalid.message,/403/);
 assert.equal(invalid.remoteVersion,null);
});
const exec=promisify(execFile),root=resolve('.');
test('manual core update requires a previous offer and the system proxy mode',()=>fixture(async f=>{
 let installed;
 f.runtime.updateCore=async version=>{installed=version;return version.replace(/^v/,'');};
 assert.equal((await f.call('/updates/install-core',{version:'v1.99.0'})).status,400);
 const offer=(await f.call('/updates/check',{kind:'core'})).data;
 assert.equal(offer.result,'update-available');
 assert.equal((await f.call('/preferences',{network:'tun'})).status,200);
 assert.equal((await f.call('/updates/install-core',{version:offer.remoteVersion})).status,400);
 assert.equal(installed,undefined);
 assert.equal((await f.call('/preferences',{network:'system'})).status,200);
 const updated=await f.call('/updates/install-core',{version:offer.remoteVersion});
 assert.equal(updated.status,200);
 assert.equal(updated.data.result,'installed');
 assert.equal(installed,offer.remoteVersion);
}));
async function fixture(action){const dir=await mkdtemp(join(root,'dist','.v04-api-'));let active=false,disconnects=0,proxyReads=0,lastPrepared,sequence=[],long=false,started,signalAborted=false,fetchFail=false,proxyReply=null;const urls=[];const runtime={recover:async()=>{},status:async()=>({connected:active,systemProxy:active?'OURS':'OFF',frontName:'front',exitName:'exit'}),disconnect:async()=>{disconnects++;active=false;return{connected:false};},connect:async(config,front,exit,options)=>{lastPrepared=prepareCoreConfig(config,'synthetic',exit,options.network,options.networkOptions);active=true;return{connected:true};},setMode:async()=>({connected:active}),checkProxy:async()=>({available:true,delay:25}),checkChainDelay:async()=>({available:true,delay:50}),exitInfo:async()=>{proxyReads++;if(proxyReply)return proxyReply();if(fetchFail)throw new ConfigError('所选链路出口查询失败');return{ip:'198.51.100.8',checkedAt:new Date().toISOString()};},readLogs:()=>({entries:[]})};let directReads=0;const service=await createNativeService({dataDir:dir,runtime,directIp:async()=>{directReads++;if(fetchFail)throw new ConfigError('本机出口查询失败：模拟联网失败');return {ip:'203.0.113.9',scope:'local',scopeLabel:'本机出口 · 未连接',checkedAt:new Date().toISOString()};},fetchJson:async url=>{urls.push(url);if(fetchFail)throw new Error('Request timed out');return url.includes('api.github.com')?{tag_name:'v1.99.0'}:{version:'1.1.0'};},diagnose:async({signal})=>{started?.();if(long){await new Promise(done=>{if(signal.aborted)done();else signal.addEventListener('abort',done,{once:true});});signalAborted=signal.aborted;return {available:false,delay:null};}const value=sequence.length?sequence.shift():20;return {available:value!==null,delay:value};}});
const requestFetch=fetch;const call=async(path,payload)=>{const r=await requestFetch(`http://127.0.0.1:${service.port}${path}`,{method:payload===undefined?'GET':'POST',headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});return{status:r.status,data:await r.json()};};try{await action({service,dir,runtime,call,get active(){return active;},set active(v){active=v;},get disconnects(){return disconnects;},get lastPrepared(){return lastPrepared;},get directReads(){return directReads;},get proxyReads(){return proxyReads;},urls,set sequence(v){sequence=v;},set long(v){long=v;},set started(v){started=v;},get signalAborted(){return signalAborted;},set fetchFail(v){fetchFail=v;},set proxyReply(v){proxyReply=v;}});}finally{service.cancelChecks();await new Promise(done=>service.server.close(done));if(!resolve(dir).startsWith(join(root,'dist')+sep))throw Error('Unsafe fixture path');await rm(dir,{recursive:true,force:true});}}
async function selectFront(f){const result=await f.call('/item/manual',{role:'front',protocol:'socks5',name:'Local fixture',host:'127.0.0.1',port:1080});assert.equal(result.status,200);await f.call('/item/select',{id:result.data.item.id,name:'Local fixture'});await f.call('/preferences',{routeType:'normal'});return result.data.item.id;}
test('rule edits preserve source rules, apply on reconnect and target the selected exit',()=>fixture(async f=>{
 const source={
  proxies:[{name:'Front',type:'socks5',server:'127.0.0.1',port:1080}],
  rules:['DOMAIN,duplicate.example,DIRECT','DOMAIN,duplicate.example,DIRECT','MATCH,Front'],
 };
 const added=await f.call('/item/add',{role:'front',input:YAML.stringify(source),label:'Rule fixture'});
 assert.equal(added.status,200);
 const id=added.data.item.id;
 assert.equal((await f.call('/item/select',{id,name:'Front'})).status,200);
 await f.call('/preferences',{routeType:'normal'});
 const editor=async()=> (await f.call('/rules',{})).data.editor;
 const before=await editor();
 assert.equal(before.entries.length,3);
 assert.notEqual(before.entries[0].id,before.entries[1].id);
 assert.equal((await f.call('/connect',{catalog:true})).status,200);
 const live=f.lastPrepared.rules.slice();
 const add=(revision,type,match,target)=>f.call('/rules/add',{revision,type,match,target});
 assert.equal((await add(before.revision,'IP-CIDR','192.0.2.0/33','DIRECT')).status,400);
 assert.equal((await add(before.revision,'DOMAIN-SUFFIX','new.example','PROXY')).status,200);
 const afterAdd=await editor();
 assert.equal(afterAdd.entries[0].target,'PROXY');
 assert.equal((await add(before.revision,'DOMAIN','stale.example','DIRECT')).status,400);
 assert.equal((await f.call('/rules/remove',{revision:afterAdd.revision,ruleId:before.entries[0].id})).status,200);
 assert.deepEqual((await editor()).entries.map(row=>row.payload),['new.example','duplicate.example','—']);
 assert.deepEqual(f.lastPrepared.rules,live);
 assert.equal(f.active,true);
 assert.equal((await f.call('/item/refresh',{id})).status,200);
 const [saved]=JSON.parse(await readFile(join(f.dir,'subscriptions.json'),'utf8')).items;
 assert.deepEqual(YAML.parse(saved.yaml).rules,source.rules);
 assert.equal(saved.ruleEdits.removed.length,1);
 await f.call('/disconnect',{});
 assert.equal((await f.call('/connect',{catalog:true})).status,200);
 const exitName=f.lastPrepared.rules.at(-1).split(',').at(-1);
 assert.deepEqual(f.lastPrepared.rules,[
  ...live.slice(0,-source.rules.length),
  'DOMAIN-SUFFIX,new.example,'+exitName,'DOMAIN,duplicate.example,DIRECT','MATCH,'+exitName,
 ]);
 const file=join(f.dir,'edited-rules.yaml');
 await writeFile(file,YAML.stringify(f.lastPrepared));
 await exec(join(root,'third_party','mihomo','mihomo.exe'),['-t','-f',file,'-d',f.dir],{windowsHide:true,timeout:15000});
}));
test('manual HTTP/SOCKS auth and IPv6 persist privately; summaries never expose credentials',()=>fixture(async f=>{const secret='SYNTHETIC_NOT_A_REAL_PASSWORD',user='synthetic-user';for(const protocol of ['http','socks5']){const result=await f.call('/item/manual',{role:'front',protocol,name:'Example '+protocol,host:protocol==='http'?'[::1]':'proxy.example.test',port:1080,username:user,password:secret});assert.equal(result.status,200);const summary=JSON.stringify(result.data);assert.equal(summary.includes(secret),false);assert.equal(summary.includes(user),false);}const saved=await readFile(join(f.dir,'subscriptions.json'),'utf8');assert.ok(saved.includes(secret));const state=JSON.stringify((await f.call('/state')).data);assert.equal(state.includes(secret),false);assert.equal((await f.call('/item/manual',{role:'back',protocol:'http',host:'::1',port:8080,username:'',password:''})).status,200);assert.equal((await f.call('/item/manual',{role:'back',protocol:'socks5',host:'localhost',port:8081,username:'named-empty-password',password:''})).status,200);}));
test('manual input rejects invalid host/port/auth before saving a candidate',()=>fixture(async f=>{for(const patch of [{host:'https://bad/path'},{port:0},{port:65536},{username:'',password:'fake'},{protocol:'ftp'},{host:'bad host'}])assert.equal((await f.call('/item/manual',{role:'front',protocol:'http',host:'localhost',port:8080,...patch})).status,400);assert.equal((await f.call('/state')).data.items.length,0);}));
test('language/rounds/source preferences preserve connection; DNS/IPv6 disconnect once and generate safe core config',()=>fixture(async f=>{await selectFront(f);f.active=true;const before=f.disconnects;for(const patch of [{language:'en'},{delayRounds:5},{updateManifestUrl:'https://updates.example.test/manifest.json'}])assert.equal((await f.call('/preferences',patch)).status,200);assert.equal(f.disconnects,before);assert.equal(f.active,true);assert.equal((await f.call('/preferences',{dnsYaml:'listen: 0.0.0.0:53',dnsOverride:true})).status,400);assert.equal(f.disconnects,before);const changed=await f.call('/preferences',{dnsYaml:'enable: true\nnameserver: [https://1.1.1.1/dns-query]',dnsOverride:true,ipv6:true});assert.equal(changed.data.reconnectRequired,true);assert.equal(f.disconnects,before+1);assert.equal(f.active,false);assert.equal((await f.call('/connect',{catalog:true})).status,200);assert.equal(f.lastPrepared.ipv6,true);assert.equal(f.lastPrepared.dns.ipv6,true);assert.deepEqual(f.lastPrepared.dns.nameserver,['https://1.1.1.1/dns-query']);assert.equal(f.lastPrepared['allow-lan'],false);assert.equal(f.lastPrepared['external-controller'],'127.0.0.1:17891');assert.equal(f.lastPrepared.dns.listen,undefined);assert.equal(JSON.parse(await readFile(join(f.dir,'preferences.json'),'utf8')).language,'en');}));
test('DNS disabled keeps subscription DNS; IPv6 maps top-level and DNS; generated config passes actual Mihomo validation',()=>fixture(async f=>{const source={proxies:[{name:'Local',type:'socks5',server:'127.0.0.1',port:1080}],rules:['MATCH,Local'],dns:{enable:true,nameserver:['https://dns.google/dns-query'],listen:'0.0.0.0:53'},'external-controller':'0.0.0.0:9090','allow-lan':true};const config=prepareCoreConfig(source,'synthetic','Local','system',{...DEFAULT_PREFERENCES,ipv6:false,dnsOverride:false});assert.deepEqual(config.dns.nameserver,source.dns.nameserver);assert.equal(config.dns.ipv6,false);assert.equal(config.ipv6,false);assert.equal(config.dns.listen,undefined);assert.throws(()=>parseDns('enable: true\nexternal-controller: x'));const file=join(f.dir,'validate.yaml');await writeFile(file,YAML.stringify(config));await exec(join(root,'third_party','mihomo','mihomo.exe'),['-t','-f',file,'-d',f.dir],{windowsHide:true,timeout:15000});}));
test('IP uses direct local query only while disconnected, never falls back from selected software route',()=>fixture(async f=>{let result=await f.call('/ip',{});assert.equal(result.data.scope,'local');assert.equal(f.directReads,1);assert.equal(f.proxyReads,0);await selectFront(f);await f.call('/connect',{catalog:true});result=await f.call('/ip',{});assert.equal(result.data.scope,'proxy');assert.equal(f.directReads,1);assert.equal(f.proxyReads,1);await f.call('/mode',{mode:'direct'});result=await f.call('/ip',{});assert.equal(result.data.scope,'software-direct');assert.equal(f.proxyReads,2);f.fetchFail=true;assert.equal((await f.call('/ip',{})).status,400);assert.equal(f.directReads,1);await f.call('/disconnect',{});assert.equal((await f.call('/ip',{})).status,400);}));
test('update endpoints perform official core lookup and compare the default and custom software sources',()=>fixture(async f=>{let result=(await f.call('/updates/check',{kind:'software'})).data;assert.equal(result.result,'update-available');assert.equal(result.remoteVersion,'1.1.0');assert.deepEqual(f.urls,['https://raw.githubusercontent.com/Bichuntea/Clash-Duo/main/latest.json']);assert.equal((await f.call('/preferences',{updateManifestUrl:'http://untrusted.example/manifest'})).status,400);await f.call('/preferences',{updateManifestUrl:'https://updates.example.test/manifest.json'});result=(await f.call('/updates/check',{kind:'software'})).data;assert.equal(result.result,'update-available');assert.equal(result.currentVersion,'1.0.0');assert.equal(result.remoteVersion,'1.1.0');result=(await f.call('/updates/check',{kind:'core'})).data;assert.equal(result.result,'update-available');assert.equal(f.urls.at(-1),'https://api.github.com/repos/MetaCubeX/mihomo/releases/latest');assert.ok(Date.parse(result.checkedAt));f.fetchFail=true;result=(await f.call('/updates/check',{kind:'core'})).data;assert.equal(result.result,'error');assert.equal(result.remoteVersion,null);assert.equal((await f.call('/state')).data.updates.core.result,'error');}));
test('latency defaults to one attempt; settings control arithmetic mean and partial/all failure',()=>fixture(async f=>{const id=await selectFront(f);f.sequence=[11,20];let result=(await f.call('/check',{kind:'front',id,rounds:10})).data;assert.equal(result.requestedRounds,1);assert.equal(result.delay,11);assert.equal(result.median,undefined);await f.call('/preferences',{delayRounds:3});f.sequence=[10,20,90];result=(await f.call('/check',{kind:'front',id})).data;assert.equal(result.delay,40);await f.call('/preferences',{delayRounds:2});f.sequence=[null,29];result=(await f.call('/check',{kind:'front',id})).data;assert.equal(result.delay,29);assert.equal(result.successfulRounds,1);assert.equal(result.failedRounds,1);f.sequence=[null,null];result=(await f.call('/check',{kind:'front',id})).data;assert.equal(result.available,false);assert.equal(result.delay,null);await f.call('/preferences',{delayRounds:10});f.sequence=Array.from({length:10},(_,i)=>i+1);result=(await f.call('/check',{kind:'front',id,rounds:1})).data;assert.equal(result.requestedRounds,10);assert.equal(result.rounds.length,10);assert.equal(result.delay,5.5);for(const delayRounds of [0,-1,11,2.5,'2',null])assert.equal((await f.call('/preferences',{delayRounds})).status,400);}));
test('latency cancellation is scoped by job ID; duplicate IDs are blocked',()=>fixture(async f=>{const id=await selectFront(f);f.long=true;let ready;const started=new Promise(done=>ready=done);f.started=ready;const pending=f.call('/check',{kind:'front',id,operationId:'cancel-fixture'});await started;assert.equal((await f.call('/check',{kind:'front',id,operationId:'cancel-fixture'})).status,400);assert.equal((await f.call('/checks/cancel',{operationId:'cancel-fixture'})).data.cancelled,true);const result=(await pending).data;assert.equal(result.cancelled,true);assert.equal(result.completedRounds,0);assert.equal(f.signalAborted,true);f.long=false;f.started=null;assert.equal((await f.call('/check',{kind:'front',id,rounds:1})).data.completedRounds,1);}));
test('version comparisons distinguish prerelease/stable and reject fabricated invalid version strings',()=>{assert.equal(compareVersions('v0.4.1','0.4.0'),1);assert.equal(compareVersions('0.4.0','0.4.0-beta'),1);assert.equal(compareVersions('0.3.9','0.4.0'),-1);assert.throws(()=>compareVersions('latest','0.4.0'));assert.equal(manualProxy({protocol:'http',host:'::1',port:80}).server,'::1');});
test('TUN installation cancellation changes neither preferences nor a live connection',()=>fixture(async f=>{await selectFront(f);f.active=true;let installed=0;f.runtime.tunBroker={status:async()=>({installed:false}),install:async()=>{installed++;throw new ConfigError('TUN installation cancelled; connection and settings were not changed.');}};const before=(await f.call('/state')).data;const disconnects=f.disconnects;assert.equal((await f.call('/tun/status',{})).data.installed,false);assert.equal(installed,0);assert.equal((await f.call('/tun/install',{})).status,400);const after=(await f.call('/state')).data;assert.deepEqual(after.preferences,before.preferences);assert.equal(after.connected,true);assert.equal(f.disconnects,disconnects);assert.equal(installed,1);}));
test('connected ordinary node checks keep using the independent diagnostic runner',()=>fixture(async f=>{
 const id=await selectFront(f);
 f.runtime.checkProxy=async()=>assert.fail('must never use the active controller for a standalone node');
 f.sequence=[27,27];
 const disconnected=(await f.call('/check',{kind:'front',id})).data;
 f.active=true;
 const connected=(await f.call('/check',{kind:'front',id})).data;
 assert.equal(disconnected.delay,27);
 assert.equal(connected.delay,27);
}));
test('changing test count applies to the next job, not the in-flight sampling count',()=>fixture(async f=>{await selectFront(f);await f.call('/preferences',{routeType:'chain'});f.active=true;let release,started,calls=0;const ready=new Promise(done=>started=done);f.runtime.checkChainDelay=async()=>{if(calls++)return{available:true,delay:20};started();return new Promise(done=>release=done);};const pending=f.call('/check',{kind:'chain'});await ready;await f.call('/preferences',{delayRounds:3});release({available:true,delay:10});const result=await pending;assert.equal(result.status,200);assert.equal(result.data.requestedRounds,1);assert.equal(result.data.delay,10);assert.equal((await f.call('/check',{kind:'chain'})).data.requestedRounds,3);}));
test('editing an inactive DNS draft does not disconnect; enabling the effective override does',()=>fixture(async f=>{await selectFront(f);await f.call('/connect',{catalog:true});const before=f.disconnects;const result=await f.call('/preferences',{dnsOverride:false,dnsYaml:'enable: true\nnameserver: [https://dns.google/dns-query]'});assert.equal(result.status,200);assert.equal(result.data.reconnectRequired,false);assert.equal(f.disconnects,before);assert.equal(f.active,true);assert.equal((await f.call('/preferences',{dnsOverride:true})).data.reconnectRequired,true);assert.equal(f.disconnects,before+1);}));
test('IP response from an old connection generation is rejected even if both sessions are proxy exits',()=>fixture(async f=>{await selectFront(f);await f.call('/connect',{catalog:true});let release,started;const ready=new Promise(done=>started=done);f.proxyReply=()=>{started();return new Promise(done=>release=done);};const pending=f.call('/ip',{});await ready;const old=(await f.call('/state')).data.connectionGeneration;await f.call('/disconnect',{});await f.call('/connect',{catalog:true});release({ip:'198.51.100.1',checkedAt:new Date().toISOString()});const stale=await pending;assert.equal(stale.status,409);assert.equal(stale.data.code,'EXIT_STATE_CHANGED');assert.equal(stale.data.ip,undefined);f.proxyReply=null;const current=await f.call('/ip',{});assert.equal(current.status,200);assert.ok(current.data.connectionGeneration>old);}));
test('cancellation interrupts connected chain preflight /rules and GLOBAL requests and frees the job slot',()=>fixture(async f=>{await selectFront(f);await f.call('/preferences',{routeType:'chain'});f.active=true;const original=globalThis.fetch;try{for(const mode of ['rule','global']){await f.call('/mode',{mode});const manager=new CoreManager(root,f.dir);manager.child={exitCode:null};manager.secret='synthetic';manager.mode=mode;manager.exitName='exit';let entered,aborted=false;const ready=new Promise(done=>entered=done);globalThis.fetch=async(url,{signal})=>{entered();return new Promise((done,reject)=>{signal.addEventListener('abort',()=>{aborted=true;reject(signal.reason);},{once:true});});};f.runtime.checkChainDelay=signal=>manager.checkChainDelay(signal);const check=f.call('/check',{kind:'chain',operationId:'preflight-'+mode});await ready;const start=Date.now();await f.call('/checks/cancel',{operationId:'preflight-'+mode});assert.equal((await check).data.cancelled,true);assert.equal(aborted,true);assert.ok(Date.now()-start<500);globalThis.fetch=original;f.runtime.checkChainDelay=async()=>({available:true,delay:20});assert.equal((await f.call('/check',{kind:'chain',rounds:1})).data.delay,20);}}finally{globalThis.fetch=original;}}));

test('independent diagnostics can overlap and cancelling one leaves the other running',()=>fixture(async f=>{
 const id=await selectFront(f);
 let startFirst,startSecond;
 const firstReady=new Promise(done=>startFirst=done);
 const secondReady=new Promise(done=>startSecond=done);
 f.long=true;
 f.started=startFirst;
 const first=f.call('/check',{kind:'front',id,operationId:'job-one'});
 await firstReady;
 f.started=startSecond;
 let secondDone=false;
 const second=f.call('/check',{kind:'front',id,operationId:'job-two'}).then(result=>{secondDone=true;return result;});
 await secondReady;
 assert.equal((await f.call('/checks/cancel',{operationId:'job-one'})).data.cancelled,true);
 assert.equal((await first).data.cancelled,true);
 assert.equal(secondDone,false);
 assert.equal((await f.call('/checks/cancel',{operationId:'job-two'})).data.cancelled,true);
 assert.equal((await second).data.cancelled,true);
}));
