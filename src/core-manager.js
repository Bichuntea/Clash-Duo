import { IP_HOST, queryExitInfo, resolveExitAddress } from './exit-info.js';
import { TunBroker } from './tun-broker.js';
import { measureWarmRoute } from './diagnostics.js';
import { applyNetworkPreferences, compareVersions, directJson } from './client-features.js';
import { installCoreUpdate, readInstalledCore } from './core-update.js';
import { Agent as HttpsAgent } from 'node:https';
import { request as httpRequest } from 'node:http';
import { connect as tlsConnect } from 'node:tls';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer, connect as tcpConnect } from 'node:net';
import { copyFile, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import YAML from 'yaml';
import { ConfigError } from './errors.js';
import { redactDiagnostic } from './redact.js';

const execFileAsync = promisify(execFile);
const bundledVersion='1.19.33';
const geoDatabase='geoip.metadb';
const mmdbMetadata=Buffer.from([0xab,0xcd,0xef,...Buffer.from('MaxMind.com')]);

async function hasGeoDatabase(path){
  let file;
  try{file=await open(path,'r');}
  catch(error){if(error.code==='ENOENT')return false;throw error;}
  try{
    const {size}=await file.stat();
    const tail=Buffer.alloc(Math.min(size,128*1024));
    const {bytesRead}=await file.read(tail,0,tail.length,size-tail.length);
    return tail.subarray(0,bytesRead).includes(mmdbMetadata);
  }finally{await file.close();}
}

async function hasGeoSite(path){
  let data;
  try{data=await readFile(path);}
  catch(error){if(error.code==='ENOENT')return false;throw error;}
  // GeoSiteList is a protobuf list of length-delimited entries. An
  // interrupted download usually ends in the middle of the final entry.
  if(data.length===0)return false;
  let offset=0;
  while(offset<data.length){
    if(data[offset++]!==0x0a)return false;
    let size=0,byte,shift=0;
    do{
      if(offset>=data.length||shift>=35)return false;
      byte=data[offset++];
      size+=(byte&0x7f)*2**shift;
      shift+=7;
    }while(byte&0x80);
    if(!size||offset+size>data.length)return false;
    offset+=size;
  }
  return true;
}

async function seedGeoFile(root,runtimeDir,name,validate){
  const bundled=join(root,'assets','mihomo-geo',name), canonical=join(runtimeDir,name);
  if(!existsSync(bundled)||await validate(canonical))return;
  if(!await validate(bundled))throw new ConfigError('便携包内置的地理规则数据库不完整，请重新解压。');
  const temporary=canonical+'-'+randomUUID()+'.tmp';
  try{
    await copyFile(bundled,temporary);
    await rename(temporary,canonical);
  }finally{await rm(temporary,{force:true}).catch(()=>{});}
}

async function prepareGeoDatabases(root,runtimeDir,config){
  // Mihomo gives explicit MMDB alternatives priority over its default file.
  const useDefault=config['geodata-mode']!==true&&!['Country.mmdb','geoip.db'].some(name=>existsSync(join(runtimeDir,name)));
  await Promise.all([
    useDefault?seedGeoFile(root,runtimeDir,geoDatabase,hasGeoDatabase):undefined,
    seedGeoFile(root,runtimeDir,'GeoSite.dat',hasGeoSite),
  ]);
}

function validationError(error){
  const diagnostic=[error.stderr,error.stdout].filter(Boolean).join('\n');
  if(/can't initial geoip|can't download mmdb|\bmmdb invalid\b/i.test(diagnostic))
    return 'Mihomo 的 GeoIP 数据库缺失或损坏，且下载失败。请检查数据库或使用完整便携包。';
  if(/can't initial geosite|can't download geosite/i.test(diagnostic))
    return 'Mihomo 无法加载 GeoSite 域名规则数据库，请检查数据库下载。';
  if(error.killed||error.code==='ETIMEDOUT')
    return 'Mihomo 配置校验超时，请检查订阅引用的外部规则集或地理数据库。';
  const rule=diagnostic.match(/\brules\[(\d+)\]/i);
  if(rule)return 'Mihomo 拒绝了配置中的第 '+(Number(rule[1])+1)+' 条规则，请检查该规则引用的目标和规则集。';
  const proxy=diagnostic.match(/\bproxies\[(\d+)\]/i);
  if(proxy)return 'Mihomo 拒绝了配置中的第 '+(Number(proxy[1])+1)+' 个节点，请检查该节点的协议和字段。';
  return 'Mihomo 配置校验失败。请检查节点字段、规则集和订阅内容。';
}

async function coreVersion(path){
  try{
    const {stdout}=await execFileAsync(path,['-v'],{windowsHide:true,timeout:5000,maxBuffer:4096});
    const version=stdout.match(/Mihomo[^\r\n]*?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i)?.[1];
    if(version)return version;
  }catch{}
  throw new ConfigError('无法读取当前 Mihomo 内核版本，请检查程序文件。');
}
const MIXED_PORT = 17890;
const API_PORT = 17891;

export async function coreListenerReady(network, controller) {
  const config = await controller('/configs');
  if (network !== 'tun') return Number(config?.['mixed-port']) === MIXED_PORT;
  // The restricted TUN broker returns only the TUN state for /configs.
  if (config?.tun?.enable !== true) return false;
  const version = await controller('/version');
  return typeof version?.version === 'string' && version.version.length > 0;
}
const IP_PROBE_BIND = '127.0.0.2';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function readWindowsEgress(helper){
  try{
    const {stdout}=await execFileAsync(helper,['--probe-egress'],{windowsHide:true,timeout:2500,maxBuffer:4096});
    return stdout.trim()||undefined;
  }catch{return undefined;}
}

async function assertPortFree(port) {
  const probe = createServer();
  try {
    await new Promise((resolve, reject) => {
      probe.once('error', reject);
      probe.listen(port, '127.0.0.1', resolve);
    });
  } catch {
    throw new ConfigError(`本机端口 ${port} 已被占用，请关闭其他代理软件或占用该端口的程序。`);
  } finally {
    if (probe.listening) await new Promise(resolve => probe.close(resolve));
  }
}

function portOpen(port) {
  return new Promise(resolve => {
    const socket = tcpConnect({ host: '127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.setTimeout(500, () => { socket.destroy(); resolve(false); });
  });
}

export function prepareCoreConfig(config, secret, exitName, network = 'system', networkOptions) {
  const result = applyNetworkPreferences(config, networkOptions);
  for (const key of ['port', 'socks-port', 'redir-port', 'tproxy-port', 'listeners', 'external-ui', 'external-ui-url', 'external-controller', 'external-controller-tls', 'external-controller-unix', 'external-controller-pipe', 'external-controller-cors', 'authentication']) delete result[key];
  if (result.dns && typeof result.dns === 'object') delete result.dns.listen;
  result['mixed-port'] = MIXED_PORT;
  result['bind-address'] = '127.0.0.1';
  result['allow-lan'] = false;
  result['external-controller'] = `127.0.0.1:${API_PORT}`;
  result.secret = secret;
  result.tun = network === 'tun' ? { enable: true, stack: 'gvisor', 'auto-route': true, 'strict-route': true, 'auto-detect-interface': true, 'dns-hijack': ['any:53'] } : { enable: false };
  if (network === 'tun') result.dns = { ...(result.dns || {}), enable: true, 'enhanced-mode': 'fake-ip', nameserver: result.dns?.nameserver || ['https://1.1.1.1/dns-query'] };
  if (result.sniffer?.enable) {
    const skipped = result.sniffer['skip-src-address'] ?? [];
    result.sniffer = { ...result.sniffer, 'skip-src-address': [...new Set([...skipped, IP_PROBE_BIND+'/32'])] };
  }
  result.mode = 'rule';
  if (exitName && Array.isArray(result.rules)) result.rules.unshift(
    `DOMAIN,${IP_HOST},${exitName}`, `DOMAIN,cp.cloudflare.com,${exitName}`,
    `SRC-IP-CIDR,${IP_PROBE_BIND}/32,${exitName}`,
  );
  return result;
}

export const ROUTING_MODES = new Set(['rule', 'global', 'direct']);

export async function applyCoreMode(mode, exitName, request) {
  if (!ROUTING_MODES.has(mode)) throw new ConfigError('未知代理模式。');
  if (mode === 'global') {
    if (!exitName) throw new ConfigError('全局模式需要已选落地节点。');
    await request('PUT', '/proxies/GLOBAL', { name: exitName });
  }
  await request('PATCH', '/configs', { mode });
}

export async function consumeCoreLogStream(stream, onEntry) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end).trim(); pending = pending.slice(end + 1);
        if (!line) continue;
        try {
          const item = JSON.parse(line);
          if (typeof item.type === 'string' && typeof item.payload === 'string') onEntry(item.type, item.payload);
        } catch { /* Ignore a malformed log frame. */ }
      }
      if (pending.length > 64 * 1024) pending = '';
    }
  } finally { reader.releaseLock(); }
}

