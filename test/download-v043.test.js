import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {gzipSync} from 'node:zlib';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fetchSubscription} from '../src/back-input.js';
import {nativeSubscriptionFetcher} from '../src/subscription-download.js';
import {materializeProviders} from '../src/product-routing.js';
import {createNativeService} from '../src/native-service.js';

test('real unprivileged download helper: explicit UA, gzip limit, redirect and provider headers',async()=>{
 const yaml='proxies:\n - {name: fixture, type: socks5, server: 127.0.0.1, port: 1080}\n';const seen=[];
 const server=http.createServer((req,res)=>{seen.push({url:req.url,ua:req.headers['user-agent'],auth:req.headers.authorization});if(req.url==='/headers'){res.writeHead(200,{'X-Large':'x'.repeat(20000)});res.end();}else if(req.url==='/huge403'){res.writeHead(403);const timer=setInterval(()=>res.write('x'.repeat(16384)),2);res.on('close',()=>clearInterval(timer));}else if(req.url==='/redirect'){res.writeHead(302,{Location:'/gzip'});res.end();}else if(req.url==='/huge'){res.setHeader('Content-Encoding','gzip');res.end(gzipSync('x'.repeat(2*1024*1024+1)));}else if(req.url==='/provider'&&req.headers.authorization!=='Bearer fixture'){res.writeHead(403);res.end();}else if(req.url==='/ua'&&req.headers['user-agent']!=='fixture-UA'){res.writeHead(403);res.end('private diagnostic body');}else{res.setHeader('Content-Encoding','gzip');res.end(gzipSync(yaml));}});
 await new Promise(done=>server.listen(0,'127.0.0.1',done));const base=`http://127.0.0.1:${server.address().port}`,fetcher=nativeSubscriptionFetcher(resolve('native/bin/0.4.3'),'direct');
 try{await assert.rejects(fetchSubscription(base+'/headers',fetcher));await assert.rejects(fetchSubscription(base+'/huge403',fetcher),error=>error.code==='SUBSCRIPTION_HTTP_403');await assert.rejects(fetchSubscription(base+'/ua',fetcher),error=>error.code==='SUBSCRIPTION_HTTP_403'&&!error.message.includes(base));fetcher.userAgent='fixture-UA';assert.equal(await fetchSubscription(base+'/ua',fetcher),yaml);assert.equal(await fetchSubscription(base+'/redirect',fetcher),yaml);await assert.rejects(fetchSubscription(base+'/huge',fetcher),/2 MiB/);
  const result=await materializeProviders({'proxy-providers':{p:{url:base+'/provider',header:{Authorization:['Bearer fixture'],'user-agent':['provider-UA']},proxy:'DIRECT'}},'proxy-groups':[{name:'g',type:'select',use:['p']}]},fetcher);assert.equal(result.proxies.length,1);assert.equal(seen.at(-1).ua,'provider-UA');assert.equal(seen.at(-1).auth,'Bearer fixture');await assert.rejects(materializeProviders({'proxy-providers':{p:{url:base+'/provider',proxy:'some-group'}}},fetcher),/代理路由/);assert.equal(seen.filter(x=>x.url==='/ua').length,2);
 }finally{await new Promise(done=>server.close(done));}
});

test('cross-origin redirects strip private headers and rejection bodies are cancelled once',async()=>{
 const calls=[];let cancels=0;const fetcher=async(url,init)=>{calls.push({url:String(url),headers:init.headers});return calls.length===1?new Response(null,{status:302,headers:{Location:'https://second.invalid/result'}}):new Response(new ReadableStream({cancel(){cancels++;}}),{status:403});};
 await assert.rejects(fetchSubscription('https://first.invalid/?token=fixture',fetcher,{headers:{Authorization:'Bearer fixture',Cookie:'fixture=1','X-Key':'fixture'}}),error=>error.code==='SUBSCRIPTION_HTTP_403');assert.equal(calls.length,2);assert.deepEqual(Object.keys(calls[1].headers).sort(),['Accept','User-Agent']);assert.equal(cancels,1);
});

