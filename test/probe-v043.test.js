import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createServer as tcpServer} from 'node:net';
import {createSocket} from 'node:dgram';
import {resolve,join} from 'node:path';
import {mkdtemp,rm,access} from 'node:fs/promises';
import {networkInterfaces,tmpdir} from 'node:os';
import {ProbeSession,measureWarmRoute,minimalProbeConfig} from '../src/diagnostics.js';
import {createNativeService} from '../src/native-service.js';

test('minimal dependency closure drops automatic scheduling, full rules and Geo resources',()=>{
 const original={proxies:[{name:'front',type:'socks5',server:'127.0.0.1',port:1},{name:'exit',type:'http',server:'127.0.0.1',port:2,'dialer-proxy':'automatic'},{name:'unused',type:'http',server:'unused.invalid',port:3}],'proxy-groups':[{name:'automatic',type:'url-test',proxies:['front','unused'],url:'https://unwanted.invalid',interval:1}],'proxy-providers':{p:{}},'rule-providers':{r:{}},rules:['GEOIP,CN,DIRECT'],'unified-delay':true};
 assert.throws(()=>minimalProbeConfig(original,['exit']),/active member/);const {config}=minimalProbeConfig(original,['exit'],{choices:{automatic:{now:'front'}}});assert.deepEqual(config.proxies.map(n=>n.name),['front','exit']);assert.equal(config['proxy-groups'][0].type,'select');assert.deepEqual(config['proxy-groups'][0].proxies,['front']);assert.equal(config['proxy-groups'][0].url,undefined);assert.equal(config['rule-providers'],undefined);assert.equal(config['proxy-providers'],undefined);assert.equal(config['unified-delay'],false);assert.equal(config['geo-auto-update'],false);const back=minimalProbeConfig(original,['exit'],{independent:true}).config;assert.equal(back.proxies.length,1);assert.equal(back.proxies[0]['dialer-proxy'],undefined);assert.equal(original.proxies[1]['dialer-proxy'],'automatic');
});

test('TUN probes bind diagnostic nodes without changing the subscription and preserve configured DNS',()=>{
 const original={
  proxies:[{name:'test',type:'http',server:'node.example.test',port:8080}],
  dns:{enable:true,nameserver:['223.5.5.5'],'default-nameserver':['119.29.29.29'],
   'proxy-server-nameserver':['https://dns.example.test/dns-query#subscriptionProxy']},
 };
 const {config}=minimalProbeConfig(original,['test'],{interfaceName:'Fixture Ethernet'});
 assert.equal(config['interface-name'],'Fixture Ethernet');
 assert.equal(config.proxies[0]['interface-name'],'Fixture Ethernet');
 assert.equal(original.proxies[0]['interface-name'],undefined);
 assert.equal(config.dns.nameserver[0],'tcp://223.5.5.5');
 assert.equal(config.dns['default-nameserver'][0],'tcp://119.29.29.29');
 assert.ok(config.dns.nameserver.some(address=>address.startsWith('https://')));
 assert.deepEqual(config.dns['proxy-server-nameserver'],['https://dns.example.test/dns-query']);
 assert.deepEqual(minimalProbeConfig(original,['test']).config.dns.nameserver,['223.5.5.5']);
});

