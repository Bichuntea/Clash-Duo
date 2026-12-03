#!/usr/bin/env node
import {downloadOptions,nativeSubscriptionFetcher,subscriptionTitle} from './subscription-download.js';
import { CLIENT_VERSION, DEFAULT_PREFERENCES, preferencePatch, manualProxy, delayRounds, checkUpdate, localExitInfo, directJson } from './client-features.js';
import { createServer } from 'node:http';
import { text as streamText } from 'node:stream/consumers';
import { randomUUID, createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { domainToASCII, fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { CoreManager, ROUTING_MODES } from './core-manager.js';
import { measureSelectedRoute, ProbeSession } from './diagnostics.js';
import { loadOriginalSource } from './source-input.js';
import { classifyBackInput, loadBackNodes } from './back-input.js';
import { generateConfig } from './generate.js';
import { parseYaml } from './parse.js';
import { ConfigError } from './errors.js';
import { downloadClientUpdate } from './core-update.js';
import { createUpdateStatus } from './update-status.js';
import { redactDiagnostic } from './redact.js';
import { inspectGroups, buildProductRoute, materializeProviders, applyGroupChoice } from './product-routing.js';

const MAX_BODY = 8 * 1024 * 1024;
const PROBE_BATCH_WIDTH = 4;
const TUN_PROBE_CONCURRENCY = 16;
async function mapProbes(names,limit,run) {
  const results=new Array(names.length);
  let next=0;
  async function worker(){
    while(next<names.length){
      const index=next++;
      results[index]={name:names[index],...await run(names[index],index)};
    }
  }
  await Promise.all(Array.from({length:Math.min(limit,names.length)},worker));
  return results;
}
const root = fileURLToPath(new URL('..', import.meta.url));

function candidates(config) {
  if (!Array.isArray(config.proxies)) throw new ConfigError('前置配置缺少 proxies 节点列表。');
  const nodes = config.proxies.filter(node => node && typeof node.name === 'string' && node.name.trim() && typeof node.type === 'string' && !node['dialer-proxy']);
  if (!nodes.length) throw new ConfigError('没有可独立连接的前置节点。');
  return nodes;
}

function inferFront(config) {
  const refs = [...new Set(config.proxies.map(node => node?.['dialer-proxy']).filter(Boolean))];
  if (refs.length === 1 && candidates(config).some(node => node.name === refs[0])) return refs[0];
  return candidates(config).length === 1 ? candidates(config)[0].name : null;
}

function send(response, status, object) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(object));
}

function describeRule(rule, index) {
  const parts = String(rule).split(',');
  const type = parts.shift() || 'UNKNOWN';
  const hasOption = ['no-resolve', 'src', 'dst'].includes(parts.at(-1));
  if (hasOption) parts.pop();
  const target = parts.pop() || '';
  return { index, type, payload: parts.join(',') || '—', target };
}

function subscriptionRules(item, config) {
  const counts = new Map();
  const suppressed = new Set(item.ruleEdits?.removed ?? []);
  const added = (item.ruleEdits?.added ?? []).map(rule => ({
    id: rule.id,
    raw: [rule.type, rule.match, rule.target].join(','),
  }));
  const base = (Array.isArray(config.rules) ? config.rules : []).map(raw => {
    const occurrence = (counts.get(raw) ?? 0) + 1;
    counts.set(raw, occurrence);
    return { id: 'source-' + createHash('sha256').update(String(raw)).digest('hex') + '-' + occurrence, raw };
  }).filter(rule => !suppressed.has(rule.id));
  return [...added, ...base];
}

function parseCustomRule(input) {
  const type = String(input.type ?? '').toUpperCase();
  let match = String(input.match ?? '').trim();
  const target = String(input.target ?? '').toUpperCase();
  if (!['DIRECT','REJECT','PROXY'].includes(target)) throw new ConfigError('请选择代理、直连或拒绝。');
  if (['IP-CIDR','IP-CIDR6'].includes(type)) {
    const [address, length, extra] = match.split('/');
    const version = type === 'IP-CIDR6' ? 6 : 4;
    if (extra !== undefined || address.includes('%') || isIP(address) !== version || !/^\d{1,3}$/.test(length ?? '') || Number(length) > (version === 6 ? 128 : 32))
      throw new ConfigError('请输入有效的 CIDR，例如 ' + (version === 6 ? '2001:db8::/32。' : '192.0.2.0/24。'));
  } else if (!['DOMAIN','DOMAIN-SUFFIX','DOMAIN-KEYWORD'].includes(type) || !/^[\p{L}\p{N}._-]{1,253}$/u.test(match)) {
    throw new ConfigError('请输入有效的域名或域名关键词。');
  } else if (type !== 'DOMAIN-KEYWORD') {
    match = domainToASCII(match.replace(/\.$/,''));
    if (match.length>253 || !match.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)))
      throw new ConfigError('请输入有效的域名，例如 example.com。');
  }
  return { id: 'custom-' + randomUUID(), type, match, target };
}

async function body(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new ConfigError('请求必须使用 JSON。');
  const chunks = []; let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new ConfigError('输入超过 8 MiB 限制。');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('object required');
    return value;
  } catch { throw new ConfigError('请求 JSON 无效。'); }
}