test('software helper forces loopback through its proxy and never falls back when proxy is unavailable',async t=>{
 let direct=0,proxied=0;const yaml='proxies:\n - {name: fixture, type: socks5, server: 127.0.0.1, port: 1}\n';const target=http.createServer((req,res)=>{direct++;res.end(yaml);});const proxy=http.createServer((req,res)=>{proxied++;if(req.url.endsWith('/early')){res.writeEarlyHints({link:'</fixture.css>; rel=preload'});res.writeHead(200);res.end(yaml);}else if(req.url.endsWith('/huge')){res.writeHead(200,{'Content-Encoding':'gzip'});res.write(gzipSync('x'.repeat(2*1024*1024+1)));res.end();}else if(req.url.endsWith('/chunked')){res.writeHead(200);res.write('x'.repeat(2*1024*1024+1));res.end();}else if(req.url.endsWith('/headers')){res.writeHead(200,{'X-Huge':'x'.repeat(20000)});res.end();}else res.end(yaml);});await new Promise(done=>target.listen(0,'127.0.0.1',done));let listening=false;
 try{try{await new Promise((done,fail)=>{proxy.once('error',fail);proxy.listen(17890,'127.0.0.1',done);});listening=true;}catch(error){if(error.code==='EADDRINUSE'){t.skip('17890 is occupied; no existing process touched');return;}throw error;}const url=`http://127.0.0.1:${target.address().port}/sub`,fetcher=nativeSubscriptionFetcher(resolve('native/bin/0.4.3'),'software');assert.equal(await fetchSubscription(url,fetcher),yaml);assert.equal(proxied,1);assert.equal(direct,0);for(const path of ['/huge','/chunked'])await assert.rejects(fetchSubscription(url+path,fetcher),/2 MiB/);await assert.rejects(fetchSubscription(url+'/headers',fetcher),/16 KiB/);assert.equal(await fetchSubscription(url+'/early',fetcher),yaml);assert.equal(proxied,5);assert.equal(direct,0);await new Promise(done=>proxy.close(done));listening=false;await assert.rejects(fetchSubscription(url,fetcher));assert.equal(direct,0);
 }finally{if(listening)await new Promise(done=>proxy.close(done));await new Promise(done=>target.close(done));}
});

test('failed imports create no subscription and failed refreshes preserve the last successful copy',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'duo-043-download-'));
 const catalogPath=join(dir,'subscriptions.json');
 const yaml='proxies:\n - {name: fixture, type: socks5, server: 127.0.0.1, port: 1080}\n';
 let requests=0, failDownload=true, service;
 const fetcher=async()=>{requests++;return failDownload?new Response(null,{status:403}):new Response(yaml);};
 const runtime={recover:async()=>{},status:async()=>({connected:false})};
 const call=async(path,input,token=service.token)=>{
  const response=await fetch(`http://127.0.0.1:${service.port}${path}`,{
   method:'POST',headers:{'X-Lian-Token':token,'Content-Type':'application/json'},body:JSON.stringify(input),
  });
  return {status:response.status,body:await response.json()};
 };
 const input={role:'front',input:'https://fixture.invalid/sub?token=private-key',
  downloadOptions:{downloadMode:'direct',userAgent:'custom',customUserAgent:'fixture-UA'}};
 try{
  service=await createNativeService({dataDir:dir,runtime,fetcher});
  for(const role of ['front','back']){
   const failed=await call('/item/add',{...input,role});
   assert.equal(failed.status,400);
   assert.equal(failed.body.code,'SUBSCRIPTION_HTTP_403');
   assert.ok(!JSON.stringify(failed.body).includes('private-key'));
  }
  assert.deepEqual((await call('/catalog',{})).body.items,[]);
  await assert.rejects(readFile(catalogPath,'utf8'),{code:'ENOENT'});
  failDownload=false;
  const added=await call('/item/add',input);
  assert.equal(added.status,200);
  const {id,nodes,updatedAt}=added.body.item;
  const saved=await readFile(catalogPath,'utf8');
  assert.match(saved,/private-key/);
  assert.match(saved,/fixture-UA/);
  failDownload=true;
  const refresh=await call('/item/refresh',{id});
  assert.equal(refresh.status,400);
  assert.equal(refresh.body.code,'SUBSCRIPTION_HTTP_403');
  const [item]=(await call('/catalog',{})).body.items;
  assert.deepEqual(item.nodes,nodes);
  assert.equal(item.updatedAt,updatedAt);
  assert.equal(item.error,'');
  assert.equal(await readFile(catalogPath,'utf8'),saved);
  assert.equal((await call('/catalog',{},'wrong')).body.code,'LOCAL_SESSION_AUTH');
  await new Promise(done=>service.server.close(done));
  service=null;
  service=await createNativeService({dataDir:dir,runtime,fetcher});
  await call('/item/download-options',{id,downloadOptions:{downloadMode:'system',userAgent:'default'}});
  assert.equal(requests,4);
  assert.equal((await call('/item/download-options',{id})).body.downloadOptions.downloadMode,'system');
 }finally{
  if(service)await new Promise(done=>service.server.close(done));
  await rm(dir,{recursive:true,force:true});
 }
});