test('Mihomo can measure a hostname node when datagram DNS returns a wrong answer',async()=>{
 let tcpQueries=0,udpQueries=0,connects=0;
 function response(query,rejected) {
  let end=12;
  while(query[end])end+=query[end]+1;
  const type=query.readUInt16BE(end+1);
  const reply=Buffer.from(query.subarray(0,end+5));
  const found=!rejected&&type===1;
  reply.writeUInt16BE(rejected?0x8183:0x8180,2);
  reply.writeUInt16BE(Number(found),6);
  reply.writeUInt32BE(0,8);
  return found?Buffer.concat([reply,Buffer.from([0xc0,0x0c,0,1,0,1,0,0,0,30,0,4,127,0,0,1])]):reply;
 }
 const dnsTcp=tcpServer(socket=>{
  let pending=Buffer.alloc(0);
  socket.on('error',()=>{});
  socket.on('data',chunk=>{
   pending=Buffer.concat([pending,chunk]);
   if(pending.length<2||pending.length<pending.readUInt16BE(0)+2)return;
   const size=pending.readUInt16BE(0);
   const answer=response(pending.subarray(2,size+2),false);
   pending=pending.subarray(size+2);
   const length=Buffer.alloc(2);length.writeUInt16BE(answer.length);
   tcpQueries++;
   socket.end(Buffer.concat([length,answer]));
  });
 });
 const dnsUdp=createSocket('udp4');
 dnsUdp.on('message',(query,from)=>{
  udpQueries++;
  dnsUdp.send(response(query,true),from.port,from.address);
 });
 const proxy=http.createServer();
 proxy.on('connect',(req,socket)=>{
  connects++;
  socket.on('error',()=>{});
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  socket.once('data',()=>setTimeout(()=>socket.end('HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n'),40));
 });
 await new Promise(done=>dnsTcp.listen(0,'127.0.0.1',done));
 const resolverAddress='127.0.0.1:'+dnsTcp.address().port;
 await new Promise(done=>dnsUdp.bind(dnsTcp.address().port,'127.0.0.1',done));
 await new Promise(done=>proxy.listen(0,'127.0.0.1',done));
 const name='Domain test node';
 const loopback=Object.keys(networkInterfaces()).find(key=>networkInterfaces()[key].some(address=>address.address==='127.0.0.1'));
 const options={corePath:resolve('third_party/mihomo/mihomo.exe'),kind:'front',frontName:name,roots:[name],nativeDelay:true,
  config:{proxies:[{name,type:'http',server:'node-probe-fixture.invalid',port:proxy.address().port}],dns:{
   enable:true,nameserver:['udp://'+resolverAddress],'proxy-server-nameserver':['udp://'+resolverAddress],
   'default-nameserver':['udp://'+resolverAddress],
  }}};
 async function measure(protocol){
  const session=new ProbeSession({...options,interfaceName:protocol==='tcp'?loopback:undefined});
  try{
   for(const key of ['nameserver','proxy-server-nameserver','default-nameserver']){
    assert.equal(session.config.dns[key][0],protocol+'://'+resolverAddress);
    // Use the fixture DNS only. No public DNS receives the synthetic hostname.
    session.config.dns[key]=session.config.dns[key].slice(0,1);
   }
   if(session.config.dns['direct-nameserver'])session.config.dns['direct-nameserver']=session.config.dns.nameserver;
   return await session.measureNative(undefined,name);
  }finally{await session.close();}
 }
 try{
  assert.equal((await measure('udp')).available,false);
  assert.ok(udpQueries>0);
  assert.equal(connects,0);
  assert.equal((await measure('tcp')).available,true);
  assert.ok(tcpQueries>0);
  assert.equal(connects,1);
 }finally{
  await Promise.all([new Promise(done=>dnsUdp.close(done)),new Promise(done=>dnsTcp.close(done)),new Promise(done=>proxy.close(done))]);
 }
});

test('default node probe retries an invalid HTTP response over HTTPS and distinguishes timeout',async()=>{
 const session=new ProbeSession({corePath:'unused',config:{},roots:['DIRECT'],frontName:'DIRECT',kind:'front',nativeDelay:true});
 const attempts=[];
 session.open=async()=>{};
 session.request=async(method,path)=>{
  if(path.includes('/delay?')){
   const query=new URLSearchParams(path.split('?')[1]);
   assert.equal(query.get('expected'),'204');
   attempts.push(query.get('url'));
   return {delay:attempts.length===1?9:35};
  }
  const target=attempts.at(-1);
  return {extra:{[target]:{alive:target.startsWith('https:')}}};
 };
 assert.deepEqual(await session.measureNative(undefined,'DIRECT'),{available:true,delay:35});
 assert.deepEqual(attempts.map(target=>new URL(target).protocol),['http:','https:']);
 session.request=async()=>{throw Object.assign(new Error('timeout'),{httpStatus:504});};
 assert.equal((await session.measureNative(undefined,'DIRECT')).message,'测速请求超时。');
 session.probeUrl='https://status.example.test/check';
 const customAttempts=[];
 session.request=async(method,path)=>{
  if(!path.includes('/delay?'))return {extra:{[customAttempts.at(-1).get('url')]:{alive:true}}};
  const query=new URLSearchParams(path.split('?')[1]);
  customAttempts.push(query);
  if(customAttempts.length===1)throw Object.assign(new Error('endpoint unavailable'),{httpStatus:503});
  return {delay:42};
 };
 assert.deepEqual(await session.measureNative(undefined,'DIRECT'),{available:true,delay:42});
 assert.equal(customAttempts[0].get('expected'),null);
 assert.equal(customAttempts[1].get('expected'),'204');
});

