import {spawn,execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {createServer,isIP} from 'node:net';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {promisify} from 'node:util';
import YAML from 'yaml';
import {applyNetworkPreferences} from './client-features.js';
import {ConfigError} from './errors.js';
const exec=promisify(execFile),defaultProbeUrl='https://cp.cloudflare.com/generate_204';
export const defaultNodeProbeUrl='http://cp.cloudflare.com/generate_204';
const isolatedDns=['https://223.5.5.5/dns-query','https://1.1.1.1/dns-query','https://8.8.8.8/dns-query'];

function usableResolvers(entries, bootstrap=false) {
 const valid=[];
 for(const entry of Array.isArray(entries)?entries:[]){
  try{
   if(typeof entry!=='string')continue;
   const value=entry.split('#')[0].trim();
   const address=isIP(value)===6?'['+value+']':value;
   const url=new URL(address.includes('://')?address:'tcp://'+address);
   if(!['https:','tls:','udp:','tcp:','quic:'].includes(url.protocol)||url.username||url.password)continue;
   if(bootstrap&&!isIP(url.hostname.replace(/^\[|\]$/g,'')))continue;
   // Windows TUN can intercept or block datagram DNS independently of TCP
   // bound to the physical adapter. Keep the configured resolver and use TCP.
   valid.push(url.protocol==='udp:'?'tcp:'+url.href.slice(4):url.href);
  }catch{}
 }
 return [...new Set(valid)];
}

function configureIsolatedDns(dns,source) {
 const bootstrap=usableResolvers(source['default-nameserver'],true);
 const primary=usableResolvers(source.nameserver);
 const servers=usableResolvers(source['proxy-server-nameserver']);
 const direct=usableResolvers(source['direct-nameserver']);
 const withFallback=addresses=>addresses.some(address=>/^(https|tls|quic):/.test(address))?
  addresses:[...new Set([...addresses,...isolatedDns])];
 return {...dns,enable:true,'respect-rules':false,
  'default-nameserver':withFallback(bootstrap),
  nameserver:withFallback(primary),
  'proxy-server-nameserver':withFallback(servers.length?servers:primary),
  'direct-nameserver':withFallback(direct.length?direct:primary)};
}
export async function measureWarmRoute(port, signal, probeUrl=defaultProbeUrl) {
 const url=new URL(probeUrl);
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new ConfigError('Invalid diagnostic target.');
 const marker='DUO_'+randomUUID();
 const failure=message=>({available:false,delay:null,message});
 try{
  // curl runs both requests in order in the same connection pool. Reject the
  // timed transfer if curl opens a connection or negotiates a new tunnel.
  const {stdout}=await exec('curl.exe',[
   '--disable','--silent','--show-error','--connect-timeout','2.5','--max-time','4','--max-redirs','0',
   '--head','--request','GET','--header','Accept-Encoding: identity','--proxy','http://127.0.0.1:'+port,
   '--noproxy','','--dump-header','-','--write-out',
   '\n'+marker+'\t%{http_code}\t%{size_header}\t%{size_download}\t%{num_connects}\t%{time_connect}\t%{time_appconnect}\t%{time_pretransfer}\t%{time_starttransfer}\n',
   '--output','NUL',url.href,'--output','NUL',url.href,
  ],{windowsHide:true,timeout:9000,maxBuffer:20000,signal});
  const samples=stdout.split(/\r?\n/).filter(line=>line.startsWith(marker+'\t'))
   .map(line=>line.split('\t').slice(1).map(Number));
  const [warmup,timed]=samples;
  if(samples.length!==2||samples.some(sample=>sample.length!==8||sample.some(value=>!Number.isFinite(value))))
   return failure('测速响应缺少完整计时。');
  if(warmup[0]!==204||timed[0]!==204)
   return failure('测速地址未返回 HTTP 204。');
  if(samples.some(([,headers,body])=>headers>8192||body!==0))
   return failure('测速响应超过限制。');
  const [,headerBytes,bodyBytes,connections,tcp,tls,ready,firstByte]=timed;
  if(connections!==0||tcp!==0||tls!==0)
   return failure('测速连接未能复用，无法获得独立于建连的延迟。');
  const delay=Number(((firstByte-ready)*1000).toFixed(2));
  if(!Number.isFinite(delay)||delay<=0)return failure('测速响应缺少有效的延迟。');
  return {available:true,delay,headerBytes,bodyBytes};
 }catch(error){
  if(signal?.aborted)throw error;
  return failure('测速预热或响应失败，请检查线路是否可用。');
 }
}

async function freePorts(count){
 const servers=[];
 try{
  for(let i=0;i<count;i++){
   const server=createServer();
   servers.push(server);
   await new Promise((done,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',done);});
  }
  return servers.map(server=>server.address().port);
 }finally{await Promise.all(servers.filter(server=>server.listening).map(server=>new Promise(done=>server.close(done))));}
}

// Keep only explicit targets and their actual selected dependencies. Never copy
// subscription rules/providers, automatic tests, UI, listeners or Geo resources.
export function minimalProbeConfig(config,roots,{choices={},independent=false,networkOptions,interfaceName}={}){
 const nodes=new Map((config.proxies||[]).map(node=>[node.name,node])),groups=new Map((config['proxy-groups']||[]).map(group=>[group.name,group]));
 const proxies=[],selectedGroups=[],visiting=new Set(),finished=new Set();
 function add(name){if(finished.has(name))return;if(visiting.has(name))throw new ConfigError('Probe route contains a cycle.');visiting.add(name);const node=nodes.get(name),group=groups.get(name);
  if(node){const copy=structuredClone(node);if(independent)delete copy['dialer-proxy'];else if(copy['dialer-proxy'])add(copy['dialer-proxy']);if(interfaceName)copy['interface-name']=interfaceName;proxies.push(copy);}
  else if(group){const members=group.proxies||[];let chosen=choices[name]?.now||choices[name];if(typeof chosen!=='string')chosen=null;if(!chosen&&group.type==='select')chosen=group['default-selected']||members[0];if(!chosen)throw new ConfigError('Automatic group has no active member. Connect first or test a specific node.');if(!members.includes(chosen))throw new ConfigError('Active group member changed; test again.');add(chosen);selectedGroups.push({name,type:'select',proxies:[chosen]});}
  else if(!['DIRECT','REJECT','REJECT-DROP'].includes(name)) throw new ConfigError('Probe target or dependency is unavailable.');visiting.delete(name);finished.add(name);
 }for(const root of roots)add(root);
 const route='Duo diagnostic '+randomUUID();selectedGroups.push({name:route,type:'select',proxies:[...new Set(roots)]});
 const dnsSource=applyNetworkPreferences({dns:config.dns||{}},networkOptions).dns||{},dns={enable:false,ipv6:networkOptions?.ipv6===true};
 if(dnsSource.enable&&Array.isArray(dnsSource.nameserver)&&dnsSource.nameserver.length){dns.enable=true;for(const key of ['nameserver','default-nameserver','proxy-server-nameserver','direct-nameserver','use-hosts','use-system-hosts'])if(dnsSource[key]!==undefined)dns[key]=structuredClone(dnsSource[key]);dns['respect-rules']=false;}
 return {route,config:{mode:'rule','log-level':'silent',...(interfaceName?{'interface-name':interfaceName}:{}),ipv6:networkOptions?.ipv6===true,'allow-lan':false,'bind-address':'127.0.0.1',tun:{enable:false},'unified-delay':false,'tcp-concurrent':false,'geo-auto-update':false,profile:{'store-selected':false,'store-fake-ip':false},dns:interfaceName?configureIsolatedDns(dns,dnsSource):dns,proxies,'proxy-groups':selectedGroups,rules:['MATCH,'+route]}};
}

export class ProbeSession {
 constructor({corePath,config,roots,frontName,exitName,kind,choices,networkOptions,interfaceName,slots=1,nativeDelay=false,probeUrl}){
  this.corePath=corePath;this.defaultRoot=kind==='front'?frontName:exitName;this.roots=roots||[this.defaultRoot];
  const minimal=minimalProbeConfig(config,this.roots,{choices,independent:kind==='back',networkOptions,interfaceName});
  this.config=minimal.config;this.route=minimal.route;this.probeUrl=probeUrl??(nativeDelay?defaultNodeProbeUrl:defaultProbeUrl);this.starts=0;this.warmLatency=kind==='chain';
  if(nativeDelay)this.config['unified-delay']=true;
  this.channels=Array.from({length:Math.min(slots,this.roots.length)},(_,index)=>({route:index?this.route+' '+index:this.route}));
 }
 async measureNative(signal,root){
  if(this.closing||!this.roots.includes(root))throw new ConfigError('检测节点不在当前任务内。');
  await this.open(signal);
  // A subscription's test endpoint can be blocked by an otherwise working exit.
  const isDefault=this.probeUrl===defaultNodeProbeUrl||this.probeUrl===defaultProbeUrl;
  const attempts=[[this.probeUrl,isDefault?4500:5000,isDefault]];
  if(this.probeUrl!==defaultProbeUrl)attempts.push([defaultProbeUrl,isDefault?3000:2500,true]);
  let timeouts=0;
  for(const [url,timeout,validate204] of attempts){
   signal?.throwIfAborted();
   const query=new URLSearchParams({url,timeout:String(timeout)});
   if(validate204)query.set('expected','204');
   try{
    const path='/proxies/'+encodeURIComponent(root);
    const result=await this.request('GET',path+'/delay?'+query,undefined,signal,timeout+600);
    if(!Number.isFinite(result?.delay)||result.delay<=0)continue;
    if(validate204){
     // v1.19.33 still returns a numeric delay on an unexpected HTTP status.
     const proxy=await this.request('GET',path,undefined,signal,1000);
     if(proxy?.extra?.[url]?.alive!==true)continue;
    }
    return {available:true,delay:result.delay};
   }catch(error){
    if(signal?.aborted)throw error;
    if(error.httpStatus===504||error.name==='TimeoutError')timeouts++;
   }
  }
  return {available:false,delay:null,message:timeouts===attempts.length?'测速请求超时。':'测速地址响应异常或节点不可用。'};
 }
 async request(method,path,body,signal,timeout=5000){const response=await fetch(`http://127.0.0.1:${this.apiPort}${path}`,{method,headers:{Authorization:'Bearer '+this.secret,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout)});if(!response.ok)throw Object.assign(new ConfigError('Diagnostic controller unavailable.'),{httpStatus:response.status});return response.status===204?null:response.json();}
 async open(signal){if(this.opening)return this.opening;this.opening=this.start(signal);return this.opening;}
 async start(signal){
  signal?.throwIfAborted();
  const [apiPort,...ports]=await freePorts(this.channels.length+1);
  this.apiPort=apiPort;
  this.channels.forEach((channel,index)=>{channel.port=ports[index];});
  this.directory=await mkdtemp(join(tmpdir(),'clash-duo-route-check-'));this.secret=randomUUID();
  const extra=this.channels.slice(1);
  const config={...this.config,'mixed-port':ports[0],'external-controller':`127.0.0.1:${apiPort}`,secret:this.secret};
  if(extra.length){
   config['proxy-groups']=[...config['proxy-groups'],...extra.map(channel=>({name:channel.route,type:'select',proxies:this.roots}))];
   config.listeners=extra.map(channel=>({name:channel.route,type:'mixed',listen:'127.0.0.1',port:channel.port,proxy:channel.route,udp:false}));
  }
  const filename=join(this.directory,'config.yaml');await writeFile(filename,YAML.stringify(config,{lineWidth:0}),'utf8');
  signal?.throwIfAborted();
  this.child=spawn(this.corePath,['-f',filename,'-d',this.directory],{cwd:this.directory,windowsHide:true,stdio:'ignore'});this.starts++;
  let failed=false;
  this.child.once('error',()=>{failed=true;});
  for(let attempt=0;attempt<60;attempt++){signal?.throwIfAborted();if(failed||this.child.exitCode!==null||this.child.signalCode!==null)break;try{await this.request('GET','/version',undefined,signal);return;}catch{await new Promise(done=>setTimeout(done,50));}}throw new ConfigError('延迟检测内核未启动，请检查所选节点配置。');
 }
 async measure(signal,root=this.defaultRoot,slot=0){
  if(this.closing)throw new ConfigError('Diagnostic session is closed.');
  const channel=this.channels[slot];
  if(!channel||!this.roots.includes(root))throw new ConfigError('Target is outside this diagnostic batch.');
  await this.open(signal);
  if(channel.selected!==root){
   const ready=this.roots.length===1?Promise.resolve():this.request('PUT','/proxies/'+encodeURIComponent(channel.route),{name:root},signal);
   channel.selected=root;channel.ready=ready;
   ready.catch(()=>{if(channel.ready===ready)channel.selected=null;});
  }
  await channel.ready;
  if(this.warmLatency)return measureWarmRoute(channel.port,signal,this.probeUrl);
  const marker='DUO_'+randomUUID(),url=new URL(this.probeUrl);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new ConfigError('Invalid diagnostic target.');
  try{
   // GET is preserved, but curl's NOBODY operation stops at response headers.
   // This does not download a 200/chunked body or follow redirects. TLS is verified.
   const {stdout}=await exec('curl.exe',['--silent','--show-error','--connect-timeout','2.5','--max-time','4','--max-redirs','0','--head','--request','GET','--header','Accept-Encoding: identity','--header','Connection: close','--proxy',`http://127.0.0.1:${channel.port}`,'--noproxy','','--dump-header','-','--output','NUL','--write-out',`\n${marker}\t%{http_code}\t%{size_header}\t%{size_download}\t%{time_total}`,url.href],{windowsHide:true,timeout:5000,maxBuffer:9216,signal});
   const record=stdout.slice(stdout.lastIndexOf(marker)+marker.length).trim().split('\t'),[status,headers,body,seconds]=record.map(Number);if(status!==204)return {available:false,delay:null,message:`Expected HTTP 204; received ${Number.isFinite(status)?status:0}. Redirects are not followed.`,headerBytes:headers||0,bodyBytes:body||0};if(headers>8192||body!==0)throw Error('Probe response limit');const delay=Number((seconds*1000).toFixed(2));if(!Number.isFinite(delay)||delay<=0)throw Error('Invalid probe duration');return {available:true,delay,headerBytes:headers,bodyBytes:body};
  }catch(error){if(signal?.aborted)throw error;return {available:false,delay:null,message:'Probe failed, timed out, exceeded the header limit or TLS validation failed.'};}
 }
 async close(){if(this.closing)return this.closing;this.closing=(async()=>{if(this.opening)await this.opening.catch(()=>{});if(this.child&&this.child.exitCode===null&&this.child.signalCode===null){this.child.kill();await new Promise(done=>{const timer=setTimeout(done,3000);this.child.once('exit',()=>{clearTimeout(timer);done();});});}if(this.directory){const path=resolve(this.directory);if(!path.startsWith(resolve(tmpdir())+sep)||!path.split(/[\\/]/).at(-1).startsWith('clash-duo-route-check-'))throw Error('Unsafe diagnostic directory');await rm(path,{recursive:true,force:true});}})();return this.closing;}
}
export async function measureSelectedRoute(options){const session=new ProbeSession(options);try{return await session.measure(options.signal);}finally{await session.close();}}