export class CoreManager {
  constructor(root, dataDir, { corePath } = {}) {
    this.root = root;
    this.dataDir = dataDir;
    this.runtimeDir = join(dataDir, 'runtime');
    this.corePath = corePath ?? (existsSync(join(root, 'mihomo.exe')) ? join(root, 'mihomo.exe') : join(root, 'third_party', 'mihomo', 'mihomo.exe'));
    this.bundledCorePath=this.corePath;
    this.installedCoreVersion=bundledVersion;
    this.connecting=false;
    this.updatingCore=false;
    this.proxyHelper = existsSync(join(root, 'ProxySettings.exe')) ? join(root, 'ProxySettings.exe') : join(root, 'native', 'bin', 'ProxySettings.exe');
    this.tunBroker=new TunBroker(root,this.proxyHelper,{bundledCorePath:this.bundledCorePath});
    this.proxySnapshot = join(dataDir, 'proxy-state.bin');
    this.child = null;
    this.sessionId = null;
    this.secret = null;
    this.frontName = null;
    this.exitName = null;
    this.lastError = '';
    this.recoveryNotice = '';
    this.mode = 'rule';
    this.logEvents = [];
    this.logSequence = 0;
    this.logAbort = null;
    this.logStreamActive = false;
  }

  async helper(command, ...args) {
    try {
      const { stdout } = await execFileAsync(this.proxyHelper, [command, ...args], { windowsHide: true, timeout: 5000, maxBuffer: 4096 });
      return stdout.trim();
    } catch { throw new ConfigError('Windows 系统代理操作失败，请确认程序可访问当前用户的代理设置。'); }
  }