export async function createNativeService({ dataDir = process.env.LIAN_DATA_DIR || join(root, 'data'), runtime = new CoreManager(root, dataDir, {corePath:process.env.LIAN_CORE_PATH||undefined}), fetcher, diagnose = measureSelectedRoute, probeFactory = options => new ProbeSession(options), fetchJson = directJson, directIp = options => localExitInfo(fetchJson,options), dailyUpdates=false, fetchUpdateArchive=fetch } = {}) {
  await runtime.recover();
  let source = null, frontName = null, importNotice = '';
  try {
    source = parseYaml(await readFile(join(dataDir, 'source.yaml'), 'utf8'), '已保存配置');
    frontName = (await readFile(join(dataDir, 'front-name.txt'), 'utf8')).trim();
    try { importNotice = await readFile(join(dataDir, 'import-notice.txt'), 'utf8'); } catch { }
    if (!source.proxies?.some(node => node.name === frontName)) throw new ConfigError('已保存的前置节点不存在，请重新导入。');
  } catch (error) {
    if (error.code !== 'ENOENT') importNotice = '已保存的前置配置无法读取，请重新导入。';
    source = null; frontName = null;
  }
  const catalogPath = join(dataDir, 'subscriptions.json');
  const modePath = join(dataDir, 'mode.txt');
  const preferencesPath = join(dataDir, 'preferences.json');
  let preferences = { ...DEFAULT_PREFERENCES };
  try { preferences = { ...preferences, ...JSON.parse(await readFile(preferencesPath, 'utf8')) }; } catch { }
  if (!preferences.updateManifestUrl) preferences.updateManifestUrl = DEFAULT_PREFERENCES.updateManifestUrl;
  delete preferences.autoCheckUpdates;
  if(!Number.isInteger(preferences.delayRounds)||preferences.delayRounds<1||preferences.delayRounds>10)preferences.delayRounds=DEFAULT_PREFERENCES.delayRounds;
  let desiredMode = 'rule';
  try { const savedMode = (await readFile(modePath, 'utf8')).trim(); if (ROUTING_MODES.has(savedMode)) desiredMode = savedMode; }
  catch (error) { if (error.code !== 'ENOENT') importNotice = '代理模式设置无法读取，已使用规则模式。'; }
  let catalog = { version: 1, items: [], selectedFrontId: null, selectedBackId: null };
  try {
    const saved = JSON.parse(await readFile(catalogPath, 'utf8'));
    if (saved.version === 1 && Array.isArray(saved.items)) catalog = saved;
  } catch (error) {
    if (error.code !== 'ENOENT') importNotice = '订阅目录无法读取，请检查本地数据文件。';
  }
  if (!catalog.items.some(item => item.role === 'front') && source && frontName) {
    const id = randomUUID();
    catalog.items.push({ id, role: 'front', kind: 'yaml', content: YAML.stringify(source), label: '已导入的加速配置', selectedName: frontName, error: '', updatedAt: new Date().toISOString() });
    catalog.selectedFrontId = id;
  }
  const selectedKey = role => role === 'front' ? 'selectedFrontId' : 'selectedBackId';
  const selectedItem = role => catalog.items.find(item => item.id === catalog[selectedKey(role)] && item.role === role);
  function selectDefaultSubscription(role) {
    if (selectedItem(role)) return false;
    const now = Date.now() / 1000;
    const item = catalog.items.find(candidate => {
      if (candidate.role !== role || candidate.error || !candidate.nodes?.length) return false;
      const {expire, total, upload = 0, download = 0} = candidate.usage || {};
      return !(expire > 0 && expire <= now) && !(total > 0 && upload + download >= total);
    });
    if (!item) return false;
    const targets = [...item.nodes, ...(item.groups || [])];
    if (!targets.some(target => target.name === item.selectedName)) {
      item.selectedName = item.nodes[0].name;
      item.selectedMember = null;
    }
    catalog[selectedKey(role)] = item.id;
    return true;
  }
  const safeSummary = item => ({ id: item.id, role: item.role, kind: item.kind, label: item.label,
    origin: item.kind.includes('url') ? '远程订阅' : item.kind === 'uri' ? '节点链接' : '本地内容',
    nodes: (item.nodes || []).map(node => ({ name: node.name, type: node.type })),
    groups: item.groups || [], usage: item.usage || null,
    selectedMember: item.selectedMember || null,
    selectedName: item.selectedName || null, selected: catalog[selectedKey(item.role)] === item.id,
    selectionInvalid: Boolean(item.selectionInvalid),
    error: item.error || '', errorCode:item.errorCode||'', downloadFailed:Boolean(item.error), downloadMode:downloadOptions(item.downloadOptions).downloadMode, updatedAt: item.updatedAt || null });
  let uiRevision=0,catalogRevision=0;
  async function saveCatalog() {
    uiRevision++;
    catalogRevision++;
    await mkdir(dataDir, { recursive: true });
    const temporary = catalogPath + '.tmp';
    await writeFile(temporary, JSON.stringify(catalog), 'utf8');
    await rename(temporary, catalogPath);
  }
  async function parseItem(item) {
    const options=downloadOptions(item.downloadOptions);item.downloadOptions=options;
    const remote=item.kind.includes('url');
    let primaryResponse=remote, remoteTitle='';
    if(options.downloadMode==='software'&&!(await runtime.status()).connected)throw new ConfigError('本软件代理未连接，请先连接或选择其他下载方式。');
    const transport=fetcher||nativeSubscriptionFetcher(root,options.downloadMode);
    const direct=fetcher||nativeSubscriptionFetcher(root,'direct');
    const trackedFetch = async (...args) => {
      const [url,init]=args;const headers={...init.headers};const response = await transport(url,{...init,headers});
      if(primaryResponse&&response.ok){
        primaryResponse=false;
        remoteTitle=subscriptionTitle(response.headers);
      }
      const raw = response.headers?.get('subscription-userinfo');
      if (raw) {
        const values = Object.fromEntries(raw.split(';').map(pair => pair.trim().split('=')));
        item.usage = Object.fromEntries(['upload', 'download', 'total', 'expire'].filter(key => Number.isFinite(Number(values[key]))).map(key => [key, Number(values[key])]));
      }
      return response;
    };
    trackedFetch.userAgent=options.userAgent==='custom'?options.customUserAgent:'clash.meta';
    trackedFetch.direct=async(url,init)=>direct(url,init);trackedFetch.direct.userAgent=trackedFetch.userAgent;
    if (item.role === 'front') {
      const kind = remote?'subscription':classifyBackInput(item.content);
      const parsed = ['proxy', 'node'].includes(kind) ? { config: { proxies: await loadBackNodes(item.content, 'auto', trackedFetch) }, notice: '' } : await loadOriginalSource(item.content, trackedFetch);
      if (!parsed.yaml) parsed.yaml = YAML.stringify(parsed.config);
      parsed.config = await materializeProviders(parsed.config, trackedFetch); parsed.yaml = YAML.stringify(parsed.config);
      item.yaml = parsed.yaml;
      item.nodes = candidates(parsed.config).map(node => ({ name: node.name, type: node.type }));
      item.groups = inspectGroups(parsed.config).groups;
      item.notice = parsed.notice;
    } else {
      const mode = item.kind === 'back-snapshot-url' ? 'subscription' : item.kind === 'back-url' ? 'subscription' : item.kind === 'uri' ? 'auto' : item.kind === 'back-yaml' ? 'auto' : item.kind;
      const imported = ['subscription', 'subscription-yaml'].includes(classifyBackInput(item.content, mode === 'auto' ? 'auto' : mode)) ? await loadOriginalSource(item.content, trackedFetch) : null;
      const resolved = imported ? await materializeProviders(imported.config, trackedFetch) : null;
      const nodes = resolved ? resolved.proxies : await loadBackNodes(item.content, mode, trackedFetch);
      if (new Set(nodes.map(node => node.name)).size !== nodes.length) throw new ConfigError('节点名称重复，无法安全选择。');
      item.nodes = nodes;
      try { const config = resolved || parseYaml(item.content, '订阅'); item.groupsConfig = config['proxy-groups'] || []; item.groups = inspectGroups({ proxies: nodes, 'proxy-groups': item.groupsConfig }).groups; }
      catch { item.groups = []; }
    }
    if(item.autoLabel&&remoteTitle)item.label=remoteTitle;
    item.errorCode = '';
    item.error = ''; 
    item.selectionInvalid = false;
    item.updatedAt = new Date().toISOString();
    if (item.selectedName && ![...item.nodes, ...(item.groups || [])].some(node => node.name === item.selectedName)) { item.selectionInvalid = true; item.error = '原选节点已失效，请重新选择。'; }
    if (item.selectedMember && !(item.groups || []).find(group => group.name === item.selectedName)?.manualNodes.includes(item.selectedMember)) { item.selectionInvalid = true; item.error = '原选组内节点已失效，请重新选择。'; }
  }
  for (const item of catalog.items) {
    if (item.role !== 'front' && item.role !== 'back') continue;
    if (Array.isArray(item.nodes) && (item.role !== 'front' || item.yaml)) {
      try {
        if (item.role === 'front') item.groups = inspectGroups(parseYaml(item.yaml, '订阅')).groups;
        else item.groups = inspectGroups({ proxies: item.nodes, 'proxy-groups': item.groupsConfig || [] }).groups;
      } catch { item.groups = []; item.error = '已保存订阅解析失败，请刷新或重新导入。'; }
      if (item.error && item.selectedName && ![...item.nodes, ...item.groups].some(node => node.name === item.selectedName)) item.selectionInvalid = true;
      continue;
    }
    if(item.kind.includes('url')){item.nodes=[];item.error=item.error||'请手动刷新订阅。';continue;}
    try { await parseItem(item); } catch { item.error = '订阅读取失败，请刷新或检查来源。'; item.nodes = []; }
  }
  const defaultFront = selectDefaultSubscription('front');
  const defaultBack = selectDefaultSubscription('back');
  if (defaultFront || defaultBack) await saveCatalog();
  const catalogState = () => ({ items: catalog.items.map(safeSummary), selectedFrontId: catalog.selectedFrontId, selectedBackId: catalog.selectedBackId });
  function ruleEditor(item, config) {
    const rows = subscriptionRules(item, config);
    return {
      label: item.label,
      revision: createHash('sha256').update(JSON.stringify([item.id, rows])).digest('hex'),
      entries: rows.map((rule,index) => ({ ...describeRule(rule.raw, index), id: rule.id })),
    };
  }
  let savingRules = false;
  const selectedRoute = (role, candidate, name, forceNormal = false, live = false) => {
    const front = role === 'front' ? { ...candidate, selectedName: name } : selectedItem('front');
    const back = role === 'back' ? { ...candidate, selectedName: name } : selectedItem('back');
    const routeType = forceNormal ? 'normal' : preferences.routeType;
    if (front?.selectedName && (routeType === 'normal' || back?.selectedName)) {
      if (front.error || (routeType !== 'normal' && back.error)) throw new ConfigError('所选订阅存在错误，请刷新后重试。');
      const backConfig = back ? { proxies: back.nodes, 'proxy-groups': back.groupsConfig || [] } : null;
      if (back && back.kind === 'back-yaml') { try { backConfig['proxy-groups'] = parseYaml(back.content, '订阅')['proxy-groups'] || []; } catch { } }
      const frontConfig = parseYaml(front.yaml, '加速订阅');
      if (front.ruleEdits?.removed?.length && Array.isArray(frontConfig.rules))
        frontConfig.rules = subscriptionRules(front, frontConfig).filter(rule => rule.id.startsWith('source-')).map(rule => rule.raw);
      for (const [item, config] of [[front, frontConfig], [back, backConfig]]) if (item?.selectedMember && config) {
        const group = config['proxy-groups']?.find(value => value.name === item.selectedName);
        if (group?.type === 'select') applyGroupChoice(config, group.name, item.selectedMember);
      }
            const route = buildProductRoute(frontConfig, front.selectedName, backConfig, back?.selectedName, routeType, { live });
      if(live)route.liveScope=JSON.stringify([routeType,front.id,front.updatedAt,...(routeType==='chain'?[back.id,back.updatedAt]:[])]);
      if (front.ruleEdits?.added?.length) {
        route.config.rules = [
          ...front.ruleEdits.added.map(({type,match,target}) =>
            [type, match, target === 'PROXY' ? route.exitName : target].join(',')),
          ...route.config.rules,
        ];
        route.yaml = YAML.stringify(route.config);
      }
      return route;
    }
    throw new ConfigError(routeType === 'normal' ? '请先选择加速节点或代理组。' : '请先选择加速与落地节点或代理组。');
  };
  const token = randomUUID();
  const pendingFront = new Map();
  const pendingBack = new Map();
  const updates=await createUpdateStatus(dataDir,
    kind=>kind==='core'?JSON.stringify(['system',runtime.installedCoreVersion??null]):JSON.stringify([CLIENT_VERSION,preferences.updateManifestUrl]),
    async kind=>{
      const result=await checkUpdate(kind,preferences.updateManifestUrl,{fetchJson,
        currentVersion:kind==='core'&&runtime.version?await runtime.version('system'):undefined});
      return kind==='core'?{...result,network:'system'}:result;
    });
  const activeChecks = new Map();let connectionGeneration=0;let downloadingClient=false;let removingTun=false;let selectingNode=false;
  async function measureOne(input, signal) {
    const state = await runtime.status();
    const candidate = input.id ? catalog.items.find(item => item.id === input.id) : selectedItem(input.kind);
    if (['front','back'].includes(input.kind) && candidate && (input.name || candidate.selectedName)) {
      const name = input.name || candidate.selectedName;
      const config = input.kind === 'front' ? parseYaml(candidate.yaml, '订阅') : {proxies:candidate.nodes,'proxy-groups':candidate.groupsConfig||[]};
      if(name===candidate.selectedName&&candidate.selectedMember)applyGroupChoice(config,name,candidate.selectedMember);
      const route = buildProductRoute(config,name,null,null,'normal');
      return diagnose({corePath:runtime.corePath||join(root,'mihomo.exe'),...route,kind:input.kind,signal,networkOptions:preferences});
    }
    if(input.kind==='chain')return preferences.routeType==='chain' && state.connected && desiredMode!=='direct' ? runtime.checkChainDelay(signal) : diagnose({corePath:runtime.corePath||join(root,'mihomo.exe'),...selectedRoute(),kind:'chain',signal,networkOptions:preferences});
    if(['front','back'].includes(input.kind))throw new ConfigError('请先选择要检测的节点或分组。');
    throw new ConfigError('未知的检测类型。');
  }
  const probeSessions=new Map();
  const probeState=()=>runtime.connectionState?runtime.connectionState():runtime.status();
  async function closeProbe(id){const entry=probeSessions.get(id);if(!entry)return;probeSessions.delete(id);clearTimeout(entry.timer);await entry.session.close();}
  async function probeSpec(input){const state=await probeState();let config,frontName,exitName,roots,choices={};
    const item=input.id?catalog.items.find(value=>value.id===input.id):selectedItem(input.kind);
    const targets=input.allAtOnce?input.batchNames:input.batchTargets;
    if(targets){
      const available=new Set(item?.nodes?.map(node=>node.name));
      if(!item||item.role!==input.kind||!Array.isArray(targets)||!targets.length||targets.length>1000||targets.some(name=>!available.has(name)))
        throw new ConfigError('批量测速节点无效，请重新选择。');
      config=input.kind==='front'?parseYaml(item.yaml,'Probe'):{proxies:item.nodes,'proxy-groups':item.groupsConfig||[]};
      roots=[...new Set(targets)];frontName=exitName=roots[0];
    }
    else if(input.kind==='chain'){
      ({config,frontName,exitName}=selectedRoute());
      roots=[exitName];
      if(state.connected&&runtime.controller&&config['proxy-groups'].some(group=>group.type!=='select'))
        choices=(await runtime.controller('GET','/proxies'))?.proxies||{};
    }
    else if(['front','back'].includes(input.kind)&&item){const name=input.name||item.selectedName;config=input.kind==='front'?parseYaml(item.yaml,'Probe'):{proxies:item.nodes,'proxy-groups':item.groupsConfig||[]};if(name===item.selectedName&&item.selectedMember)applyGroupChoice(config,name,item.selectedMember);roots=[name];frontName=exitName=name;}
    else throw new ConfigError('Select a diagnostic target first.');
    let probeUrl;
    if(input.allAtOnce&&input.group){
      const configured=config['proxy-groups']?.find(group=>group.name===input.group)?.url;
      if(typeof configured==='string'){
        try{const url=new URL(configured);if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)probeUrl=url.href;}catch{}
      }
    }
    const interfaceName=await runtime.probeInterface?.();
    return {corePath:runtime.corePath||join(root,'mihomo.exe'),config,frontName,exitName,roots,choices,kind:input.kind,interfaceName,
      slots:input.batchNames&&!input.allAtOnce?PROBE_BATCH_WIDTH:1,nativeDelay:input.allAtOnce===true,probeUrl,networkOptions:preferences};
  }
  const measurementIdentity=async input=>{
    const item=input.id?catalog.items.find(value=>value.id===input.id):selectedItem('front');
    const isolated=input.allAtOnce||(input.kind==='chain'&&preferences.routeType==='normal');
    return createHash('sha256').update(JSON.stringify([
      input.allAtOnce?[item?.id,item?.updatedAt,item?.error]:
        isolated?[item?.id,item?.updatedAt,item?.selectedName,item?.selectedMember]:
          [connectionGeneration,(await probeState()).sessionId,desiredMode,catalogRevision,input.id],
      preferences.network,preferences.routeType,preferences.ipv6,preferences.dnsOverride?preferences.dnsYaml:null,
    ])).digest('hex');
  };
  function clientState(state){
    return {...state,uiRevision,frontConfigured:Boolean(selectedItem('front')),frontName:selectedItem('front')?.selectedName||null,
      backName:selectedItem('back')?.selectedName||null,mode:desiredMode,preferences,updates:updates.snapshot(),
      connectionGeneration,networkSettingsState:state.connected?'applied':'next-connect',importNotice,...catalogState()};
  }
  const server = createServer(async (request, response) => {
    if (request.headers['x-lian-token'] !== token) { send(response, 403, { error: '会话令牌无效。', code:'LOCAL_SESSION_AUTH', scope:'local' }); return; }
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (request.method === 'GET' && url.pathname === '/state') {
        send(response,200,clientState(await runtime.status()));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/logs') {
        const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
        send(response, 200, runtime.readLogs ? runtime.readLogs(since) : { connected: false, streamActive: false, latest: 0, entries: [] });
        return;
      }
      if (request.method !== 'POST') { send(response, 404, { error: '未知接口。' }); return; }
      const fileImport = url.pathname === '/item/add-file';
      if (fileImport && request.headers['content-type'] !== 'application/yaml')
        throw new ConfigError('请选择 .yaml 或 .yml 文件。');
      const input = fileImport ? {role:url.searchParams.get('role'),label:url.searchParams.get('label'),
        input:await streamText(request)} : await body(request);
      if(url.pathname==='/tun/status'){send(response,200,runtime.tunBroker?await runtime.tunBroker.status():{installed:false});
      }else if(url.pathname==='/tun/install'){
        if(removingTun)throw new ConfigError('正在卸载 TUN 组件，请稍候。');
        if(!runtime.tunBroker)throw new ConfigError('TUN installer unavailable.');
        send(response,200,await runtime.tunBroker.install());
      }else if(url.pathname==='/tun/uninstall'){
        if(!runtime.tunBroker?.uninstall)throw new ConfigError('TUN 组件卸载程序不可用。');
        if(removingTun)throw new ConfigError('正在卸载 TUN 组件，请稍候。');
        removingTun=true;
        try{
          if(runtime.connecting||(preferences.network==='tun'&&(await runtime.status()).connected))
            throw new ConfigError('请先断开虚拟网卡连接，再卸载 TUN 组件。');
          const removed=await runtime.tunBroker.uninstall();
          if(preferences.network==='tun'){
            preferences={...preferences,network:'system'};
            uiRevision++;connectionGeneration++;
            await writeFile(preferencesPath,JSON.stringify(preferences),'utf8');
          }
          send(response,200,removed);
        }finally{removingTun=false;}
      }else if (url.pathname === '/preferences') {
        if(removingTun&&input.network==='tun')throw new ConfigError('正在卸载 TUN 组件，请稍候。');
                const {next,networkChanged}=preferencePatch(preferences,input);const before=await runtime.status();
        if(removingTun&&input.network==='tun')throw new ConfigError('正在卸载 TUN 组件，请稍候。');
        if(networkChanged){for(const job of activeChecks.values())job.controller.abort();await runtime.disconnect();connectionGeneration++;}preferences=next;uiRevision++;
        await mkdir(dataDir,{recursive:true});await writeFile(preferencesPath,JSON.stringify(preferences),'utf8');
        send(response,200,{...preferences,reconnectRequired:networkChanged&&before.connected,applied:networkChanged?'next-connect':'unchanged'});
      } else if (url.pathname === '/telemetry') {
        send(response, 200, runtime.telemetry ? await runtime.telemetry() : { available: false });
      } else if (url.pathname === '/ip') {
        if(input.family&&!['ipv4','ipv6'].includes(input.family))throw new ConfigError('Unknown IP address family.');
        const state=await runtime.status(),generation=connectionGeneration,session=state.sessionId;
        const info=state.connected?{...await runtime.exitInfo({family:input.family}),scope:desiredMode==='direct'?'software-direct':'proxy',scopeLabel:desiredMode==='direct'?'软件直连出口':'所选链路出口'}:await directIp({family:input.family});
        const latest=await runtime.status();if(generation!==connectionGeneration||state.connected!==latest.connected||session!==latest.sessionId){send(response,409,{error:'出口状态已改变，请重新刷新。',code:'EXIT_STATE_CHANGED'});return;}
        send(response,200,{...info,connectionGeneration:generation});
      } else if (url.pathname === '/updates/check') {
        if(!['core','software'].includes(input.kind))throw new ConfigError('未知更新类型。');
        await updates.check(input.kind);
        const result=updates.snapshot()[input.kind];
        if(!result)throw new ConfigError('更新设置已改变，请重新检查。');
        send(response,200,result);
      } else if (url.pathname === '/updates/download-client') {
        const offer=updates.current('software');
        if(offer?.result!=='update-available'||!offer.asset||input.version!==offer.remoteVersion)
          throw new ConfigError('请先检查客户端更新。');
        if(downloadingClient)throw new ConfigError('正在下载客户端更新。');
        downloadingClient=true;
        try{
          const file=await downloadClientUpdate(dataDir,offer,{fetchArchive:fetchUpdateArchive});
          if(updates.current('software')===offer)await updates.record('software',{...offer,file});
          send(response,200,{...updates.snapshot().software,file});
        }catch(error){
          if(error instanceof ConfigError)throw error;
          throw new ConfigError('客户端下载失败：'+redactDiagnostic(error.message));
        }finally{downloadingClient=false;}
      } else if (url.pathname === '/updates/install-core') {
        if(preferences.network==='tun')throw new ConfigError('TUN 服务使用固定内核。请切换到系统代理模式后更新。');
        const offered=updates.current('core');
        if(offered?.result!=='update-available'||offered.network!=='system'||input.version!==offered.remoteVersion)
          throw new ConfigError('请先检查内核更新。');
        if(!runtime.updateCore||activeChecks.size||probeSessions.size)
          throw new ConfigError('请等待其他内核操作完成后再更新。');
        try{
          const version=await runtime.updateCore(offered.remoteVersion);
          const result={...offered,currentVersion:version,result:'installed',message:'Mihomo 内核更新完成。'};
          await updates.record('core',result);send(response,200,result);
        }catch(error){
          if(error instanceof ConfigError)throw error;
          throw new ConfigError('Mihomo 内核更新失败：'+redactDiagnostic(error.message));
        }
      } else if(url.pathname==='/checks/finish'){await closeProbe(String(input.operationId||''));send(response,200,{closed:true});
      } else if (url.pathname === '/checks/cancel') {
        const id=String(input.operationId||'');
        const jobs=id?[activeChecks.get(id)].filter(Boolean):[...activeChecks.values()];
        for(const job of jobs)job.controller.abort();
        await Promise.all((id?[id]:[...probeSessions.keys()]).map(closeProbe));
        send(response,200,{cancelled:jobs.length>0});
      } else if (fileImport || url.pathname === '/item/manual' || url.pathname === '/item/add') {
        if(url.pathname==='/item/manual'){const node=manualProxy(input);input.input=YAML.stringify({proxies:[node]});input.label=node.name;}
        const role = input.role;
        if (role !== 'front' && role !== 'back') throw new ConfigError('请选择加速节点或落地节点。');
        const content = String(input.input ?? '').trim();
        if (fileImport && !content) throw new ConfigError('YAML 文件为空。');
        if (fileImport && /^[a-z][a-z+.-]*:\/\//i.test(content)) throw new ConfigError('文件内容必须为 YAML。');
        if (!fileImport && (!content || content.length > MAX_BODY)) throw new ConfigError('请输入订阅地址、节点链接或 YAML 内容。');
        const isHttp=/^https?:\/\//i.test(content);
        if(input.subscriptionLink===true&&!isHttp)throw new ConfigError('请输入 HTTP 或 HTTPS 订阅地址。');
        const isUrl = isHttp && (input.subscriptionLink === true || classifyBackInput(content) === 'subscription');
        const kind = role === 'front' ? (isUrl ? 'front-url' : 'yaml') :
          (isUrl ? (input.snapshot === true ? 'back-snapshot-url' : 'back-url') : /^(ss|ssr|vmess|vless|trojan|hysteria2?|tuic|socks5?|https?):\/\//i.test(content) ? 'uri' : 'back-yaml');
        const requestedLabel = String(input.label ?? '').trim().slice(0, 60);
        const genericLabel = (role === 'front' ? '加速订阅 ' : '落地订阅 ') + (catalog.items.filter(value => value.role === role).length + 1);
        const manualLabel=!/:\/\/|[?&](?:token|key|password|auth)=/i.test(requestedLabel) ? requestedLabel : '';
        const item = { id: randomUUID(), role, kind, content, label: manualLabel || genericLabel, autoLabel:isUrl&&!manualLabel,
          selectedName: null, error: '', nodes: [], downloadOptions:downloadOptions(input.downloadOptions) };
        await parseItem(item);
        catalog.items.push(item);
        selectDefaultSubscription(role);
        await saveCatalog();
        send(response, 200, { item: safeSummary(item), ...catalogState() });
      } else if(url.pathname==='/item/download-options'){
        const item=catalog.items.find(value=>value.id===input.id);if(!item||!item.kind.includes('url'))throw new ConfigError('请选择远程订阅。');
        if(input.downloadOptions){item.downloadOptions=downloadOptions(input.downloadOptions);await saveCatalog();}
        send(response,200,{downloadOptions:downloadOptions(item.downloadOptions)});
      } else if (url.pathname === '/item/select') {
        const item = catalog.items.find(value => value.id === input.id);
        if (!item) throw new ConfigError('订阅条目不存在。');
        if (item.error && !item.selectionInvalid) throw new ConfigError(item.error);
        const name = String(input.name ?? '');
        if (![...(item.nodes || []), ...(item.groups || [])].some(node => node.name === name)) throw new ConfigError('所选节点或代理组不存在，请先刷新订阅。');
        const group = (item.groups || []).find(value => value.name === input.group);
        if (group && !group.manualNodes?.includes(name)) throw new ConfigError('该节点由自动组管理，请选择自动组。');
        if(selectingNode||runtime.connecting)throw new ConfigError('节点正在切换或连接，请稍候。');
        selectingNode=true;
        try{
          const key=selectedKey(item.role), previousId=catalog[key];
          const previous={selectedName:item.selectedName,selectedMember:item.selectedMember,error:item.error,selectionInvalid:item.selectionInvalid};
          const next={selectedName:group?.type==='select'?group.name:name,selectedMember:group?.type==='select'?name:null,error:'',selectionInvalid:false};
          const connected=(await probeState()).connected;
          let undo;
          if(connected&&(item.role==='front'||preferences.routeType==='chain')){
            if(previousId!==item.id||!runtime.switchRoute)
              throw new ConfigError('当前连接使用另一份订阅配置，请断开后切换订阅。');
            const route=selectedRoute(item.role,{...item,...next},next.selectedName,false,true);
            undo=await runtime.switchRoute(route.choices,route.liveScope);
          }
          Object.assign(item,next);
          catalog[key]=item.id;
          try{await saveCatalog();}
          catch(error){
            Object.assign(item,previous);
            catalog[key]=previousId;
            await undo?.().catch(()=>{});
            throw error;
          }
          if(undo)connectionGeneration++;
          send(response,200,catalogState());
        }finally{selectingNode=false;}
      } else if (url.pathname === '/item/refresh') {
        const item = catalog.items.find(value => value.id === input.id);
        if (!item) throw new ConfigError('订阅条目不存在。');
        const updated = structuredClone(item);
        await parseItem(updated);
        Object.assign(item, updated, { ruleEdits: item.ruleEdits });
        selectDefaultSubscription(item.role);
        await saveCatalog(); send(response, 200, { item: safeSummary(item), ...catalogState() });
      } else if (url.pathname === '/item/remove') {
        const item = catalog.items.find(value => value.id === input.id);
        if (!item) throw new ConfigError('订阅条目不存在。');
        if (catalog[selectedKey(item.role)] === item.id) { await runtime.disconnect(); catalog[selectedKey(item.role)] = null; }
        catalog.items = catalog.items.filter(value => value.id !== item.id);
        selectDefaultSubscription(item.role);
        await saveCatalog(); send(response, 200, catalogState());
      } else if (url.pathname === '/catalog') {
        send(response, 200, catalogState());
      } else if (url.pathname === '/mode') {
        connectionGeneration++;
        const mode = String(input.mode ?? '');
        if (!ROUTING_MODES.has(mode)) throw new ConfigError('未知代理模式。');
        const state = await runtime.status();
        if (state.connected) await runtime.setMode(mode, state.exitName);
        await mkdir(dataDir, { recursive: true }); await writeFile(modePath, mode + '\n', 'utf8');
        desiredMode = mode; send(response, 200, { mode });
      } else if (url.pathname === '/rules') {
        const item = selectedItem('front');
        const config = item && !item.error ? parseYaml(item.yaml, '加速订阅') : null;
        const editor = config ? ruleEditor(item, config) : null;
        const state = await runtime.status();
        const entries = state.connected && runtime.getRules ? await runtime.getRules() :
          (editor?.entries ?? []);
        const ruleCount = editor?.entries.length ?? 0;
        send(response, 200, { frontSelected: Boolean(item?.selectedName), backSelected: Boolean(selectedItem('back')?.selectedName),
          ruleCount,
          ruleProviderCount: config?.['rule-providers'] ? Object.keys(config['rule-providers']).length : 0,
          mode: desiredMode, connected: state.connected, entries, editor, hasRouting: ruleCount > 0,
          explanation: desiredMode === 'direct' ? '直连模式绕过链式节点。' : desiredMode === 'global' ? '全局模式强制使用所选链式出口。' :
            ruleCount ? '规则模式使用当前配置中的分流规则，代理目标经链式出口。' : '当前没有分流规则；规则模式下流量统一经链式出口。' });
      } else if (url.pathname === '/rules/add' || url.pathname === '/rules/remove') {
        const item = selectedItem('front');
        if (!item || item.error) throw new ConfigError('请先选择可用的加速订阅。');
        const editor = ruleEditor(item, parseYaml(item.yaml, '加速订阅'));
        if (savingRules || input.revision !== editor.revision) throw new ConfigError('规则列表已变更，请刷新后重试。');
        const previous = item.ruleEdits;
        const edits = { added: [...(previous?.added ?? [])], removed: [...(previous?.removed ?? [])] };
        if (url.pathname === '/rules/add') edits.added.unshift(parseCustomRule(input));
        else {
          if (!editor.entries.some(rule => rule.id === input.ruleId)) throw new ConfigError('规则已不存在，请刷新后重试。');
          if (input.ruleId.startsWith('custom-')) edits.added = edits.added.filter(rule => rule.id !== input.ruleId);
          else edits.removed.push(input.ruleId);
        }
        savingRules = true;
        item.ruleEdits = edits;
        try { await saveCatalog(); }
        catch (error) { item.ruleEdits = previous; throw error; }
        finally { savingRules = false; }
        send(response, 200, { saved: true });
      } else if (url.pathname === '/logs/clear') {
        send(response, 200, runtime.clearLogs ? runtime.clearLogs() : { latest: 0 });
      } else if (url.pathname === '/front/inspect') {
        const parsed = await loadOriginalSource(input.input, fetcher || nativeSubscriptionFetcher(root,'direct'));
        const list = candidates(parsed.config);
        const id = randomUUID();
        pendingFront.clear();
        pendingFront.set(id, parsed);
        send(response, 200, { selectionId: id, suggested: inferFront(parsed.config), notice: parsed.notice,
          nodes: list.map(node => ({ name: node.name, type: node.type })) });
      } else if (url.pathname === '/front/select') {
        const item = pendingFront.get(input.selectionId);
        if (!item) throw new ConfigError('前置候选已过期，请重新解析。');
        const name = String(input.name ?? '');
        if (!candidates(item.config).some(node => node.name === name)) throw new ConfigError('请从列表选择有效前置节点。');
        const preview = 'name: Preview Exit\ntype: socks5\nserver: exit.example\nport: 1080\n';
        generateConfig(item.config, { frontName: name, backYaml: preview });
        await runtime.disconnect();
        await mkdir(dataDir, { recursive: true });
        await writeFile(join(dataDir, 'source.yaml'), item.yaml, 'utf8');
        await writeFile(join(dataDir, 'front-name.txt'), name, 'utf8');
        await writeFile(join(dataDir, 'import-notice.txt'), item.notice, 'utf8');
        source = item.config; frontName = name; importNotice = item.notice;
        pendingFront.clear(); pendingBack.clear();
        send(response, 200, { ok: true });
      } else if (url.pathname === '/back/inspect') {
        if (!source) throw new ConfigError('请先导入并选择前置节点。');
        const kind = classifyBackInput(String(input.input ?? ''), input.kind ?? 'auto');
        const mode = kind === 'snapshot' ? 'subscription' : kind;
        const nodes = await loadBackNodes(String(input.input ?? ''), mode, fetcher || nativeSubscriptionFetcher(root,'direct'));
        if (kind === 'subscription' && new Set(nodes.map(node => node.name)).size !== nodes.length) throw new ConfigError('订阅节点名称重复，无法安全选择。');
        const id = randomUUID();
        if (pendingBack.size >= 10) pendingBack.delete(pendingBack.keys().next().value);
        pendingBack.set(id, { nodes, kind, url: kind === 'subscription' ? String(input.input).trim() : null });
        send(response, 200, { selectionId: id, nodes: nodes.map(node => ({ name: node.name, type: node.type })),
          notice: kind === 'subscription' ? '连接前会重新读取订阅并精确匹配名称；更新后请断开重连。' : '' });
      } else if (url.pathname === '/connect') {
        if(removingTun&&preferences.network==='tun')throw new ConfigError('正在卸载 TUN 组件，请稍候。');
        if (input.catalog === true) {
          if(selectingNode)throw new ConfigError('节点正在切换，请稍候。');
          const route = selectedRoute(undefined,undefined,undefined,false,true);
          const connected = await runtime.connect(route.config, route.frontName, route.exitName, { overrideProxy:true, mode:desiredMode, network:preferences.network, networkOptions:preferences,liveRouteScope:route.liveScope,liveRouteChoices:route.choices });connectionGeneration++;
          send(response,200,input.includeState===true?clientState(connected):connected); return;
        }
        if (!source) throw new ConfigError('请先选择前置节点。');
        const item = pendingBack.get(input.selectionId);
        if (!item) throw new ConfigError('后置候选已过期，请重新解析。');
        const name = String(input.name ?? '');
        const selected = item.nodes.filter(node => node.name === name);
        if (selected.length !== 1) throw new ConfigError('请从列表选择一个后置节点。');
        let node = selected[0];
        if (item.kind === 'subscription') {
          const latest = await loadBackNodes(item.url, 'subscription', fetcher);
          const matches = latest.filter(candidate => candidate.name === name);
          if (matches.length !== 1) throw new ConfigError('所选后置节点已消失或名称重复，请重新读取订阅。');
          node = matches[0];
        }
        const generated = generateConfig(source, { frontName, backYaml: YAML.stringify(node) });
        const state = await runtime.connect(generated.config, generated.frontName, generated.exitName, { overrideProxy: input.overrideProxy === true, mode: desiredMode });
        send(response, 200, { ...state, selectedBackName: name });
      } else if (url.pathname === '/disconnect') {
        const stopped=await runtime.disconnect();connectionGeneration++;
        send(response,200,input.includeState===true?clientState(stopped):stopped);
      } else if (url.pathname === '/proxy') {
        send(response, 200, await runtime.setSystemProxy(input.enabled === true, input.overrideProxy === true));
      } else if (url.pathname === '/check') {
        if(input.kind==='ip'){const state=await runtime.status();if(!state.connected)throw new ConfigError('出口 IP 检测需要先连接链路。');send(response,200,{message:`${desiredMode==='direct'?'直连出口':'链式出口'} IP：${await runtime.checkExitIp()}`});return;}
        const names=input.batchNames;
        if((names!==undefined||input.allAtOnce)&&(!Array.isArray(names)||!names.length||names.length>(input.allAtOnce?1000:PROBE_BATCH_WIDTH)||
          new Set(names).size!==names.length||names.some(name=>typeof name!=='string'||!name)||
          !['front','back'].includes(input.kind)||!input.id))throw new ConfigError('批量测速节点无效，请重新选择。');
        const id=String(input.operationId||randomUUID());if(!/^[a-zA-Z0-9-]{1,80}$/.test(id))throw new ConfigError('检测任务 ID 无效。');
        if(activeChecks.has(id))throw new ConfigError('该检测任务已在运行。');
        const job={controller:new AbortController()};activeChecks.set(id,job);
        const disconnected=()=>{if(!response.writableEnded)job.controller.abort();};response.on('close',disconnected);
        let localSession=null,entry=null,payload,status=200,concurrency=names?.length??1;
        try{
          const identity=await measurementIdentity(input);
          let measure;
          if(diagnose!==measureSelectedRoute)measure=(signal,name)=>measureOne(name?{...input,name}:input,signal);
          else if(input.allAtOnce){
            const spec=await probeSpec(input);
            if(spec.interfaceName)concurrency=TUN_PROBE_CONCURRENCY;
            localSession=probeFactory(spec);
            await localSession.open(job.controller.signal).catch(error=>{if(!job.controller.signal.aborted)throw error;});
            measure=(signal,name)=>localSession.measureNative(signal,name);
          }
          else{entry=probeSessions.get(id);if(entry){clearTimeout(entry.timer);if(entry.identity!==identity||entry.kind!==input.kind||entry.itemId!==input.id){await closeProbe(id);throw new ConfigError('Diagnostic batch changed; start again.');}}
            else{
              if(names?.length>1&&!input.batchTargets)throw new ConfigError('批量测速已结束，请重新开始。');
              const spec=await probeSpec(input);
              const session=probeFactory(spec);
              if(input.batchTargets){entry={identity,kind:input.kind,itemId:input.id,session,roots:spec.roots,slots:spec.slots};probeSessions.set(id,entry);}
              else localSession=session;
            }
            if(names&&entry&&(names.length>entry.slots||names.some(name=>!entry.roots.includes(name))))
              throw new ConfigError('所选节点超出当前批量测速范围。');
            const session=entry?entry.session:localSession;
            measure=(signal,name,slot)=>session.measure(signal,name??(entry?input.name:session.defaultRoot),slot);
          }
          const rounds=preferences.delayRounds;
          const run=(name,slot)=>delayRounds(signal=>measure(signal,name,slot),{
            rounds,signal:job.controller.signal,concurrency:!input.allAtOnce&&diagnose===measureSelectedRoute&&(!names||names.length===1)?2:1,
          });
          const result=names?{results:await mapProbes(names,concurrency,run)}:await run();
          if(identity!==await measurementIdentity(input)){status=409;payload={code:'MEASUREMENT_STATE_CHANGED',error:'The selected node or session changed. Test again.'};}
          else payload={...result,operationId:id,identity};
        }finally{response.off('close',disconnected);if(localSession)await localSession.close();if(entry){if(job.controller.signal.aborted)await closeProbe(id);else{entry.timer=setTimeout(()=>closeProbe(id).catch(()=>{}),10000);entry.timer.unref();}}activeChecks.delete(id);}
        send(response,status,payload);
      } else send(response, 404, { error: '未知接口。' });
    } catch (error) {
      send(response, error instanceof ConfigError ? 400 : 500, { code:error.code,scope:error.scope,httpStatus:error.httpStatus,error: error instanceof ConfigError ? redactDiagnostic(error.message) : '操作失败，请检查配置和网络。' });
    }
  });
  await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  if(dailyUpdates){
    const tick=()=>updates.daily();
    const startup=setTimeout(tick,1500).unref(),timer=setInterval(tick,60000).unref();
    server.once('close',()=>{clearTimeout(startup);clearInterval(timer);});
  }
  return { server, token, runtime, cancelChecks:async()=>{for(const job of activeChecks.values())job.controller.abort();await Promise.all([...probeSessions.keys()].map(closeProbe));}, port: server.address().port };
}

async function main() {
  const service = await createNativeService({dailyUpdates:true});
  process.stdout.write(`IPC_PORT=${service.port}\nIPC_TOKEN=${service.token}\n`);
  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    await service.cancelChecks();
    try { await service.runtime.disconnect(); } catch { }
    await new Promise(done => service.server.close(done));
    process.exit(0);
  }
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { if (chunk.includes('shutdown')) shutdown(); });
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  const pid = Number(process.env.LIAN_LAUNCHER_PID);
  if (Number.isInteger(pid) && pid > 0) setInterval(() => { try { process.kill(pid, 0); } catch { shutdown(); } }, 2000).unref();
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  main().catch(() => { process.stderr.write('原生客户端服务启动失败。\n'); process.exitCode = 1; });
}
