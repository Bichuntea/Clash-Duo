import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import YAML from 'yaml';
import { ConfigError } from './errors.js';
import { redactDiagnostic } from './redact.js';

const {version,clashDuoUpdates}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
export const CLIENT_VERSION=version;
export const DEFAULT_UPDATE_MANIFEST=clashDuoUpdates?
 `https://raw.githubusercontent.com/${clashDuoUpdates.repository}/${clashDuoUpdates.branch}/latest.json`:'';
function readableError(error){const code=error?.code||error?.cause?.code||error?.errors?.[0]?.code;return redactDiagnostic(error?.message||code||'网络请求失败，请检查联网后重试。');}
export const DEFAULT_DNS='enable: true\nnameserver:\n  - https://1.1.1.1/dns-query\n  - https://dns.google/dns-query\n';
export const DEFAULT_PREFERENCES={routeType:'chain',network:'system',autoRefreshIp:true,autoRefreshDelay:true,autoRefreshNodeDelay:true,saveDelayResults:true,language:'zh-CN',dnsOverride:false,dnsYaml:DEFAULT_DNS,ipv6:false,delayRounds:1,updateManifestUrl:DEFAULT_UPDATE_MANIFEST};
const networkKeys=['routeType','network','dnsOverride','ipv6'];
const dnsKeys=new Set(['enable','ipv6','nameserver','fallback','default-nameserver','enhanced-mode','fake-ip-range','fake-ip-filter','nameserver-policy','respect-rules','proxy-server-nameserver','direct-nameserver','cache-algorithm','use-hosts','use-system-hosts','prefer-h3','fallback-filter']);
export function parseDns(text){
 let dns;try{dns=YAML.parse(String(text),{uniqueKeys:true,maxAliasCount:30});}catch{throw new ConfigError('DNS YAML 无效，请检查缩进、重复键和配置内容。');}
 if(!dns||typeof dns!=='object'||Array.isArray(dns))throw new ConfigError('DNS 配置必须是 DNS 字段对象，不包含顶层 dns:。');
 if(Object.hasOwn(dns,'dns'))throw new ConfigError('DNS 配置必须是 DNS 字段对象，不包含顶层 dns:。');
 for(const [key,value] of Object.entries(dns)){
  if(!dnsKeys.has(key)||['__proto__','constructor','prototype'].includes(key))throw new ConfigError('DNS 配置含不支持的字段；不能设置监听或控制端口。');
  if(['enable','ipv6','respect-rules','use-hosts','use-system-hosts','prefer-h3'].includes(key)&&typeof value!=='boolean')throw new ConfigError('DNS 开关字段必须为 true 或 false。');
  if(['nameserver','fallback','default-nameserver','proxy-server-nameserver','direct-nameserver','fake-ip-filter'].includes(key)&&(!Array.isArray(value)||value.some(x=>typeof x!=='string'||!x.trim())))throw new ConfigError('DNS 地址/过滤项必须为字符串列表。');
 }
 if(dns.enable!==false&&dns.nameserver!==undefined&&!dns.nameserver.length)throw new ConfigError('DNS nameserver 不能为空。');
 return dns;
}
export function trustedManifestUrl(value){if(!value)return '';let url;try{url=new URL(value);}catch{throw new ConfigError('更新源必须是可信 HTTPS manifest 地址。');}if(url.protocol!=='https:'||url.username||url.password||url.hash)throw new ConfigError('更新源只支持 HTTPS，不能含账号、密码或片段。');return url.href;}
export function preferencePatch(previous,input){
 const next={...previous};
 for(const key of ['routeType','network','language'])if(input[key]!==undefined){const allowed={routeType:['normal','chain'],network:['system','tun'],language:['zh-CN','en']}[key];if(!allowed.includes(input[key]))throw new ConfigError('不支持的设置选项。');next[key]=input[key];}
 for(const key of ['autoRefreshIp','autoRefreshDelay','autoRefreshNodeDelay','saveDelayResults','dnsOverride','ipv6'])if(input[key]!==undefined){if(typeof input[key]!=='boolean')throw new ConfigError('开关设置必须是布尔值。');next[key]=input[key];}
 if(input.delayRounds!==undefined){if(!Number.isInteger(input.delayRounds)||input.delayRounds<1||input.delayRounds>10)throw new ConfigError('Latency count must be an integer from 1 to 10.');next.delayRounds=input.delayRounds;}
 if(input.dnsYaml!==undefined){if(typeof input.dnsYaml!=='string'||input.dnsYaml.length>32768)throw new ConfigError('DNS 配置超过大小限制。');parseDns(input.dnsYaml);next.dnsYaml=input.dnsYaml;}
 if(next.dnsOverride)parseDns(next.dnsYaml);
 if(input.updateManifestUrl!==undefined)next.updateManifestUrl=trustedManifestUrl(input.updateManifestUrl)||DEFAULT_UPDATE_MANIFEST;
 const effectiveDns=value=>{if(!value.dnsOverride)return null;const dns=parseDns(value.dnsYaml);delete dns.ipv6;return dns;};
 return {next,networkChanged:networkKeys.some(key=>next[key]!==previous[key])||!isDeepStrictEqual(effectiveDns(previous),effectiveDns(next))};
}
export function applyNetworkPreferences(config,prefs){
 const result=structuredClone(config);if(!prefs)return result;
 if(prefs.dnsOverride)result.dns={...(result.dns||{}),...parseDns(prefs.dnsYaml)};
 if(typeof prefs.ipv6==='boolean'){result.ipv6=prefs.ipv6;result.dns={...(result.dns||{}),ipv6:prefs.ipv6};}
 return result;
}
// Uses an explicit HTTPS agent and never reads or changes Windows proxy settings.
export function directJson(url,{timeout=10000,maxBytes=1024*1024,headers={},family,lookup,agent=new https.Agent({keepAlive:false})}={}){
 return new Promise((resolve,reject)=>{const request=https.get(url,{agent,family,lookup,headers:{'User-Agent':'Clash-Duo/'+CLIENT_VERSION,'Accept':'application/json',...headers}},response=>{let size=0;const chunks=[];if(response.statusCode!==200){response.resume();reject(new Error('HTTP '+response.statusCode));return;}response.on('data',chunk=>{size+=chunk.length;if(size>maxBytes){request.destroy(new Error('Response too large'));return;}chunks.push(chunk);});response.on('error',reject);response.on('aborted',()=>reject(new Error('Incomplete response')));response.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(new Error('Invalid JSON response'));}});});const timer=setTimeout(()=>request.destroy(new Error('Request timed out')),timeout);request.on('error',reject);request.on('close',()=>{clearTimeout(timer);agent.destroy();});});
}
export async function localExitInfo(fetchJson=directJson,options={}){
 const {queryExitInfo,resolveExitAddress}=await import('./exit-info.js');
 const read=fetchJson===directJson?async(url,{family})=>{
  const address=await resolveExitAddress(new URL(url).hostname,family,dnsUrl=>
   directJson(dnsUrl,{family:4,timeout:4000,headers:{Accept:'application/dns-json'}}));
  return directJson(url,{family,lookup:(_,options,callback)=>options.all?callback(null,[{address,family}]):callback(null,address,family)});
 }:fetchJson;
 return queryExitInfo(read,{...options,scope:'local'});
}
export function compareVersions(a,b){const parse=v=>{const m=String(v).trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);if(!m)throw new ConfigError('更新源返回的版本格式无效。');return [...m.slice(1,4).map(Number),m[4]||''];};const x=parse(a),y=parse(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);if(x[3]===y[3])return 0;if(!x[3])return 1;if(!y[3])return -1;return x[3].localeCompare(y[3],undefined,{numeric:true});}
const coreReleaseApi='https://api.github.com/repos/MetaCubeX/mihomo/releases/latest';
const coreReleasePage='https://github.com/MetaCubeX/mihomo/releases/latest';