  async recover() {
    const updated=await readInstalledCore(this.dataDir);
    if(updated){this.corePath=updated.path;this.installedCoreVersion=updated.version;}
    const result = await this.helper('restore', String(MIXED_PORT), this.proxySnapshot);
    if (result === 'RESTORED') this.recoveryNotice = '检测到上次运行未正常退出，已恢复原系统代理设置。';
    if (result === 'SKIPPED') this.recoveryNotice = '上次运行后系统代理已由其他程序改动，未覆盖其设置。';
    if (result === 'NONE' && await this.helper('status', String(MIXED_PORT)) === 'OURS') this.recoveryNotice = '检测到本程序代理仍启用，但缺少恢复记录；请在 Windows 系统设置中手动检查代理。';
  }

  connectionState() {
    return {
      connected: Boolean(this.child && this.child.exitCode === null && !this.child.killed),
      sessionId:this.sessionId,
    };
  }

  async status() {
    const systemProxy = await this.helper('status', String(MIXED_PORT));
    return {
      ...this.connectionState(),
      systemProxy,
      frontName: this.frontName,
      exitName: this.exitName,
      lastError: this.lastError,
      recoveryNotice: this.recoveryNotice,
      port: MIXED_PORT,
      mode: this.mode,
      coreVersion: this.installedCoreVersion,
      tunCoreVersion: bundledVersion,
      logStreamActive: this.logStreamActive,
    };
  }

  refreshProbeInterface() {
    if(!this.egressQuery){
      this.egressQuery=readWindowsEgress(this.tunBroker.pipeClient).then(name=>{
        this.directInterface=name;
        this.egressCheckedAt=Date.now();
        return name;
      }).finally(()=>{this.egressQuery=null;});
    }
    return this.egressQuery;
  }

