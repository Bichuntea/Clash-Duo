import {execFile,spawn} from 'node:child_process';
import {join} from 'node:path';
import {ConfigError} from './errors.js';

export function downloadOptions(input={}){
 const value={downloadMode:input.downloadMode||'direct',userAgent:input.userAgent||'default',customUserAgent:input.customUserAgent||''};
 if(!['direct','system','software'].includes(value.downloadMode)||!['default','custom'].includes(value.userAgent)||typeof value.customUserAgent!=='string'||value.customUserAgent.length>256||/[\r\n\x00-\x1f\x7f]/.test(value.customUserAgent)||value.userAgent==='custom'&&!value.customUserAgent.trim())throw new ConfigError('下载选项无效。');
 return value;
}

export function subscriptionTitle(headers){
 const clean=value=>{
  const text=value?.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
  return text&&!/[:/\\@?&=]|\ufffd/.test(text)?[...text].slice(0,60).join(''):'';
 };
 const decode=value=>{
  if(!value)return '';
  try{
   if(/^base64:/i.test(value))return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(value.slice(7),'base64'));
   if(/^utf-8'[^']*'/i.test(value))value=value.replace(/^utf-8'[^']*'/i,'');
   if(/%[\da-f]{2}/i.test(value))return decodeURIComponent(value);
  }catch{return '';}
  // Node's response helper carries raw header bytes as a Latin-1 string.
  if(/[\x80-\xff]/.test(value)&&!/[\u0100-\uffff]/.test(value)){
   try{return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(value,'latin1'));}catch{}
  }
  return value;
 };
 const title=clean(decode(headers?.get('profile-title')?.trim()));
 if(title)return title;
 const disposition=headers?.get('content-disposition')??'';
 const file=disposition.match(/(?:^|;)\s*filename\*\s*=\s*([^;]+)/i)?.[1]
   ??disposition.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]+))/i)?.slice(1).find(value=>value!==undefined);
 const filename=clean(decode(file?.trim().replace(/^"|"$/g,'')).replace(/\.(?:ya?ml|conf|txt)$/i,''));
 return /^(?:clash(?:[-_. ]?meta)?|mihomo|config|profile|subscribe|subscription)$/i.test(filename)?'':filename;
}
// curl explicitly disables NO_PROXY, including loopback. URLs and headers travel
// only through stdin, never the process command line or diagnostics.
export function softwareSubscriptionFetcher(url,options){return new Promise((resolve,reject)=>{
 const child=spawn('curl.exe',['--config','-','--silent','--show-error','--include','--suppress-connect-headers','--compressed','--max-time','15','--max-redirs','0','--proxy','http://127.0.0.1:17890','--noproxy',''],{windowsHide:true,stdio:['pipe','pipe','ignore']});
 let settled=false,pending=Buffer.alloc(0),status=0,headers,body=[],size=0,headerSize=0,interim=0;
 const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);options.signal?.removeEventListener('abort',abort);child.kill();if(error)reject(error);else resolve(new Response(status===200?Buffer.concat(body):null,{status,headers}));};
 const abort=()=>finish(new ConfigError('本软件代理下载已取消或超时。'));
 const timer=setTimeout(abort,16000);options.signal?.addEventListener('abort',abort,{once:true});
 child.on('error',()=>finish(new ConfigError('本软件代理下载工具不可用。')));child.stdin.on('error',()=>{});
 child.stdout.on('data',chunk=>{if(settled)return;try{
  if(!headers){pending=Buffer.concat([pending,chunk]);while(!headers){const boundary=pending.indexOf('\r\n\r\n');if(boundary<0){if(headerSize+pending.length>16384)throw new ConfigError('订阅响应头超过 16 KiB 限制。');return;}headerSize+=boundary+4;if(headerSize>16384)throw new ConfigError('订阅响应头超过 16 KiB 限制。');const lines=pending.subarray(0,boundary).toString('latin1').split('\r\n'),match=lines.shift().match(/^HTTP\/[\d.]+ (\d{3})/);if(!match)throw Error();status=Number(match[1]);pending=pending.subarray(boundary+4);
   if(status>=100&&status<200){if(status===101||++interim>4)throw Error();continue;}if(status<200||status>599)throw Error();headers=new Headers();for(const line of lines){const colon=line.indexOf(':');if(colon<=0)throw Error();headers.append(line.slice(0,colon),line.slice(colon+1).trim());}chunk=pending;pending=null;if(status!==200){finish();return;}}
  }
  size+=chunk.length;if(size>2*1024*1024)throw new ConfigError('订阅内容超过 2 MiB 限制。');body.push(chunk);
 }catch(error){finish(error instanceof ConfigError?error:new ConfigError('本软件代理下载响应无效。'));}});
 child.on('close',code=>{if(settled)return;if(code!==0||!headers)finish(new ConfigError('本软件代理下载失败，请检查连接、网络及证书；未自动直连。'));else finish();});
 const quote=value=>'"'+String(value).replaceAll('\\','\\\\').replaceAll('"','\\"')+'"';
 child.stdin.end('url = '+quote(url)+'\n'+Object.entries(options.headers).map(([key,value])=>'header = '+quote(key+': '+value)).join('\n')+'\n');if(options.signal?.aborted)abort();
});}
export function nativeSubscriptionFetcher(root,mode){if(mode==='software')return softwareSubscriptionFetcher;return async(url,options)=>{
 const data=await new Promise((resolve,reject)=>{const child=execFile(join(root,'SubscriptionFetch.exe'),[],{windowsHide:true,timeout:16000,maxBuffer:3*1024*1024,signal:options.signal},(error,stdout)=>{if(error)return reject(new ConfigError(mode==='system'?'系统代理下载不可用或超时，请检查系统代理/PAC；未自动改为直连。':'订阅下载失败或超时，请检查所选下载方式。'));try{resolve(JSON.parse(stdout));}catch{reject(new ConfigError('订阅下载响应无效。'));}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({url:String(url),mode,headers:options.headers}));});
 if(data.error==='SUBSCRIPTION_SYSTEM_PROXY_UNAVAILABLE'){const error=new ConfigError('系统代理未提供可用的 HTTP 代理，或下载失败；请检查代理/PAC、网络及证书。DIRECT/不支持的映射不会自动直连。');error.code=data.error;throw error;}
 if(data.error)throw new ConfigError(data.error==='SUBSCRIPTION_TOO_LARGE'?'订阅内容超过 2 MiB 限制。':'订阅下载失败，请检查网络、证书及下载方式。');
 return new Response([204,205,304].includes(data.status)?null:Buffer.from(data.body,'base64'),{status:data.status,headers:data.headers});
};}
