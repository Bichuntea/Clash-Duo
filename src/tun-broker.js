import {Duplex} from 'node:stream';
import {StringDecoder} from 'node:string_decoder';
import {EventEmitter} from 'node:events';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {constants,createReadStream} from 'node:fs';
import {copyFile,link} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {ConfigError} from './errors.js';
const exec=promisify(execFile);
export const TUN_CORE_SHA256='926bfea2ce48a247d6a7ce4cf641980e416202d5e40fe4ee5c949089ace0e197';
async function coreDigest(file){
 const digest=createHash('sha256');
 try{
  for await(const chunk of createReadStream(file))digest.update(chunk);
  return digest.digest('hex');
 }catch(error){if(error.code==='ENOENT')return null;throw error;}
}
export const tunPipe=sid=>'\\\\.\\pipe\\ClashDuo.Tun.'+createHash('sha256').update(sid).digest('hex').slice(0,16);
export class TunBroker {
 constructor(root,proxyHelper,{bundledCorePath=join(root,'mihomo.exe'),requestTimeout=12000}={}){
  this.proxyHelper=proxyHelper;
  this.pipeClient=join(dirname(proxyHelper),'TunPipeClient.exe');
  this.uninstaller=join(dirname(proxyHelper),'TunUninstall.exe');
  this.bundledCorePath=bundledCorePath;
  this.requestTimeout=requestTimeout;
 }
 async identity(){if(!this.sid){const {stdout}=await exec(this.proxyHelper,['sid','0'],{windowsHide:true,timeout:3000});const sid=stdout.trim();if(!/^S-1-5-21-(\d+-){2}\d+-\d+$/.test(sid))throw new ConfigError('Cannot identify the local TUN owner.');this.sid=sid;}return this.sid;}
 async channel(){
  const child=spawn(this.pipeClient,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const socket=Duplex.from({readable:child.stdout,writable:child.stdin});
  socket.once('close',()=>{if(child.exitCode===null&&!child.killed)child.kill();});
  return new Promise((resolve,reject)=>{
   const unavailable=()=>{
    clearTimeout(timer);
    socket.destroy();
    reject(new ConfigError('TUN service is not installed or unavailable. Click Install TUN first.'));
   };
   const timer=setTimeout(unavailable,3000);
   let readiness='';
   const checkReady=chunk=>{
    readiness+=chunk.toString('ascii');
    if(!readiness.includes('\n'))return;
    child.stderr.off('data',checkReady);
    child.stderr.resume();
    if(readiness.split('\n')[0].trim()!=='READY'){unavailable();return;}
    clearTimeout(timer);
    resolve(socket);
   };
   child.stderr.on('data',checkReady);
   child.once('error',unavailable);
   child.once('close',unavailable);
   socket.on('error',unavailable);
  });
 }
 request(socket,payload){const next=(this.queue||Promise.resolve()).catch(()=>{}).then(()=>this.rawRequest(socket,payload));this.queue=next;return next;}
 async rawRequest(socket,payload){if(socket.destroyed)throw new ConfigError("TUN service channel is closed.");return new Promise((resolve,reject)=>{let pending='';const decoder=new StringDecoder('utf8');const timer=setTimeout(()=>{finish(new ConfigError('TUN service request timed out.'));socket.destroy();},this.requestTimeout);const closed=()=>finish(new ConfigError('TUN service connection closed.'));const finish=(error,result)=>{clearTimeout(timer);socket.off('data',data);socket.off('close',closed);socket.off('error',finish);error?reject(error):resolve(result);};const data=chunk=>{pending+=decoder.write(chunk);if(pending.length>8*1024*1024){finish(new ConfigError('Invalid TUN service response.'));socket.destroy();return;}if(pending.includes('\n')){try{const result=JSON.parse(pending.split('\n')[0]);if(!result.ok)finish(new ConfigError(result.error||'TUN request rejected.'));else finish(null,result);}catch{finish(new ConfigError('Invalid TUN service response.'));socket.destroy();}}};socket.on('data',data);socket.once('close',closed);socket.once('error',finish);socket.write(JSON.stringify(payload)+'\n');});}
 async status(){if(this.active?.exitCode===null)return {installed:true,running:true,version:"0.4.1"};let socket;try{socket=await this.channel();return await this.request(socket,{action:'status'});}catch{try{const {stdout}=await exec(this.proxyHelper,['tun-status','0'],{windowsHide:true,timeout:4000});const state=stdout.trim();return {installed:state!=='MISSING',running:state==='RUNNING',channelAvailable:false};}catch{return {installed:false,running:false};}}finally{socket?.end();}}
 async prepareCore(){
  // The signed installer requires its pinned Mihomo next to TunService.exe.
  const bundled=resolve(this.bundledCorePath);
  const target=resolve(dirname(this.proxyHelper),'mihomo.exe');
  try{
   const installed=await coreDigest(target);
   if(installed===TUN_CORE_SHA256)return;
   if(installed!==null)throw new ConfigError('TUN installer found a different Mihomo beside it.');
   if(await coreDigest(bundled)!==TUN_CORE_SHA256)throw new ConfigError('The bundled Mihomo for TUN is missing or invalid.');
   try{await link(bundled,target);}
   catch(error){
    if(['EXDEV','ENOTSUP','EOPNOTSUPP','EPERM','EINVAL','EMLINK'].includes(error.code)){
     try{await copyFile(bundled,target,constants.COPYFILE_EXCL);}
     catch(copyError){if(copyError.code!=='EEXIST')throw copyError;}
    }else if(error.code!=='EEXIST')throw error;
   }
   if(await coreDigest(target)!==TUN_CORE_SHA256)throw new ConfigError('TUN installer found a different Mihomo beside it.');
  }catch(error){
   if(error instanceof ConfigError)throw error;
   throw new ConfigError('TUN installer could not prepare its bundled Mihomo.');
  }
 }
 install(){
  if(!this.installing)this.installing=this.installOnce().finally(()=>{this.installing=null;});
  return this.installing;
 }
 async installOnce(){
  await this.identity();
  await this.prepareCore();
  // Only this explicit endpoint opens UAC, for the fixed service installer.
  try{await exec(this.proxyHelper,['tun-install','0'],{windowsHide:true,timeout:180000});}
  catch(error){
   if(error.code===1223)throw new ConfigError('TUN installation cancelled; connection and settings were not changed.');
   throw new ConfigError('TUN installation failed; connection and settings were not changed.');
  }
  for(let attempt=0;attempt<5;attempt++){
   const state=await this.status();
   if(state.installed&&state.channelAvailable!==false)return state;
   if(attempt<4)await pause(300);
  }
  throw new ConfigError('TUN service did not become available.');
 }
 async uninstall(){
  if(this.installing)throw new ConfigError('请等待 TUN 组件安装完成。');
  if(this.active?.exitCode===null)throw new ConfigError('请先断开虚拟网卡连接，再卸载 TUN 组件。');
  let filesRemaining=false;
  try{await exec(this.uninstaller,[],{windowsHide:true,timeout:180000});}
  catch(error){
   if(error.code===1223)throw new ConfigError('已取消卸载 TUN 组件。');
   if(error.code===4)filesRemaining=true;
   else throw new ConfigError('TUN 组件卸载失败，请重试。');
  }
  for(let attempt=0;attempt<5;attempt++){
   const state=await this.status();
   if(!state.installed)return {installed:false,running:false,filesRemaining};
   if(attempt<4)await pause(300);
  }
  throw new ConfigError('TUN 组件仍在运行，请关闭使用它的 Clash Duo 窗口后重试。');
 }
 async start(config){try{await exec(this.proxyHelper,['tun-start','0'],{windowsHide:true,timeout:20000});}catch{throw new ConfigError("TUN service cannot be started. It must be explicitly installed first.");}const socket=await this.channel();try{await this.request(socket,{action:'start',config});}catch(error){socket.destroy();throw error;}const child=new EventEmitter();child.exitCode=null;child.killed=false;child.stdout={resume(){}};child.stderr={resume(){}};let finished=false;const ended=()=>{if(finished)return;finished=true;child.exitCode=0;child.emit('exit',0);};socket.once('close',ended);socket.on('error',()=>socket.destroy());child.kill=()=>{if(child.killed)return;child.killed=true;this.request(socket,{action:'stop'}).catch(()=>{}).finally(()=>socket.end());};this.socket=socket;this.active=child;return child;}
 async controller(method,path,body,signal){if(!this.socket||this.active?.exitCode!==null)throw new ConfigError("TUN is not connected.");const task=this.request(this.socket,{action:"controller",method,path,...(body===undefined?{}:{body})});if(!signal)return (await task).data;signal.throwIfAborted();let cancelled;try{return (await Promise.race([task,new Promise((done,reject)=>{cancelled=()=>reject(signal.reason);signal.addEventListener("abort",cancelled,{once:true});})])).data;}finally{signal.removeEventListener("abort",cancelled);}}
 async logs(){return (await this.request(this.socket,{action:"logs"})).lines||[];}
}