test('actual Mihomo/HTTP probes reject non-204, huge/chunked bodies, headers, timeout and unreachable target; cancel cleans child',async()=>{
 const sockets=new Set();let requests=0;const server=http.createServer((req,res)=>{requests++;if(req.url==='/204'){res.writeHead(204);res.end();}else if(req.url==='/redirect'){res.writeHead(302,{Location:'/204'});res.end();}else if(req.url==='/huge-header'){res.writeHead(204,{'X-Large':'x'.repeat(20000)});res.end();}else if(req.url==='/stall'){}else{res.writeHead(200);res.write('x'.repeat(65536));const timer=setInterval(()=>res.write('x'.repeat(65536)),20);res.on('close',()=>clearInterval(timer));}});server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));});await new Promise(done=>server.listen(0,'127.0.0.1',done));const base=`http://127.0.0.1:${server.address().port}`;
 const session=new ProbeSession({corePath:resolve('third_party/mihomo/mihomo.exe'),config:{},roots:['DIRECT'],frontName:'DIRECT',kind:'front',probeUrl:base+'/204'});
 try{assert.equal((await session.measure()).available,true);for(const path of ['/redirect','/chunked','/huge-header']){const before=requests;session.probeUrl=base+path;const result=await session.measure();assert.equal(result.available,false);assert.equal(requests-before,1);if(path==='/chunked')assert.equal(result.bodyBytes,0);}session.probeUrl=base+'/stall';const timeoutStart=Date.now();assert.equal((await session.measure()).available,false);assert.ok(Date.now()-timeoutStart<6500);const abort=new AbortController();const promise=session.measure(abort.signal);setTimeout(()=>abort.abort(),100);await assert.rejects(promise);assert.equal(session.starts,1);session.probeUrl='http://127.0.0.1:1/204';assert.equal((await session.measure()).available,false);
 }finally{await session.close();assert.ok(session.child.exitCode!==null||session.child.signalCode!==null);await assert.rejects(access(session.directory));for(const socket of sockets)socket.destroy();await new Promise(done=>server.close(done));}
});

test('warm route delay excludes the first transfer and refuses a newly opened connection', async () => {
 const connections = new Map();
 const requests = new Map();
 let sockets = 0;
 const proxy = http.createServer((req, res) => {
  const path = new URL(req.url).pathname;
  const probe = requests.get(path) ?? [];
  probe.push(connections.get(req.socket));
  requests.set(path, probe);
  if (path === '/warm' && probe.length === 1) {
   setTimeout(() => { res.writeHead(204); res.end(); }, 1100);
   return;
  }
  if (path === '/reconnect' && probe.length === 1) {
   res.setHeader('Connection', 'close');
  }
  res.writeHead(path === '/failed-warmup' && probe.length === 1 ? 503 : 204);
  res.end();
 });
 proxy.on('connection', socket => connections.set(socket, ++sockets));
 await new Promise(done => proxy.listen(0, '127.0.0.1', done));
 const port = proxy.address().port;
 try {
  const started = Date.now();
  const warm = await measureWarmRoute(port, undefined, 'http://test.invalid/warm');
  assert.equal(warm.available, true);
  assert.ok(Date.now() - started >= 1100);
  assert.ok(warm.delay < 900, 'the slow initial transfer must be excluded');
  assert.equal(requests.get('/warm').length, 2);
  assert.equal(new Set(requests.get('/warm')).size, 1);
  const reconnect = await measureWarmRoute(port, undefined, 'http://test.invalid/reconnect');
  assert.equal(reconnect.available, false);
  assert.equal(new Set(requests.get('/reconnect')).size, 2);
  assert.equal((await measureWarmRoute(port, undefined, 'http://test.invalid/failed-warmup')).available, false);
 } finally {
  await new Promise(done => proxy.close(done));
 }
});