  async probeInterface() {
    if(!this.connectionState().connected||this.network!=='tun')return undefined;
    const name=this.directInterface&&Date.now()-this.egressCheckedAt<5000?
      this.directInterface:await this.refreshProbeInterface();
    if(!name)throw new ConfigError('当前没有可用于独立测速的出口网卡。');
    return name;
  }

  async switchRoute(choices, scope) {
    const previous = this.connectionState();
    if(!previous.connected||this.liveRouteScope!==scope)
      throw new ConfigError('当前连接使用另一份订阅配置，请断开后应用最新订阅。');
    const {proxies} = await this.controller('GET','/proxies');
    const changes = choices.filter(([group,name])=>proxies?.[group]?.now!==name);
    if(changes.some(([group,name])=>!proxies?.[group]?.now||!proxies[group].all?.includes(name)))
      throw new ConfigError('当前内核未加载所选节点，请断开后重新连接。');
    const applied=[];
    const set = (group,name)=>this.controller('PUT','/proxies/'+encodeURIComponent(group),{name});
    try{
      for(const [group,name] of changes){
        if(this.sessionId!==previous.sessionId)throw new ConfigError('连接状态已改变，请重试。');
        await set(group,name);
        applied.push(group);
      }
      if(this.sessionId!==previous.sessionId)throw new ConfigError('连接状态已改变，请重试。');
      return async ()=>{
        if(this.sessionId===previous.sessionId)for(const group of applied.reverse())await set(group,proxies[group].now);
      };
    }catch(error){
      if(this.sessionId===previous.sessionId)for(const group of applied.reverse())await set(group,proxies[group].now).catch(()=>{});
      throw error;
    }
  }

  async connect(config,frontName,exitName,options){
    if(this.updatingCore||this.connecting)throw new ConfigError('正在连接或更新内核，请稍候。');
    this.connecting=true;
    try{return await this.startConnection(config,frontName,exitName,options);}
    finally{this.connecting=false;}
  }