function readReleaseLocation(url){
 return new Promise((resolve,reject)=>{
  const request=https.request(url,{method:'HEAD',headers:{'User-Agent':'Clash-Duo/'+CLIENT_VERSION}},response=>{
   response.resume();
   if([301,302,303,307,308].includes(response.statusCode)&&response.headers.location)
    resolve(response.headers.location);
   else reject(new Error('HTTP '+response.statusCode));
  });
  const timer=setTimeout(()=>request.destroy(new Error('Request timed out')),7000);
  request.on('error',reject);
  request.on('close',()=>clearTimeout(timer));
  request.end();
 });
}

function coreTagFromLocation(location){
 const url=new URL(location,coreReleasePage);
 const tag=url.pathname.match(/^\/MetaCubeX\/mihomo\/releases\/tag\/(v\d+\.\d+\.\d+)\/?$/i);
 if(url.origin!=='https://github.com'||url.username||url.password||url.search||url.hash||!tag)
  throw new ConfigError('官方发布页未返回有效的 Mihomo 稳定版标签。');
 return tag[1];
}

export async function checkUpdate(kind,manifestUrl,{
 fetchJson=directJson,currentVersion:installedVersion,
 fetchCoreReleaseLocation=fetchJson===directJson?readReleaseLocation:null,
}={}){
 if(!['core','software'].includes(kind))throw new ConfigError('未知更新类型。');
 const currentVersion=installedVersion||(kind==='core'?'1.19.33':CLIENT_VERSION);
 const base={kind,currentVersion,checkedAt:new Date().toISOString()};
 if(kind==='software'&&!manifestUrl)
  return {...base,remoteVersion:null,result:'source-not-configured',message:'尚未配置软件更新源。请设置可信 HTTPS manifest URL。',source:null};
 const source=kind==='core'?coreReleaseApi:trustedManifestUrl(manifestUrl);
 const success=(remoteVersion,usedSource)=>{
  const newer=compareVersions(remoteVersion,currentVersion)>0;
  const url=new URL(usedSource);
  return {...base,remoteVersion,result:newer?'update-available':'up-to-date',
   message:newer?'发现新版本；本次仅检查，不自动下载安装。':'当前版本已是最新或高于发布源。',source:url.origin+url.pathname};
 };
 try{
  const raw=await fetchJson(source);
  const result=success(kind==='core'?raw?.tag_name:raw?.version,source);
  if(kind==='software'&&result.result==='update-available'&&(raw.downloadUrl||raw.sha256)){
   if(typeof raw.downloadUrl!=='string'||!raw.downloadUrl||!/^[a-f0-9]{64}$/i.test(raw.sha256??''))
    throw new ConfigError('软件发布包缺少有效的下载地址或校验值。');
   result.asset={url:trustedManifestUrl(raw.downloadUrl),sha256:raw.sha256.toLowerCase()};
  }
  return result;
 }catch(error){
  let message='更新检查失败：'+readableError(error);
  if(kind==='core'&&fetchCoreReleaseLocation){
   try{return success(coreTagFromLocation(await fetchCoreReleaseLocation(coreReleasePage)),coreReleasePage);}
   catch(fallbackError){
    message='无法读取 Mihomo 最新版本。GitHub API '+readableError(error)+'，官方发布页 '+readableError(fallbackError)+'。';
   }
  }
  const url=new URL(source);
  return {...base,remoteVersion:null,result:'error',message,source:url.origin+url.pathname};
 }
}
export function manualProxy(input){
 const type=String(input.protocol||'').toLowerCase();if(!['http','socks5'].includes(type))throw new ConfigError('手动代理仅支持 HTTP 或 SOCKS5。');
 const host=String(input.host||'').trim().replace(/^\[|\]$/g,'');const port=Number(input.port);if(!host||host.length>253||/[\s/@?#]/.test(host)||(!net.isIP(host)&&!/^([a-zA-Z0-9_-]+\.)*[a-zA-Z0-9_-]+$/.test(host)))throw new ConfigError('请输入有效代理 IP 或域名，不包含协议或路径。');if(!Number.isInteger(port)||port<1||port>65535)throw new ConfigError('端口必须为 1–65535。');
 const username=String(input.username||''),password=String(input.password||'');if(password&&!username)throw new ConfigError('填写密码时必须同时填写用户名；无认证请两项留空。');if(username.length>256||password.length>1024||/[\r\n\0]/.test(username+password))throw new ConfigError('代理认证字段无效。');
 let name=String(input.name||'').trim();if(!name||/:\/\/|[?&](?:token|password|auth)=/i.test(name))name=type.toUpperCase()+' 手动代理';name=name.slice(0,60);const node={name,type,server:host,port};if(username){node.username=username;node.password=password;}return node;
}
export async function delayRounds(measure,{rounds=1,signal,concurrency=1}={}){
 if(!Number.isInteger(rounds)||rounds<1||rounds>10)throw new ConfigError('Latency count must be an integer from 1 to 10.');
 let next=1;
 const samples=[];
 async function collect(){
  while(!signal?.aborted&&next<=rounds){
   const round=next++;
   const timeout=AbortSignal.timeout(10000);
   const attemptSignal=signal?AbortSignal.any([signal,timeout]):timeout;
   try{
    const result=await measure(attemptSignal);
    if(signal?.aborted)return;
    const available=!attemptSignal.aborted&&result.available===true&&Number.isFinite(result.delay)&&result.delay>0;
    samples[round]={round,available,delay:available?result.delay:null,...(!available?{message:result.message||'Timeout or unavailable'}:{})};
   }catch(error){
    if(signal?.aborted)return;
    samples[round]={round,available:false,delay:null,message:error instanceof ConfigError?error.message:'Timeout or unavailable'};
   }
  }
 }
 await Promise.all(Array.from({length:Math.min(rounds,concurrency)},collect));
 const results=samples.filter(Boolean);
 const successful=results.filter(r=>r.available).map(r=>r.delay),average=successful.length?Number((successful.reduce((a,b)=>a+b,0)/successful.length).toFixed(2)):null;
 return {available:successful.length>0,delay:average,average,rounds:results,requestedRounds:rounds,completedRounds:results.length,successfulRounds:successful.length,failedRounds:results.filter(r=>!r.available).length,cancelled:signal?.aborted===true,message:signal?.aborted?'Test cancelled':successful.length?'Completed':'All probes failed or timed out'};
}