test('production API shares one session across batch and configured rounds, finishes explicitly',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'duo-043-batch-'));let starts=0,measures=0,closed=0;const runtime={recover:async()=>{},status:async()=>({connected:false})};const service=await createNativeService({dataDir:dir,runtime,probeFactory:spec=>{starts++;return{defaultRoot:spec.frontName,measure:async(signal,name)=>{assert.ok(spec.roots.includes(name));measures++;return{available:true,delay:10};},close:async()=>{closed++;}};}});const call=async(path,input)=>(await fetch(`http://127.0.0.1:${service.port}${path}`,{method:'POST',headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},body:JSON.stringify(input)})).json();
 try{const value=await call('/item/add',{role:'front',input:'proxies:\n - {name: A, type: socks5, server: 127.0.0.1, port: 1}\n - {name: B, type: socks5, server: 127.0.0.1, port: 2}\n'});await call('/preferences',{delayRounds:2});for(const name of ['A','B']){const result=await call('/check',{kind:'front',id:value.item.id,name,operationId:'controlled-batch',batchTargets:name==='A'?['A','B']:null});assert.equal(result.successfulRounds,2);}assert.equal(starts,1);assert.equal(measures,4);assert.equal(closed,0);await call('/checks/finish',{operationId:'controlled-batch'});assert.equal(closed,1);
 }finally{await service.cancelChecks();await new Promise(done=>service.server.close(done));await rm(dir,{recursive:true,force:true});}
});

test('one TUN batch measures all nodes using rolling concurrency and keeps input order',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'duo-tun-batch-'));
 const names=Array.from({length:24},(_,index)=>'Node '+index);
 let active=0,maxActive=0,measured=0,firstDone=false,nextStartedWhileFirstPending=false;
 let releaseFirst;
 const firstPending=new Promise(done=>{releaseFirst=done;});
 const runtime={recover:async()=>{},status:async()=>({connected:false}),probeInterface:async()=> 'Fixture Ethernet'};
 const service=await createNativeService({dataDir:dir,runtime,probeFactory:spec=>({
  open:async()=>assert.equal(spec.interfaceName,'Fixture Ethernet'),
  measureNative:async(signal,name)=>{
   active++;
   maxActive=Math.max(maxActive,active);
   measured++;
   try{
    if(name===names[0]){
     await Promise.race([firstPending,new Promise(done=>setTimeout(done,150))]);
     firstDone=true;
    }else{
     if(name===names[16]){
      nextStartedWhileFirstPending=!firstDone;
      releaseFirst();
     }
     await new Promise(done=>setTimeout(done,5));
    }
    return {available:true,delay:30};
   }finally{active--;}
  },
  close:async()=>{},
 })});
 const call=async(path,input)=>(await fetch('http://127.0.0.1:'+service.port+path,{method:'POST',
  headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},body:JSON.stringify(input)})).json();
 try{
  const input='proxies:\n'+names.map((name,index)=>' - {name: '+name+', type: http, server: 127.0.0.1, port: '+(8000+index)+'}').join('\n');
  const {item}=await call('/item/add',{role:'front',input});
  const result=await call('/check',{kind:'front',id:item.id,batchNames:names,allAtOnce:true});
  assert.deepEqual(result.results.map(value=>value.name),names);
  assert.equal(measured,names.length);
  assert.equal(maxActive,16);
  assert.equal(nextStartedWhileFirstPending,true);
 }finally{
  await service.cancelChecks();
  await new Promise(done=>service.server.close(done));
  await rm(dir,{recursive:true,force:true});
 }
});

test('successful single response waits for cleanup, then the next check has a free job slot',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'duo-043-cleanup-'));let closing=false,closes=0;const service=await createNativeService({dataDir:dir,runtime:{recover:async()=>{},status:async()=>({connected:false})},probeFactory:spec=>({defaultRoot:spec.frontName,measure:async()=>({available:true,delay:10}),close:async()=>{closing=true;await new Promise(done=>setTimeout(done,100));closing=false;closes++;}})});const call=async(path,input)=>(await fetch(`http://127.0.0.1:${service.port}${path}`,{method:'POST',headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},body:JSON.stringify(input)})).json();
 try{const value=await call('/item/add',{role:'front',input:'proxies:\n - {name: A, type: socks5, server: 127.0.0.1, port: 1}\n'});for(let index=0;index<2;index++){const result=await call('/check',{kind:'front',id:value.item.id,name:'A'});assert.equal(result.available,true);assert.equal(closing,false);assert.equal(closes,index+1);}}finally{await service.cancelChecks();await new Promise(done=>service.server.close(done));await rm(dir,{recursive:true,force:true});}
});