  async startConnection(config, frontName, exitName, { overrideProxy = true, mode = 'rule', network = 'system', networkOptions, liveRouteScope, liveRouteChoices } = {}) {
    if (this.child && this.child.exitCode === null) throw new ConfigError('链路已经连接，请先断开。');
    const [proxyState]=await Promise.all([
      this.helper('status', String(MIXED_PORT)),assertPortFree(MIXED_PORT),assertPortFree(API_PORT),
    ]);
    if(network==='tun'&&!(await this.tunBroker.status()).installed)throw new ConfigError('TUN service is not installed. Click Install TUN; startup never installs or elevates automatically.');
    if (proxyState === 'OURS') throw new ConfigError('检测到未恢复的本程序系统代理，请重新启动客户端进行恢复。');
    await mkdir(this.runtimeDir, { recursive: true });
    this.secret = randomUUID();
    const prepared = prepareCoreConfig(config, this.secret, exitName, network, networkOptions);
    try{await prepareGeoDatabases(this.root,this.runtimeDir,prepared);}
    catch(error){
      if(error instanceof ConfigError)throw error;
      throw new ConfigError('无法准备 Mihomo 的本地地理规则数据库，请检查数据目录的写入权限。');
    }
    const configPath = join(this.runtimeDir, 'active.yaml');
    await writeFile(configPath, YAML.stringify(prepared, { lineWidth: 0 }), 'utf8');
    if(network==='tun'){
      try{
        await execFileAsync(this.bundledCorePath,['-t','-f',configPath,'-d',this.runtimeDir],{
          windowsHide:true,timeout:15000,maxBuffer:64*1024,
        });
      }catch(error){throw new ConfigError(validationError(error));}
    }
    // Save the Windows egress before the TUN route becomes the default.
    if(network==='tun')await this.refreshProbeInterface();
    // In system mode the normal Mihomo launch parses the same configuration
    // before exposing its controller and proxy listener.
    const child = network==='tun'?await this.tunBroker.start(prepared):spawn(this.corePath, ['-f', configPath, '-d', this.runtimeDir], { cwd: this.runtimeDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let startupOutput='',startupComplete=false,spawnError;
    function capture(chunk){
      startupOutput=(startupOutput+chunk.toString()).slice(-65536);
    }
    if(network==='system'){
      child.stdout.on('data',capture);child.stderr.on('data',capture);
      child.once('error',error=>{spawnError=error;});
    }else{child.stdout.resume();child.stderr.resume();}
    this.child = child;this.network=network;this.sessionId=randomUUID();
    child.once('exit', () => {
      if (this.child === child) {
        this.child = null;this.sessionId=null;
        if(startupComplete)this.lastError = 'Mihomo 意外退出；系统代理保持启用，避免静默直连。请点击断开并检查配置。';
      }
    });
    try {
      let ready=false;
      const deadline=Date.now()+(network==='tun'?8000:15000);
      while(Date.now()<deadline&&!spawnError&&child.exitCode===null&&!child.killed){
        if(await portOpen(MIXED_PORT)){
          const signal = AbortSignal.timeout(network === 'tun' ? 800 : 400);
          if(await coreListenerReady(network, path=>this.controller('GET',path,undefined,signal)).catch(()=>false)){
            ready=true;break;
          }
        }
        await wait(30);
      }
      if(!ready){
        if(spawnError)throw new ConfigError('无法启动 Mihomo，请检查内核文件或重新解压客户端。');
        if(child.exitCode!==null&&network==='system'){
          if(!child.stdout.readableEnded||!child.stderr.readableEnded)await wait(20);
          throw new ConfigError(validationError({stdout:startupOutput}));
        }
        const reason=validationError({stdout:startupOutput,killed:network==='system'&&Date.now()>=deadline});
        throw new ConfigError(network==='system'?reason:'Mihomo 启动失败或监听端口未就绪。');
      }
      this.liveRouteScope = liveRouteScope;
      if(liveRouteChoices?.length)await this.switchRoute(liveRouteChoices,liveRouteScope);
      if(mode!=='rule')await applyCoreMode(mode,exitName,(method,path,body)=>this.controller(method,path,body));
      this.mode=mode;
      if (network === 'system') await this.helper('enable', String(MIXED_PORT), this.proxySnapshot);
      startupComplete=true;
    }catch(error){
      child.kill();
      if(this.child===child){this.child=null;this.sessionId=null;}
      throw error;
    }finally{
      if(network==='system'){
        child.stdout.off('data',capture);child.stderr.off('data',capture);
        child.stdout.resume();child.stderr.resume();
      }
    }
    this.startLogFeed();
    this.frontName = frontName;
    this.exitName = exitName;
    this.previousTelemetry = null;
    this.lastError = '';
    return this.status();
  }

  async setSystemProxy(enabled, override = false) {
    if (enabled) {
      if (!this.child || this.child.exitCode !== null) throw new ConfigError('请先连接链路，再启用系统代理。');
      const state = await this.helper('status', String(MIXED_PORT));
      if (state === 'OURS') return this.status();
      if (existsSync(this.proxySnapshot)) await this.helper('restore', String(MIXED_PORT), this.proxySnapshot);
      await this.helper('enable', String(MIXED_PORT), this.proxySnapshot);
    } else await this.helper('restore', String(MIXED_PORT), this.proxySnapshot);
    return this.status();
  }

  async disconnect() {
    if (this.logAbort) this.logAbort.abort();
    this.logAbort = null; this.logStreamActive = false;
    let restoreError;
    try { await this.helper('restore', String(MIXED_PORT), this.proxySnapshot); }
    catch (error) { restoreError = error; }
    if (this.child) {
      const child = this.child;
      this.child = null;
      child.kill();
      if (child.exitCode === null) await Promise.race([
        new Promise(resolve => child.once('exit', resolve)),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]);
    }
    this.frontName = null; this.exitName = null; this.sessionId=null; this.lastError = '';
    if (restoreError) throw restoreError;
    return this.status();
  }

  async version(network){return coreVersion(network==='tun'?this.bundledCorePath:this.corePath);}

  async updateCore(tag){
    if(this.child?.exitCode===null||this.connecting||this.updatingCore)
      throw new ConfigError('请在断开连接后更新内核。');
    this.updatingCore=true;
    try{
      const current=await this.version();
      if(compareVersions(tag,current)<=0)throw new ConfigError('当前内核已是最新。');
      const updated=await installCoreUpdate(this.dataDir,tag,coreVersion);
      this.corePath=updated.path;
      this.installedCoreVersion=updated.version;
      return updated.version;
    }finally{this.updatingCore=false;}
  }
  async checkProxy(name, signal) {
    if (!this.child || this.child.exitCode !== null) throw new ConfigError('请先连接链路。');
    try {
      const data=await this.controller('GET',`/proxies/${encodeURIComponent(name)}/delay?url=${encodeURIComponent('https://cp.cloudflare.com/generate_204')}&timeout=5000`,undefined,signal);
      if (!Number.isFinite(data.delay)) throw new Error('unavailable');
      return { available: true, delay: data.delay };
    } catch { return { available: false, delay: null }; }
  }

  async controller(method, path, body, signal) {
    signal?.throwIfAborted();
    if (!this.child || this.child.exitCode !== null || !this.secret) throw new ConfigError('请先连接链式代理。');
    if(this.network==='tun')return this.tunBroker.controller(method,path,body,signal);
    const response = await fetch(`http://127.0.0.1:${API_PORT}${path}`, {
      method, headers: { Authorization: `Bearer ${this.secret}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: signal ? AbortSignal.any([signal,AbortSignal.timeout(7000)]) : AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new ConfigError('Mihomo 控制接口操作失败，请检查连接状态。');
    return response.status === 204 ? null : response.json();
  }

  async setMode(mode, exitName = this.exitName) {
    try { await applyCoreMode(mode, exitName, (method, path, body) => this.controller(method, path, body)); }
    catch (error) { if (error instanceof ConfigError) throw error; throw new ConfigError('代理模式切换失败，请检查内核状态。'); }
    this.mode = mode;
    return this.status();
  }

  async getRules(signal) {
    const data = await this.controller('GET', '/rules', undefined, signal);
    return Array.isArray(data?.rules) ? data.rules.map(rule => ({ index: rule.index, type: rule.type, payload: rule.payload, target: rule.proxy })) : [];
  }

  appendLog(level, message) {
    if (!['debug', 'info', 'warning', 'error'].includes(level)) return;
    this.logEvents.push({ seq: ++this.logSequence, time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      level, message: redactDiagnostic(message).slice(0, 2000) });
    if (this.logEvents.length > 500) this.logEvents.splice(0, this.logEvents.length - 500);
  }

  readLogs(since = 0) {
    const cursor = Number.isFinite(Number(since)) ? Number(since) : 0;
    return { connected: Boolean(this.child && this.child.exitCode === null), streamActive: this.logStreamActive,
      latest: this.logSequence, entries: this.logEvents.filter(item => item.seq > cursor).slice(-200) };
  }

  clearLogs() { this.logEvents = []; return { latest: this.logSequence }; }

  startLogFeed() {
    if(this.network==='tun'){if(this.logAbort)this.logAbort.abort();const abort=new AbortController();this.logAbort=abort;(async()=>{try{while(!abort.signal.aborted){for(const line of await this.tunBroker.logs())this.appendLog("info",line);this.logStreamActive=true;await new Promise(done=>setTimeout(done,750));}}catch{}finally{if(this.logAbort===abort)this.logStreamActive=false;}})();return;}
    if (this.logAbort) this.logAbort.abort();
    const abort = new AbortController(); this.logAbort = abort;
    (async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${API_PORT}/logs?level=info`, {
          headers: { Authorization: `Bearer ${this.secret}` }, signal: abort.signal,
        });
        if (!response.ok || !response.body) return;
        this.logStreamActive = true;
        await consumeCoreLogStream(response.body, (level, message) => this.appendLog(level, message));
      } catch { /* A disconnected log stream is reported as a status, not fabricated log data. */ }
      finally { if (this.logAbort === abort) { this.logStreamActive = false; this.logAbort = null; } }
    })();
  }

  async checkChainDelay(signal) {
    signal?.throwIfAborted();
    if (!this.child || this.child.exitCode !== null) throw new ConfigError('请先连接链式代理。');
    if (this.mode === 'direct') throw new ConfigError('直连模式绕过链路，请切换到规则或全局模式后检测。');
    if (this.mode === 'rule') {
      const rules = await this.getRules(signal);
      const forced = rules.find(rule => String(rule.type).toUpperCase() === 'DOMAIN' && rule.payload === 'cp.cloudflare.com');
      if (!forced || forced.target !== this.exitName) throw new ConfigError('无法确认测试请求会经过链式出口，未报告延迟。');
    } else if (this.mode === 'global') {
      const selection = await this.controller('GET', '/proxies/GLOBAL', undefined, signal);
      if (selection?.now !== this.exitName) throw new ConfigError('全局出口不是所选链式节点，未报告延迟。');
    }
    return measureWarmRoute(MIXED_PORT,signal);
  }

  async telemetry() {
    if (!this.child || this.child.exitCode !== null) return { available: true, connected: false, upload: 0, download: 0, uploadSpeed: 0, downloadSpeed: 0, connections: 0, memory: null };
    try {
      const data = await this.controller('GET', '/connections');
      const proxies = await this.controller('GET', '/proxies');
      const clean = name => name?.replace(/^Duo (Front|Back) · (?:· )*/, '') || null;
      const selected = name => clean(proxies?.proxies?.[name]?.now ?? name);
      const actual = name => { const seen = new Set(); while (proxies?.proxies?.[name]?.now && !seen.has(name)) { seen.add(name); name = proxies.proxies[name].now; } return clean(name); };
      const now = Date.now(), previous = this.previousTelemetry;
      const upload = Number(data.uploadTotal), download = Number(data.downloadTotal);
      const seconds = previous ? Math.max(0.1, (now - previous.time) / 1000) : 1;
      const result = { available: true, connected: true, upload, download, connections: data.connections?.length || 0, memory: Number.isFinite(data.memory) ? data.memory : null, frontActual: actual(this.frontName), exitActual: actual(this.exitName), frontSelected: selected(this.frontName), exitSelected: selected(this.exitName),
        uploadSpeed: previous ? Math.max(0, (upload - previous.upload) / seconds) : 0, downloadSpeed: previous ? Math.max(0, (download - previous.download) / seconds) : 0 };
      this.previousTelemetry = { time: now, upload, download }; return result;
    } catch { return { available: false }; }
  }
  async exitInfo({family}={}) {
    if(!this.child||this.child.exitCode!==null)throw new ConfigError('Connect before checking the software exit.');
    return queryExitInfo(async (url,{family:version}) => {
      const {hostname}=new URL(url);
      const address=await resolveExitAddress(hostname,version,dnsUrl=>directJson(dnsUrl,{
        timeout:4000,headers:{Accept:'application/dns-json'},
        agent:new HttpsAgent({keepAlive:false,proxyEnv:{https_proxy:`http://127.0.0.1:${MIXED_PORT}`,no_proxy:''}}),
      }));
      const authority=(version===6?'['+address+']':address)+':443';
      const agent=new HttpsAgent({keepAlive:false});
      agent.createConnection=(_,done)=>{
        const request=httpRequest({host:'127.0.0.1',port:MIXED_PORT,localAddress:IP_PROBE_BIND,
          method:'CONNECT',path:authority,headers:{Host:authority},agent:false});
        request.setTimeout(5000,()=>request.destroy(new Error('Proxy connection timed out')));
        request.on('error',done);
        request.once('connect',(response,socket,head)=>{
          if(response.statusCode!==200){socket.destroy();done(new Error('Proxy refused the address family'));return;}
          if(head.length)socket.unshift(head);
          done(null,tlsConnect({socket,servername:hostname}));
        });
        request.end();
      };
      return directJson(url,{agent,maxBytes:65536});
    }, { family, scope: this.mode === 'direct' ? 'software-direct' : 'proxy' });
  }
  async checkExitIp() {
    if (!this.child || this.child.exitCode !== null) throw new ConfigError('请先连接链路。');
    try {
      const { families } = await this.exitInfo();
      const ip = families.ipv4.ip || families.ipv6.ip;
      if (!ip) throw new Error('bad response');
      return ip;
    } catch { throw new ConfigError('出口 IP 检测失败，请检查前置、后置节点和网络连通性。'); }
  }
}
