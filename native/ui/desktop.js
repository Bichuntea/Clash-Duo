import { runtimeArt } from './status-art.js';
import { drawIcons } from './icons.js';

const root = document.querySelector('#duo-review');
const windowEl = root.querySelector('.window');
const main = root.querySelector('.main');
const pageHead = Object.assign(document.createElement('header'),{className:'pagehead'});
const pageContent = Object.assign(document.createElement('div'),{className:'page-content',tabIndex:0});
pageContent.setAttribute('role','region');
main.append(pageHead,pageContent);
const workspace = root.querySelector('.workspace');
const statusFoot = root.querySelector('.status-foot');
const statusDot = Object.assign(document.createElement('span'),{className:'dot'});
const statusText = document.createTextNode('');
statusFoot.replaceChildren(statusDot,statusText);
const rateReadings = root.querySelectorAll('[data-rate]');
const dialogHost = Object.assign(document.createElement('div'),{className:'dialog-host'});
windowEl.append(dialogHost);
const bridge = window.chrome?.webview;
const desktopHost=bridge&&location.origin==='https://clashduo.invalid';
if(desktopHost){
  document.documentElement.dataset.desktopHost='';
  const keyboardFocus=active=>document.documentElement.toggleAttribute('data-keyboard-focus',active);
  window.addEventListener('keydown',()=>keyboardFocus(true),true);
  window.addEventListener('pointerdown',()=>keyboardFocus(false),true);
  window.addEventListener('blur',()=>keyboardFocus(false));
  for(let hit=10;hit<=14;hit++){
    const edge=Object.assign(document.createElement('div'),{className:'resize-edge'});
    edge.dataset.hit=hit;
    edge.setAttribute('aria-hidden','true');
    edge.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      event.preventDefault();
      bridge.postMessage({op:'resize',hit});
    });
    windowEl.append(edge);
  }
}
let firstSnapshot=true;
const titles = {home:'首页',subs:'订阅管理',rules:'规则与日志',settings:'设置'};
const ui = {page:'home', selector:'', group:-1, nodeSort:'original', panel:'', audit:'rules', ruleSearch:'',
  logSearch:'', level:'全部级别', logSnapshot:null, showIp:false, ipFamily:'IPv4', addType:0, liveRules:false};
const scroll = {rules:0,logs:0};
let model = {state:{preferences:{routeType:'chain'},items:[]},rules:[],logs:[],telemetry:{}};
let auditItems = [], noticeTimer, commandId = 0, pending = false;
let selectorOrder;
let choiceTrigger;
const waiters = new Map();
const edits = {};

const txt = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const icon = name => '<i data-lucide="'+name+'" aria-hidden="true"></i>';
const button = (label,action,cls='',lead='',disabled=false) => '<button type="button" class="action '+cls+'" data-act="'+txt(action)+'"'+(disabled?' disabled':'')+'>'+(lead?icon(lead):'')+'<span class="action-label">'+txt(label)+'</span></button>';
const segments = (name,key,options,value) => '<div class="segments" role="group" aria-label="'+txt(name)+'">'+options.map(([id,text])=>
  '<button type="button" aria-pressed="'+(id===value)+'" data-act="'+key+':'+txt(id)+'">'+txt(text)+'</button>').join('')+'</div>';
const head = (name,mark,action='') => '<div class="row-head"><h2 class="panel-title">'+icon(mark)+txt(name)+'</h2>'+action+'</div>';
const prefs = () => model.state.preferences ?? {};
const mode = () => prefs().routeType === 'normal' ? 'normal' : 'chain';
const chain = () => mode()==='chain';
const connected = () => Boolean(model.state.connected);
const roleText = role => role==='front'?'加速':'落地';
const items = role => (model.state.items ?? []).filter(item=>item.role===role&&
  (item.updatedAt||item.nodes?.length||!item.error));
const itemFor = role => items(role).find(item=>item.id===model.state[role==='front'?'selectedFrontId':'selectedBackId']);
const catalogFor = role => itemFor(role) ?? items(role)[0];
const measuring = key => model.measurementKeys?.includes(key)??false;
const formatBytes = value => {
  if(value==null)return '—';
  const units=['B','KB','MB','GB','TB'];
  let size=Number(value), step=0;
  while(size>=1024&&step<units.length-1){size/=1024;step++;}
  return Number(size.toFixed(step?2:0))+' '+units[step];
};
const shortDate = value => {
  const date=new Date(value);
  if(!value||isNaN(date))return '—';
  const pad=n=>String(n).padStart(2,'0');
  return pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());
};
const time = value => value ? shortDate(value).slice(6) : '';
const protocol = type => ({hysteria2:'HY2',hysteria:'HY','url-test':'AUTO',fallback:'FAILOVER','load-balance':'BALANCE',select:'SELECT'})[type] ??
  (type?.toUpperCase()||'—');
const nodeFor = role => {
  const item=itemFor(role), name=item?.selectedName;
  const group=item?.groups?.find(entry=>entry.name===name);
  const current=model.telemetry[role==='front'?'frontSelected':'exitSelected'];
  const actual=model.telemetry[role==='front'?'frontActual':'exitActual'];
  const visible=item?.selectedMember||(connected()&&current===name&&group?.nodes?.includes(actual)?actual:name);
  const node=item?.nodes?.find(entry=>entry.name===visible);
  return {name:visible||'选择节点',proto:protocol(node?.type??group?.type),delay:result(role)};
};
const result = key => {
  const label=model.delays?.[key]?.label;
  if(label==='超时')return '检测超时';
  if(label==='失败')return '检测失败';
  return !label||label==='未检测'||label==='尚未检测'?'-ms':label;
};
function delayMilliseconds(label) {
  const match=/^(\d+(?:\.\d+)?)\s*ms$/i.exec(label);
  return match?Number(match[1]):null;
}
function delayTone(label) {
  if(label==='检测超时'||label==='检测失败')return 'high';
  const ms=delayMilliseconds(label);
  if(ms===null)return 'neutral';
  if(ms<200)return 'low';
  if(ms<350)return 'medium';
  if(ms<500)return 'elevated';
  return 'high';
}
const delayBadge = (label, action) => action?'<button type="button" class="delay-badge measure" data-delay-tone="'+
  delayTone(label)+'" data-act="detail:'+action+'">'+txt(label)+'</button>':
  '<span class="delay-badge" data-delay-tone="'+delayTone(label)+'">'+txt(label)+'</span>';
const pref = (name,control) => '<div class="pref-row"><span>'+txt(name)+'</span>'+control+'</div>';
const toggle = (key,label,value) => '<input class="switch" type="checkbox" aria-label="'+txt(label)+'" data-pref="'+key+'"'+(value?' checked':'')+'>';
function select(key,label,options,value) {
  const choices=options.map(option=>Array.isArray(option)?option:[option,option]);
  const current=choices.find(([id])=>String(id)===String(value));
  const controlId='choice-'+key;
  return '<div class="choice-control"><button type="button" class="choice-trigger" data-choice-toggle data-pref="'+key+
    '" aria-label="'+txt(label)+'" aria-describedby="'+controlId+'-value" aria-expanded="false" aria-haspopup="listbox" aria-controls="'+controlId+
    '"><span id="'+controlId+'-value">'+txt(current?.[1]??value)+'</span><span class="import-chevron">'+icon('chevron-down')+
    '</span></button><div class="choice-options" id="'+controlId+'" popover="manual" role="listbox" aria-label="'+txt(label)+'">'+
    choices.map(([id,name])=>'<button type="button" class="choice-option" role="option" tabindex="-1" data-choice-value="'+txt(id)+
      '" aria-selected="'+(String(id)===String(value))+'"><span>'+txt(name)+'</span>'+
      (String(id)===String(value)?icon('check'):'')+'</button>').join('')+'</div></div>';
}
const choiceField = (key,label,options,value) => '<div class="import-field"><span class="form-label">'+txt(label)+'</span>'+
  select(key,label,options,value)+'</div>';

function nodeCard(role) {
  const n=nodeFor(role), source=itemFor(role)?.label ?? '尚未选择订阅';
  return '<article class="node '+(role==='back'?'exit':'')+'"><button class="node-core" data-act="selector:'+role+
    '" aria-haspopup="dialog" aria-label="选择'+roleText(role)+'节点，当前 '+txt(n.name)+'"><span class="node-lines">'+
    '<span class="node-role">'+roleText(role)+'节点 <span class="protocol">'+txt(n.proto)+'</span></span>'+
    '<strong class="node-name" title="'+txt(n.name)+'">'+txt(n.name)+'</strong><span class="node-sub" title="'+txt(source)+'">'+txt(source)+'</span></span>'+icon('chevron-down')+'</button>'+
    (chain()?'<div class="node-meta"><span class="small muted">独立延迟</span><span>'+delayBadge(n.delay,role)+
    ' <button class="measure" data-act="test:'+role+'"'+(measuring(role)?' disabled':'')+'>检测</button></span></div>':'')+'</article>';
}

const addressStatus = family => family?.stale?'上次结果':family?.reason==='no-ipv6-address'?'无 IPv6 地址':
  ({success:'成功',timeout:'超时','no-ipv6':'无路由','not-observed':'出口暂未确认',error:'检测失败'})[family?.status]??'尚未检测';
const familyFor = name => model.ip?.families?.[name.toLowerCase()];
let ipRefreshPending=false;
const ipRefreshing=()=>ipRefreshPending||model.ipBusy;
const ipUnavailable=()=>model.serviceReady===false;
const addressFor = family => family?.status==='success'?(family.ip||family.providerDetails?.ip||''):'';
function displayIp(address) {
  if(!address||ui.showIp)return address;
  if(!address.includes(':'))return address.split('.').slice(0,2).join('.')+'.••.••';
  // Expand compressed zeros before taking the first 64 bits. A dotted IPv4
  // suffix occupies the last two groups, which are always hidden here.
  const [prefix,suffix]=address.replace(/(?:\d{1,3}\.){3}\d{1,3}$/,'0:0').split('::');
  const left=prefix?prefix.split(':'):[];
  const right=suffix?suffix.split(':'):[];
  const groups=suffix===undefined?left:[...left,...Array(8-left.length-right.length).fill('0'),...right];
  return [...groups.slice(0,4),'••••','••••','••••','••••'].join(':');
}
const ipVisibilityButton = () => ['IPv4','IPv6'].some(key=>addressFor(familyFor(key)))?
  button(ui.showIp?'隐藏 IP':'显示 IP','ip-display','quiet ip-display'):'';
function ipRow(key) {
  const family=familyFor(key);
  const address=displayIp(addressFor(family));
  const value=address||(model.ipBusy?'检测中…':
    key==='IPv6'&&!prefs().ipv6&&!family?'未启用':addressStatus(family));
  const previous=family?.stale?'<span class="ip-cached" title="上次确认 · '+txt(shortDate(family.checkedAt))+'">上次</span>':'';
  return '<div class="ip-row"><span class="small muted">'+key+'</span><span class="ip-value'+
    (address?' mono ip-address" style="--ip-length:'+address.length:' small')+'" title="'+txt(value)+'">'+txt(value)+'</span>'+previous+'</div>';
}
function tickIpCountdown() {
  const countdown=main.querySelector('[data-ip-countdown]');
  if(!countdown)return;
  const remaining=Math.max(0,Math.ceil(((model.ipRefreshAt??0)-Date.now())/1000));
  const value=model.ipBusy?'正在刷新…':!prefs().autoRefreshIp?'自动刷新关闭':!remaining?'即将刷新':
    '下次刷新 '+String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
  if(countdown.textContent!==value)countdown.textContent=value;
}
function home() {
  const isChain=chain(), online=connected();
  const routeLink=(primary=false)=>'<span class="route-link'+(primary?' route-link-primary':'')+
    '" aria-hidden="true">'+icon('route-flow')+'</span>';
  const badge=online?'connected':'disconnected';
  const art='<span class="runtime-icon" aria-hidden="true"><img src="'+runtimeArt[mode()]+'" alt=""><img data-badge="'+badge+'" src="'+runtimeArt[badge]+'" alt=""></span>';
  const status=model.connectionPending?'连接中':online?'已连接':model.connectionFailed?'连接失败':'未连接';
  const network=prefs().network==='tun'?'虚拟网卡':'系统代理';
  const route=({global:'全局',direct:'直连'})[model.state.mode]??'规则';
  const networkLabel=network==='虚拟网卡'?'虚拟网卡（TUN）':network;
  const routeLabel=online?route+'路由':'待连接';
  const connectionSummary=networkLabel+' · '+routeLabel;
  const caption=network==='虚拟网卡'?'<span class="caption-full">'+txt(connectionSummary)+'</span><span class="caption-compact">TUN · '+txt(routeLabel)+'</span>':txt(connectionSummary);
  const exitLabel=!online?'本地网络':model.state.mode==='direct'?'软件直连出口':'当前代理路径';
  const sampled=[familyFor('IPv4')?.checkedAt,familyFor('IPv6')?.checkedAt].filter(Boolean).sort().at(-1);

  const exitSummary=exitLabel+' · '+(sampled?time(sampled)+' 更新':model.ipError||'尚未检测');
  const ipPanel='<section class="panel ip-panel">'+head('出口 IP','globe','<div class="sub-actions" style="margin:0">'+
    ipVisibilityButton()+button('刷新','ip-refresh','','refresh-cw',ipRefreshing()||ipUnavailable())+'</div>')+
    '<div class="ip-list">'+ipRow('IPv4')+ipRow('IPv6')+'</div><div class="ip-foot"><span class="small muted ip-summary" data-ip-countdown title="'+txt(exitSummary)+'"></span>'+
    '<div class="ip-foot-actions">'+(prefs().autoRefreshIp?button('关闭自动刷新','ip-auto-off','quiet','',ipUnavailable()):'')+
    button('归属详情','ip-detail','quiet')+'</div></div></section>';
  return '<section class="hero" data-off="'+!online+'" aria-label="连接与出口"><div class="connection-side"><div class="connection"><span class="power">'+art+
    '</span><div class="connection-copy"><div class="connection-label" aria-live="polite" title="'+status+'">'+status+
    '</div><div class="hero-caption" title="'+txt(connectionSummary)+'">'+caption+'</div></div></div>'+
    button(online?'断开连接':'连接','connect','connection-action')+'</div>'+ipPanel+'<div class="hero-options">'+
    '<div class="fieldset">网络'+segments('网络接管','network',[['系统代理','系统代理'],['虚拟网卡','虚拟网卡']],network)+'</div>'+
    '<div class="fieldset">路由'+segments('路由策略','route',[['规则','规则'],['全局','全局'],['直连','直连']],route)+'</div></div></section>'+
    '<section class="panel">'+head('连接路径','route',button('管理订阅','page:subs','quiet'))+
    '<div class="route-grid'+(isChain?' chain-route':'')+'" role="group" aria-label="本机到目标网站的路径"><div class="endpoint"><span class="endpoint-icon">'+
    icon('monitor')+'</span><span>本机</span></div>'+routeLink()+nodeCard('front')+
    (isChain?routeLink(true)+nodeCard('back'):'')+routeLink()+
    '<div class="endpoint"><span class="endpoint-icon">'+icon('globe')+'</span><span>目标网站</span></div></div>'+
    '<div class="route-foot"><span class="small muted">'+(isChain?'完整链路延迟':'当前线路延迟')+' '+
    delayBadge(result('chain'),'path')+'</span>'+button(isChain?'检测完整链路':'检测当前线路','test:path','','activity',measuring('chain'))+'</div></section>'+
    '<section class="panel">'+head('连接统计','activity')+'<div class="metric-grid">'+['活跃连接','累计上传','累计下载','内核内存']
    .map((label,i)=>'<div><strong data-metric="'+i+'">—</strong><span class="muted small">'+label+'</span></div>').join('')+'</div></section>';
}

function subCard(item) {
  const id=item.id, active=itemFor(item.role)?.id===id, usage=item.usage;
  const name=txt(item.label), origin=txt(item.origin)+' · '+(item.nodes?.length??0)+' 个节点';
  const updated=shortDate(item.updatedAt), expiry=usage?.expire?new Date(usage.expire*1000).toLocaleDateString('sv-SE'):'—';
  const expired=Boolean(usage?.expire&&usage.expire*1000<Date.now());
  const used=Number(usage?.upload??0)+Number(usage?.download??0), total=Number(usage?.total??0);
  const usedText=formatBytes(used), totalText=formatBytes(total);
  const flow=usage?(usedText.split(' ')[1]===totalText.split(' ')[1]?usedText.split(' ')[0]:usedText)+' / '+totalText:'—';
  const exhausted=total>0&&used>=total;
  const bar=total>0?'<div class="usage" aria-hidden="true"><span style="width:'+Math.max(0,Math.min(100,100*used/total))+'%"></span></div>':'';
  const selection=active&&!item.selectionInvalid?'<span class="tag">使用中</span>':
    '<button type="button" class="action" data-sub-id="'+txt(id)+'" data-act="sub-use"'+
    (item.nodes?.length&&(!item.error||item.selectionInvalid)?'':' disabled')+'>设为当前</button>';
  return '<article class="sub-card'+(item.role==='back'?' landing':'')+(exhausted?' exhausted':'')+'"><div class="sub-card-head">'+
    '<div><h3 title="'+name+'">'+name+'</h3><p class="small muted" title="'+origin+'">'+origin+'</p></div>'+selection+
    '</div><div class="sub-quota small"><span class="muted">流量</span><strong title="'+txt(flow)+'">'+txt(flow)+'</strong>'+bar+
    '</div><div class="sub-dates small muted"><span>更新 '+txt(updated)+'</span><span'+(expired?' class="sub-expired"':'')+'>'+
    (expired?'已到期 ':'到期 ')+txt(expiry)+'</span></div><div class="sub-card-actions">'+
    button('刷新','sub-refresh:'+id,'','refresh-cw')+button('移除','remove:'+id,'quiet danger')+'</div></article>';
}
function subscriptions() {
  const chained=chain();
  const roleSection=role=>{
    const entries=items(role);
    const title=chained?roleText(role)+'订阅':'订阅列表';
    return '<section class="subscription-role'+(chained?' panel role-'+role:'')+'"><div class="sub-head">'+
      head(title,role==='back'?'globe':'layers',button('添加','add:'+role,'primary','plus'))+'</div>'+
      '<div class="subscription-cards" data-sub-list="'+role+'" tabindex="0" role="region" aria-label="'+title+'">'+
      (entries.length?'<div class="subscription-card-grid" style="--subscription-count:'+entries.length+'">'+
        entries.map(subCard).join('')+'</div>':'<p class="subscription-empty muted">暂无订阅</p>')+'</div></section>';
  };
  return '<section class="subscriptions '+(chained?'subscriptions-chain':'panel')+'">'+roleSection('front')+
    (chained?roleSection('back'):'')+'</section>';
}

const auditRowHeight=36;
const auditNumber=new Intl.NumberFormat('zh-CN');
const showingLiveRules=()=>connected()&&ui.liveRules;
const canEditRules=()=>!showingLiveRules()&&Boolean(model.ruleEditor);
const ruleTargetLabels={DIRECT:'直连',REJECT:'拒绝',PROXY:'代理'};
const ruleTypes=['DOMAIN','DOMAIN-SUFFIX','DOMAIN-KEYWORD','IP-CIDR','IP-CIDR6'];
function auditRows(logs) {
  if(!logs){
    const query=ui.ruleSearch.trim().toLowerCase();
    const rows=canEditRules()?model.ruleEditor.entries:model.rules;
    return (rows??[]).map((r,i)=>[i+1,r.type,r.payload,ruleTargetLabels[r.target]??r.target,r.id])
      .filter(row=>row.slice(0,4).join(' ').toLowerCase().includes(query));
  }
  const query=ui.logSearch.trim().toLowerCase();
  return (ui.logSnapshot??model.logs??[]).slice().reverse().map(row=>[row.time,
    row.level==='warning'?'WARN':String(row.level).toUpperCase(),row.message])
    .filter(row=>(ui.level==='全部级别'||row[1]===ui.level)&&row.join(' ').toLowerCase().includes(query));
}
function auditBody(logs,offset,end) {
  const editable=!logs&&canEditRules();
  const columns=logs?3:editable?5:4;
  const spacer=count=>count>0?'<tr class="audit-spacer" aria-hidden="true"><td colspan="'+columns+'" style="height:'+count*auditRowHeight+'px"></td></tr>':'';
  const classes={'直连':'direct','拒绝':'reject'};
  const cells=auditItems.slice(offset,end).map((row,i)=>{
    const index=offset+i;
    const open='<tr aria-rowindex="'+(index+2)+'" class="audit-row'+(logs?' log-entry':'')+(index%2?' alt':'')+'">';
    const detail='<td><button class="audit-cell audit-message'+(logs?'':' mono')+'" data-act="audit-detail:'+index+'" title="'+txt(row[2])+'">'+txt(row[2])+'</button></td>';
    const remove=editable?'<td><button type="button" class="action quiet danger rule-remove" data-act="rule-remove:'+index+
      '" aria-label="删除规则 '+txt(row[2])+'">删除</button></td>':'';
    return logs?open+'<td class="mono muted"><time>'+txt(row[0])+'</time></td><td><span class="level '+txt(row[1].toLowerCase())+'">'+txt(row[1])+
      '</span></td>'+detail+'</tr>':open+'<td class="mono muted">'+row[0]+'</td><td class="mono"><span class="audit-cell">'+txt(row[1])+'</span></td>'+detail+
      '<td><span class="target '+(classes[row[3]]||'')+'">'+txt(row[3])+'</span></td>'+remove+'</tr>';
  }).join('');
  const empty=logs?(ui.logSearch||ui.level!=='全部级别'?'没有符合筛选条件的日志':'暂无日志'):'没有匹配的规则';
  return auditItems.length?spacer(offset)+cells+spacer(auditItems.length-end):'<tr><td class="audit-empty" colspan="'+columns+'">'+empty+'</td></tr>';
}
function auditContents(logs) {
  auditItems=auditRows(logs);
  const editable=!logs&&canEditRules();
  return '<div class="audit-grid" tabindex="0" aria-label="'+(logs?'日志结果':'规则结果')+'"><table class="audit-table" aria-rowcount="'+(auditItems.length+1)+
    '"><colgroup>'+(logs?'<col class="time-col"><col class="level-col"><col>':'<col class="order-col"><col class="type-col"><col><col class="target-col">'+
      (editable?'<col class="rule-action-col">':''))+
    '</colgroup><thead><tr>'+(logs?['时间','级别','消息']:['顺序','类型','匹配内容','目标',...(editable?['操作']:[])]).map(x=>'<th scope="col">'+x+'</th>').join('')+
    '</tr></thead><tbody>'+auditBody(logs,0,Math.min(20,auditItems.length))+'</tbody></table></div><div class="audit-footer"><span class="small muted" data-audit-summary>共 '+
    auditNumber.format(auditItems.length)+' 条'+(logs?'日志':'规则')+'</span></div>';
}
function paintAudit(grid,force=false) {
  const first=Math.max(0,Math.floor(grid.scrollTop/auditRowHeight)-4);
  const end=Math.min(auditItems.length,first+Math.ceil(grid.clientHeight/auditRowHeight)+8);
  const range=first+':'+end;
  if(!force&&grid.dataset.range===range)return;
  grid.dataset.range=range;
  grid.querySelector('tbody').innerHTML=auditBody(ui.audit==='logs',first,end);
}
function rulesPage() {
  const logs=ui.audit==='logs', paused=ui.logSnapshot!==null, query=logs?ui.logSearch:ui.ruleSearch;
  const status=logs?(paused?'已固定 · 可查看历史':model.logStream?'接收中 · 最新在前':connected()?'日志流暂不可用':'等待内核'):
    (showingLiveRules()?'内核规则快照':model.ruleEditor?'订阅规则 · '+model.ruleEditor.label:'请先选择加速订阅')+(ui.rulesFresh?' · 刚刚刷新':'');
  const hint=logs?'搜索日志消息':'搜索规则类型、匹配内容或目标';
  const ruleActions=(canEditRules()?button('添加规则','rule-add','primary','plus'):'')+
    (connected()?button(showingLiveRules()?'编辑订阅规则':'查看运行中规则','rule-view','quiet'):'')+
    button('刷新规则','rules-refresh','','refresh-cw');
  return '<section class="panel audit"><div class="audit-top">'+segments('规则与日志视图','audit',[['rules','实际规则'],['logs','实时日志']],ui.audit)+
    '<span title="'+txt(status)+'" class="audit-status'+(logs&&paused?' paused':'')+'">'+(logs?'<span class="dot"></span>':'')+txt(status)+'</span></div>'+
    '<div class="audit-toolbar"><input type="search" class="field search" data-search aria-label="'+hint+'" placeholder="'+hint+'" value="'+txt(query)+'">'+
    '<div class="audit-actions">'+(logs?select('level','日志级别',['全部级别','INFO','WARN','ERROR','DEBUG'],ui.level)+button(paused?'回到最新':'暂停跟随','pause')+
    button('清空','clear','quiet'):ruleActions)+'</div></div><div data-audit-results>'+auditContents(logs)+'</div></section>';
}

function coreVersion(){
  return (prefs().network==='tun'?model.state.tunCoreVersion:model.state.coreVersion)??'1.19.33';
}
function coreUpdate(){
  const update=model.state.updates?.core;
  return update?.network==='system'?update:null;
}
function settings() {
  const p=prefs();
  const updating=model.serviceReady===false||ui.updatePending;
  const marker=coreUpdate()?.result==='update-available'?'<span class="tag core-update-tag">有新版本</span>':'';
  const appMarker=model.state.updates?.software?.result==='update-available'?'<span class="tag core-update-tag">有新版本</span>':'';
  return '<div class="settings-grid"><div class="settings-column"><section class="panel settings-startup">'+head('接管与启动','power')+
    pref('启用系统代理',toggle('proxy','启用系统代理',model.state.systemProxy==='OURS'))+pref('随 Windows 登录启动',toggle('startup','随 Windows 登录启动',model.startup))+
    '</section><section class="panel settings-network">'+head('网络偏好','network')+
    pref('DNS 覆写','<div class="sub-actions settings-actions">'+button('编辑 DNS','dns','quiet')+toggle('dns','DNS 覆写',p.dnsOverride)+'</div>')+
    pref('IPv6',toggle('ipv6','IPv6',p.ipv6))+pref('自动刷新出口 IP',toggle('auto','自动刷新出口 IP',p.autoRefreshIp))+
    '</section>'+tunSettingsCard()+'</div>'+
    '<div class="settings-column"><section class="panel settings-detection">'+head('界面与检测','sliders-horizontal')+
    pref('界面语言',select('language','界面语言',['简体中文','English'],p.language==='en'?'English':'简体中文'))+
    pref('延迟测试次数',select('rounds','延迟测试次数',Array.from({length:10},(_,i)=>i+1),p.delayRounds??1))+
    pref('保留测速结果',toggle('saveDelay','保留测速结果',p.saveDelayResults!==false))+
    pref('自动刷新链路延迟',toggle('autoDelay','自动刷新链路延迟',p.autoRefreshDelay!==false))+
    pref('自动测速节点',toggle('autoNodes','自动测速节点',p.autoRefreshNodeDelay!==false))+
    '</section><section class="panel settings-updates">'+head('版本与更新','package')+pref('Mihomo v'+(model.state.coreVersion??'1.19.33'),
      '<span class="core-update-controls">'+marker+button('检查内核','update:core','quiet','',updating)+'</span>')+
    pref('Clash Duo'+(model.clientVersion?' v'+model.clientVersion:''),'<span class="core-update-controls">'+appMarker+
      button('检查软件','update:software','quiet','',updating)+'</span>')+'</section></div></div>';
}

function selectorRows() {
  const item=catalogFor(ui.selector);
  const group=item?.groups?.[ui.group];
  const all=item?.nodes??[];
  if(!group)return all;
  const byName=new Map(all.map(node=>[node.name,node]));
  return (group.nodes??[]).map(name=>byName.get(name)??{name,missing:true});
}
function orderedSelectorRows(item,list,busy) {
  const rows=list.map((node,index)=>{
    const value=result(item.id+'|'+node.name);
    const ms=delayMilliseconds(value);
    const tier=node.missing?3:ms!==null?0:value==='检测超时'||value==='检测失败'?2:1;
    return {node,index,value,ms,tier};
  });
  if(ui.nodeSort!=='latency')return rows;
  const key=JSON.stringify([item?.id,ui.group]);
  if(busy&&selectorOrder?.key===key){
    const order=selectorOrder.positions;
    rows.sort((a,b)=>(order.get(a.node.name)??Infinity)-(order.get(b.node.name)??Infinity));
  }else{
    rows.sort((a,b)=>a.tier-b.tier||a.ms-b.ms);
    selectorOrder={key,positions:new Map(rows.map(({node},position)=>[node.name,position]))};
  }
  return rows;
}
function selector() {
  const role=ui.selector, item=catalogFor(role), list=selectorRows(), group=item?.groups?.[ui.group];
  const selected=Boolean(item&&item.id===itemFor(role)?.id&&!item.selectionInvalid);
  const groupSelected=Boolean(selected&&group&&group.name===item.selectedName);
  const manual=new Set(group?.type==='select'?group.manualNodes??[]:[]);
  const active=new Set(model.measurementKeys);
  const isMeasuring=node=>active.has(item?.id+'|'+node.name);
  const hasAvailableNodes=list.some(node=>!node.missing&&!isMeasuring(node));
  const groupType={'select':'手动选择','url-test':'自动测速','fallback':'故障转移','load-balance':'负载均衡'};
  const groups=item?.groups??[];
  const tabs=groups.length?'<div class="selector-groups" role="group" aria-label="节点分组">'+
    [[-1,'全部节点'],...groups.map((entry,index)=>[index,entry.name])].map(([index,name])=>
      '<button type="button" aria-pressed="'+(index===ui.group)+'" title="'+txt(name)+'" data-act="group:'+index+'">'+txt(name)+'</button>').join('')+'</div>':'';
  const groupInfo=group?'<div class="selector-group-info"><div><strong>'+txt(group.name)+'</strong><p class="small muted">'+
    txt(groupType[group.type]??group.type??'代理组')+' · '+(group.type==='select'?'可固定手动成员':'按组内策略选路')+'</p></div>'+
    (groupSelected?'<span class="tag">当前使用</span>':'')+
    '<button type="button" class="action" data-act="pick-group"'+(list.some(node=>!node.missing)?'':' disabled')+'>使用此组</button></div>':'';
  const rows=orderedSelectorRows(item,list,list.some(isMeasuring)).map(({node,index,value})=>{
    const allowed=!node.missing&&(!group||manual.has(node.name));
    const picked=Boolean(selected&&(group?groupSelected&&node.name===item.selectedMember:
      node.name===(item.selectedMember||item.selectedName)));
    const type=txt(protocol(node.type));
    const disabledWhy=node.missing?'节点不可用':!allowed?'由自动组管理':'';
    return '<div class="pick-row'+(picked?' selected':'')+'"><button class="pick" data-act="pick:'+index+'" aria-pressed="'+picked+'" title="'+txt(node.name)+'"'+
      (allowed?'':' disabled')+'><span class="protocol" title="'+type+'">'+type+'</span><span class="pick-copy"><span class="pick-name">'+txt(node.name)+'</span>'+
      (disabledWhy?'<span class="pick-hint">'+disabledWhy+'</span>':'')+'</span>'+delayBadge(value)+
      '</button><button class="measure row-measure" aria-label="检测 '+txt(node.name)+'" data-act="probe:'+index+'"'+
      (node.missing||isMeasuring(node)?' disabled':'')+'>检测</button></div>';
  }).join('');
  return {title:'选择'+roleText(role)+'节点',body:tabs+groupInfo+
    '<div class="sheet-tools selector-tools"><span class="small muted">'+txt(item?.label??'尚未选择订阅')+' · '+list.length+' 个节点</span>'+
    segments('节点排序','node-sort',[['latency','按延迟'],['original','原顺序']],ui.nodeSort)+
    '<button type="button" class="action primary" data-act="batch"'+(hasAvailableNodes?'':' disabled')+'>'+icon('activity')+
    (group?'检测本组延迟':'检测全部延迟')+'</button></div>'+
    '<div class="nodes" aria-live="polite">'+(rows||'<p class="tip">暂无可用节点</p>')+'</div>'+
    '<div class="sheet-foot selector-foot">'+
    '<span class="tag selector-current" title="'+txt(nodeFor(role).name)+'">'+(selected?'已选 '+txt(nodeFor(role).name):'未选择节点')+'</span></div>'};
}
const field = (label,key,type='text',hint='')=>'<label>'+label+'<input class="field" data-edit="'+key+'" type="'+type+'" placeholder="'+hint+'" value="'+txt(edits[key])+'"></label>';
const area = (label,key,hint='')=>'<label>'+label+'<textarea class="field mono" data-edit="'+key+'" rows="4" placeholder="'+hint+'">'+txt(edits[key])+'</textarea></label>';
const downloadModes = {'直连':'direct','系统代理':'system','本软件代理（遵循当前路由）':'software'};
const importMethods=[
  {label:'订阅链接',description:'从远程地址下载配置',icon:'link',input:'subscriptionLink',hint:'粘贴订阅 URL'},
  {label:'节点链接',description:'添加单个代理节点',icon:'network',input:'nodeLink',hint:'粘贴节点链接'},
  {label:'粘贴 YAML',description:'直接粘贴配置内容',icon:'code',input:'yamlText',hint:'粘贴 YAML 配置'},
  {label:'YAML 文件',description:'打开本地 .yaml 或 .yml 文件',icon:'file',input:'fileText'},
  {label:'手动节点',description:'填写 HTTP 或 SOCKS5 参数',icon:'sliders-horizontal'},
];
function importMethodMenu() {
  const method=importMethods[ui.addType];
  const mark=name=>'<span class="import-icon">'+icon(name)+'</span>';
  const options=importMethods.map(({label,description,icon:name},index)=>
    '<button type="button" class="import-option" role="option" tabindex="-1" data-choice-value="'+index+'" aria-selected="'+(index===ui.addType)+'">'+
    mark(name)+'<span><strong>'+label+'</strong><small>'+description+'</small></span>'+
    (index===ui.addType?icon('check'):'')+'</button>').join('');
  return '<div class="import-field"><span class="form-label">导入方式</span><div class="import-method choice-control">'+
    '<button type="button" class="choice-trigger" data-choice-toggle data-pref="importMethod" aria-expanded="false" aria-haspopup="listbox" aria-controls="import-options">'+
    mark(method.icon)+'<strong>'+method.label+'</strong><span class="import-chevron">'+icon('chevron-down')+
    '</span></button><div class="choice-options import-options" id="import-options" popover="manual" role="listbox" aria-label="导入方式">'+options+'</div></div></div>';
}
let yamlFile=null;
function yamlFileField() {
  return '<div class="import-field"><span class="form-label">YAML 文件</span><div class="yaml-drop" data-yaml-drop>'+
    '<span class="import-icon">'+icon('file')+'</span><div>'+
    (yamlFile?'<strong>'+txt(yamlFile.name)+'</strong><small>'+txt(formatBytes(yamlFile.size))+' · 已选择</small>':
      '<strong>拖放 YAML 文件到这里</strong><small>支持 .yaml 和 .yml</small>')+
    '</div>'+button(yamlFile?'更换文件':'选择文件','choose-yaml')+
    (yamlFile?button('移除','clear-yaml','quiet'):'')+
    '<input type="file" aria-label="选择 YAML 文件" data-upload accept=".yaml,.yml" hidden></div></div>';
}
function readYamlFile(file) {
  if(!file||pending)return;
  if(!/\.ya?ml$/i.test(file.name))ui.sheetError='请选择 .yaml 或 .yml 文件。';
  else if(!file.size)ui.sheetError='YAML 文件为空。';
  else{
    if(!edits.label||edits.label===yamlFile?.name)edits.label=file.name;
    yamlFile=file;
    ui.sheetError='';
  }
  render();
}
function tunComponentStatus() {
  const tun=model.tunStatus;
  if(ui.tunChecking||!tun)return {label:'正在读取组件状态…',tone:'neutral',action:'查看状态'};
  if(tun.error)return {label:'无法读取组件状态',tone:'warning',action:'查看状态'};
  if(!tun.installed)return {label:'组件未安装',tone:'neutral',action:'安装 TUN 组件',missing:true};
  const active=connected()&&prefs().network==='tun';
  return {label:active?'正在接管流量':'已安装',tone:'ready',action:'卸载 TUN 组件',installed:true};
}
function tunBadge(status) {
  return '<span class="tun-badge" data-tun-state data-tone="'+status.tone+'">'+txt(status.label)+'</span>';
}
function tunSettingsCard() {
  const status=tunComponentStatus();

  return '<section class="panel tun-card" aria-label="TUN 组件">'+head('TUN 组件','shield')+
    '<div class="pref-row"><span>'+tunBadge(status)+'</span>'+
    button(status.action,status.installed?'tun-remove':'tun',status.missing?'primary':status.installed?'quiet danger':'')+'</div></section>';
}
function tunSheet() {
  const status=tunComponentStatus();
  const controls=status.missing?button(ui.tunFromHome?'安装并选择 TUN':'确认安装','tun-confirm','primary'):'';
  return {title:'TUN 组件',body:'<div class="tun-overview"><span class="tun-icon">'+icon('shield')+
    '</span><span>组件状态</span>'+tunBadge(status)+'</div>'+
    (status.missing?'<p class="tip">首次安装需通过 Windows 管理员确认。取消后会保留当前接管方式。</p>':'')+
    '<div class="sheet-foot">'+button('刷新状态','tun-refresh','','refresh-cw')+
    '<div class="tools" style="margin:0">'+button(controls?'取消':'关闭','close','quiet')+controls+'</div></div>'};
}
function updateSheet() {
  const core=ui.updateKind==='core';
  const data=ui.updateResult??(core?coreUpdate():model.state.updates?.software);
  const noSource=data?.result==='source-not-configured';
  const available=data?.result==='update-available';
  const status=({ 'update-available':'发现新版本','up-to-date':'已是最新',installed:'更新完成','source-not-configured':'暂无法检查软件更新',error:'检查失败' })[data?.result];
  const installing=pending==='update-core'||pending==='update-client';
  const restricted=core?(prefs().network==='tun'?
    (connected()?'请断开连接并切换到系统代理后更新内核。':'请切换到系统代理后更新内核。'):
    (connected()?'请在断开连接后更新内核。':'')):
    (available&&!data.downloadAvailable?'客户端正式版更新包暂未提供。':'');
  const displayStatus=installing?(core?'正在下载并更新…':'正在下载更新包…'):ui.updatePending?'正在检查…':
    data?.file?'更新包已下载':status??(ui.sheetError?'检查失败':'未检查');
  const version=(label,value)=>'<div><span class="small muted">'+label+'</span><strong>'+txt(value??'—')+'</strong></div>';
  return {title:core?'内核更新':'客户端更新',body:'<div class="form-rows">'+
    '<div class="update-state"><span aria-live="polite"'+(available&&!installing&&!ui.updatePending?' class="tag core-update-tag"':'')+'>'+txt(displayStatus)+'</span></div>'+
    (data?'<div class="update-versions">'+version('当前版本',data.currentVersion)+version('最新版本',data.remoteVersion)+'</div>'+
    (!available&&!noSource&&data.message?'<p class="tip">'+txt(data.message)+'</p>':''):'')+
    (available&&restricted?'<p class="tip">'+txt(restricted)+'</p>':'')+
    (!core&&data?.file?'<p class="tip">请在下载位置解压便携 ZIP，再启动新版。</p>':'')+
    '</div><div class="sheet-foot"><span></span><div class="tools">'+
    button('关闭','close','quiet','',installing)+
    (data?.file?button('打开下载位置','update-show-file','primary','folder-open'):
     available&&(core||data.downloadAvailable)?button(core?'下载并更新':'下载更新包','update-install','primary','',Boolean(restricted)||installing||ui.updatePending):
     button('检查更新','update:'+ui.updateKind,'quiet','refresh-cw',ui.updatePending||model.serviceReady===false))+'</div></div>'};
}
function overlay() {
  const key=ui.panel;
  let data;
  if(ui.selector)data=selector();
  else if(key==='detail'){
    const id=ui.detail==='path'?'chain':ui.detail;
    const report=model.delays?.[id]?.report?.replace(/^(?:检测失败|失败|超时)\r?\n/,'')??'';
    const measuredAt=model.delays?.[id]?.measuredAt;
    data={title:'延迟检测详情',body:'<div class="form-rows"><p>'+delayBadge(result(id))+'</p>'+
      (measuredAt?'<p class="small muted">上次检测 '+txt(shortDate(measuredAt))+'</p>':'')+
      '<p class="audit-full">'+txt(report)+'</p></div>'};
  } else if(key==='audit-detail'&&ui.auditDetail){
    const row=ui.auditDetail;
    data={title:ui.audit==='logs'?'日志详情':'规则详情',body:'<div class="form-rows"><p class="small muted">'+txt(row[0])+' · '+txt(row[1])+
       '</p><p class="mono audit-full">'+txt(row[2])+'</p>'+(row[3]?'<p>目标 '+txt(row[3])+'</p>':'')+'</div>'};
  } else if(key==='rule-add'){
    data={title:'添加规则',body:'<div class="form-rows">'+choiceField('ruleType','规则类型',ruleTypes,edits.ruleType)+
      field('匹配内容','ruleMatch','text',edits.ruleType.startsWith('IP-CIDR')?
        (edits.ruleType==='IP-CIDR6'?'2001:db8::/32':'192.0.2.0/24'):'example.com')+
      choiceField('ruleTarget','目标',Object.entries(ruleTargetLabels),edits.ruleTarget)+
      '<p class="tip">新规则排在列表顶部，下一次连接时应用。</p></div><div class="sheet-foot">'+button('取消','close')+
      button('添加','rule-add-save','primary')+'</div>'};
  } else if(key==='rule-remove'&&ui.auditDetail){
    const row=ui.auditDetail;
    data={title:'删除规则',body:'<p class="audit-full">'+txt(row[1]+' · '+row[2]+' · '+row[3])+'</p>'+
      '<p class="tip">删除后在下一次连接时应用。</p><div class="sheet-foot">'+button('取消','close')+
      button('确认删除','rule-remove-save','primary')+'</div>'};
  } else if(key==='ip-detail'){
    const family=familyFor(ui.ipFamily);
    const address=displayIp(addressFor(family));
    const labels={asn:'ASN',asOrganization:'ASN 所有者',country:'国家或地区',countryCode:'国家或地区代码',region:'地区',
      regionCode:'地区代码',city:'城市',timezone:'时区',longitude:'经度',latitude:'纬度',postalCode:'邮政编码',fraudScore:'风险系数',
      isResidential:'住宅 IP',isBroadcast:'广播 IP',isDataCenter:'机房 IP'};
    const details=Object.entries(family?.providerDetails??{}).filter(([field])=>
      !['ip','useragent'].includes(field.toLowerCase().replace(/[^a-z]/g,''))).map(([field,value])=>{
      const result=value==null||value===''?'—':typeof value==='boolean'?(value?'是':'否'):typeof value==='object'?JSON.stringify(value):String(value);
      return '<div><dt>'+txt(Object.hasOwn(labels,field)?labels[field]:field)+'</dt><dd>'+txt(result)+'</dd></div>';
    }).join('');
    const lookupError=!model.ipBusy&&(!model.ipBusyFamily||model.ipBusyFamily===ui.ipFamily.toLowerCase())&&model.ipError;
    const unobserved=family?.reason==='no-ipv6-address'?'查询服务暂无可解析的 IPv6 地址。':
      '重试后仍返回了另一地址族，当前出口暂未确认。';
    data={title:'出口归属',body:'<div class="tools ip-detail-tools">'+segments('地址类型','ipFamily',[['IPv4','IPv4'],['IPv6','IPv6']],ui.ipFamily)+
      ipVisibilityButton()+button(ipRefreshing()?'检测中…':'刷新','ip-refresh:detail','','refresh-cw',ipRefreshing()||ipUnavailable())+'</div>'+
      '<div class="ip-detail-summary" aria-live="polite">'+(address?'<strong class="mono">'+txt(address)+'</strong>':'')+
      '<span class="small muted">'+txt(addressStatus(family))+(family?.checkedAt?' · '+txt(shortDate(family.checkedAt)):'')+'</span></div>'+
      (details?'<dl class="ip-detail-grid">'+details+'</dl>':'')+
      (lookupError?'<p class="tip" role="status">'+txt(lookupError)+'</p>':
       family?.status==='not-observed'?'<p class="tip">'+unobserved+'</p>':'')};
  } else if(key==='add'){
    const method=importMethods[ui.addType];
    const input=method.input==='fileText'?yamlFileField():!method.input?
      choiceField('protocol','协议',['HTTP','SOCKS5'],edits.protocol??'HTTP')+
      field('服务器','host','text','host.example')+field('端口','port','number')+field('用户名（可选）','username')+field('密码（可选）','password','password'):
      area(method.label,method.input,method.hint);
    data={title:'添加'+(chain()?roleText(ui.role):'')+'订阅',body:'<div class="form-rows">'+
      importMethodMenu()+field('名称','label','text','可选')+input+'</div><div class="sheet-foot">'+
      (method.input==='subscriptionLink'?button('下载选项','advanced-add','quiet'):'<span></span>')+button('完成','add-save','primary')+'</div>'};
  } else if(key==='download-options'){
    data={title:'下载选项',body:'<div class="form-rows">'+choiceField('downloadMode','下载方式',Object.keys(downloadModes),edits.downloadMode??'直连')+
      choiceField('userAgent','客户端标识',['默认 (clash.meta)','自定义'],edits.userAgent??'默认 (clash.meta)')+
      (edits.userAgent==='自定义'?field('自定义客户端标识','customUserAgent'):'')+
      '<p class="tip">仅用于本次添加的订阅。</p></div><div class="sheet-foot"><span></span>'+button('返回导入','download-back','primary')+'</div>'};
  } else if(key==='remove'){
    data={title:'移除订阅',body:'<p class="tip">移除订阅后，本地已选节点将同时取消。</p><div class="sheet-foot">'+button('取消','close')+
      button('确认移除','remove-confirm','primary')+'</div>'};
  } else if(key==='dns'){
    data={title:'编辑 DNS',body:'<div class="form-rows">'+area('DNS 配置','dnsDraft')+
      '</div><div class="sheet-foot"><span></span>'+button('保存','dns-save','primary')+'</div>'};
  } else if(key==='tun')data=tunSheet();
  else if(key==='tun-remove'){
    const active=connected()&&prefs().network==='tun';
    data={title:'卸载 TUN 组件',body:'<p class="tip">'+(active?'请先断开虚拟网卡连接，再卸载 TUN 组件。':
      '卸载后接管方式切回系统代理，订阅和节点设置会保留。Windows 会要求管理员确认。')+'</p>'+
      '<div class="sheet-foot"><span></span><div class="tools">'+button('取消','close','quiet')+
      button('卸载','tun-uninstall','quiet danger','',active)+'</div></div>'};
  }
  else if(key==='update-result')data=updateSheet();
  const feedback=ui.sheetError?'<div class="sheet-message runtime-error small" role="alert">'+txt(ui.sheetError)+'</div>':
    pending&&pending!=='update-core'&&pending!=='update-client'?'<div class="sheet-message small" role="status">'+txt(pending==='tun'?'正在安装组件，请在 Windows 确认窗口中完成操作…':pending==='tun-uninstall'?'正在卸载组件，请在 Windows 确认窗口中完成操作…':'正在处理…')+'</div>':'';
  return data?'<div class="shade" data-backdrop><section class="sheet" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="duo-sheet-title"><div class="sheet-head"><h2 id="duo-sheet-title">'+
    txt(data.title)+'</h2><button class="action quiet" data-act="close" aria-label="关闭浮层">'+icon('x')+'</button></div>'+feedback+data.body+'</section></div>':'';
}

const originalNav = new Map([...root.querySelectorAll('[data-page]')].map(button=>[button,button.lastChild.textContent]));
function language() {
  const translations=prefs().language==='en'?model.translations:null;
  root.lang=translations?'en':'zh-CN';
  for(const [node,original] of originalNav)node.lastChild.textContent=translations?.[original]??original;
  if(!translations)return;
  for(const area of [main,dialogHost]){
    const walker=document.createTreeWalker(area,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const value=node.textContent;
      if(translations[value])node.textContent=translations[value];
    }
  }
}
let lastNativeStatus='';
function updateTelemetry() {
  if(ui.page!=='home')return;
  const telemetry=model.telemetry;
  const values=connected()&&telemetry.available?
    [String(telemetry.connections??0),formatBytes(telemetry.upload),formatBytes(telemetry.download),formatBytes(telemetry.memory)]:['—','—','—','—'];
  for(const el of pageContent.querySelectorAll('[data-metric]')){
    const value=values[el.dataset.metric];
    if(el.textContent!==value)el.textContent=value;
  }
}
function updateFooter() {
  updateTelemetry();
  const coreLabel=root.querySelector('.rail-meta .version');
  const version='v'+coreVersion();
  if(coreLabel.textContent!==version)coreLabel.textContent=version;
  const coreEntry=root.querySelector('.rail-meta');
  const fixedCore=prefs().network==='tun';
  coreEntry.disabled=fixedCore;
  const coreAvailable=!fixedCore&&coreUpdate()?.result==='update-available';
  coreEntry.querySelector('.entry-update-dot').hidden=!coreAvailable;
  const release=root.querySelector('.release');
  const releaseAvailable=model.state.updates?.software?.result==='update-available';
  const releaseText='Clash Duo'+(model.clientVersion?' '+model.clientVersion:'')+(releaseAvailable?' · '+(model.translations?.['有新版本']??'有新版本'):'');
  if(release.textContent!==releaseText)release.textContent=releaseText;
  release.toggleAttribute('data-available',releaseAvailable);
  const online=connected();
  const status=(online?'已连接 · ':'未连接 · ')+(chain()?'链式模式':'普通模式');
  statusDot.classList.toggle('off',!online);
  if(statusText.data!==status)statusText.data=status;
  const rate=value=>online&&model.telemetry.available&&value!=null?formatBytes(value)+'/s':'—';
  const readings={up:rate(model.telemetry.uploadSpeed),down:rate(model.telemetry.downloadSpeed)};
  for(const el of rateReadings){
    const text=readings[el.dataset.rate];
    if(el.textContent!==text)el.textContent=text;
  }
  if(desktopHost&&!firstSnapshot){
    const translate=text=>model.translations?.[text]??text;
    coreEntry.setAttribute('aria-label',fixedCore?'Mihomo '+version:translate(coreAvailable?'内核有新版本':'检查内核更新')+' · '+version);
    const payload={op:'status-bar',status:translate(online?'已连接':'未连接')+' · '+translate(chain()?'链式模式':'普通模式'),
      online,dimmed:Boolean(ui.selector||ui.panel),traffic:translate('实时流量'),
      release:releaseText,releaseLabel:translate(releaseAvailable?'客户端有新版本':'检查客户端更新'),releaseAvailable,
      up:'↑ '+translate('上传')+' '+readings.up,down:'↓ '+translate('下载')+' '+readings.down};
    const signature=JSON.stringify(payload);
    if(signature!==lastNativeStatus){lastNativeStatus=signature;bridge.postMessage(payload);}
  }
}
let renderedPage='',renderedSheet='',renderedLanguage='';
function render() {
  const languageKey=prefs().language==='en'&&model.translations?'en':'zh-CN';
  const nextPage=({home,subs:subscriptions,rules:rulesPage,settings})[ui.page]();
  const nextSheet=overlay();
  const languageChanged=renderedLanguage!==languageKey;
  const pageChanged=languageChanged||renderedPage!==nextPage;
  const sheetChanged=languageChanged||renderedSheet!==nextSheet;
  const focused=document.activeElement, action=focused?.dataset.act, preference=focused?.dataset.pref, edit=focused?.dataset.edit;
  const subList=focused?.dataset.subList;
  const subscriptionScroll=pageChanged?new Map([...pageContent.querySelectorAll('[data-sub-list]')].map(list=>[list.dataset.subList,list.scrollTop])):null;
  const replaceChoice=choiceTrigger&&(pageChanged&&pageContent.contains(choiceTrigger)||sheetChanged&&dialogHost.contains(choiceTrigger));
  const openPreference=replaceChoice?choiceTrigger.dataset.pref:null, openChoiceValue=focused?.dataset.choiceValue;
  if(replaceChoice)closeChoice();
  const search=focused?.matches('[data-search]');
  const selection=(search||edit)&&Number.isInteger(focused.selectionStart)?[focused.selectionStart,focused.selectionEnd]:null;
  const oldSheet=dialogHost.querySelector('.sheet');
  const oldTitle=oldSheet?.querySelector('h2')?.textContent;
  const oldScroll=pageContent.scrollTop, sheetScroll=oldSheet?.scrollTop??0, nodeScroll=oldSheet?.querySelector('.nodes')?.scrollTop??0;
  const hasSheet=Boolean(ui.selector||ui.panel);
  workspace.inert=hasSheet;
  main.dataset.view=ui.page;
  root.querySelector('.titlebar').inert=hasSheet;
  const visibleMode=ui.page==='home'||ui.page==='subs'?mode():'';
  const headingKey=[ui.page,visibleMode,languageKey].join('/');
  const headingChanged=pageHead.dataset.state!==headingKey;
  if(headingChanged){
    pageHead.dataset.state=headingKey;
    for(const btn of originalNav.keys())btn.setAttribute('aria-current',btn.dataset.page===ui.page?'page':'false');
    const modeBar=visibleMode?segments('连接模式','mode',[['normal','普通模式'],['chain','链式模式']],visibleMode):'';
    pageHead.innerHTML='<h1>'+titles[ui.page]+'</h1>'+modeBar;
    pageContent.setAttribute('aria-label',titles[ui.page]);
  }
  if(pageChanged){
    renderedPage=nextPage;
    pageContent.innerHTML=nextPage;
    if(ui.page==='subs')for(const list of pageContent.querySelectorAll('[data-sub-list]'))
      list.scrollTop=subscriptionScroll.get(list.dataset.subList)??0;
    pageContent.scrollTop=oldScroll;
    const grid=main.querySelector('.audit-grid');
    if(grid){grid.scrollTop=scroll[ui.audit];paintAudit(grid);}
  }
  if(sheetChanged){renderedSheet=nextSheet;dialogHost.innerHTML=nextSheet;}
  renderedLanguage=languageKey;
  const sheet=dialogHost.querySelector('.sheet');
  const sameSheet=Boolean(sheet&&oldTitle===sheet.querySelector('h2')?.textContent);
  if(sheetChanged&&sameSheet){
    sheet.scrollTop=sheetScroll;
    const nodes=sheet.querySelector('.nodes');
    if(nodes)nodes.scrollTop=nodeScroll;
  }
  if(pending)sheet?.querySelectorAll('button,input,select,textarea').forEach(control=>control.disabled=true);
  if(ui.tunChecking)sheet?.querySelectorAll('[data-act="tun-refresh"],[data-act="tun-confirm"]').forEach(control=>control.disabled=true);

  updateFooter();tickIpCountdown();
  if(pageChanged||sheetChanged||headingChanged){language();drawIcons(root);}
  if(!sheetChanged&&(!pageChanged||focused?.isConnected))return;
  const visible=sheet??main;
  if(openPreference){
    const trigger=visible.querySelector('[data-choice-toggle][data-pref="'+openPreference+'"]:not(:disabled)');
    if(trigger){openChoice(trigger,openChoiceValue);return;}
  }
  const matching=[...visible.querySelectorAll('[data-act],[data-pref],[data-edit],[data-search],[data-sub-list]')].find(el=>
    !el.disabled&&(action&&el.dataset.act===action||preference&&el.dataset.pref===preference||
      edit&&el.dataset.edit===edit||search&&el.hasAttribute('data-search')||subList&&el.dataset.subList===subList));
  const target=matching??(sheet?.querySelector('[data-act="close"]:not(:disabled)')??sheet);
  if(target){
    target.focus({preventScroll:true});
    if(selection&&target===matching&&typeof target.setSelectionRange==='function')target.setSelectionRange(...selection);
  }
}
function notice(message,error=false) {
  clearTimeout(noticeTimer);
  windowEl.querySelector('.runtime-notice')?.remove();
  if(!message)return;
  const status=document.createElement('div');
  status.className='runtime-notice';
  status.setAttribute('role',error?'alert':'status');
  status.textContent=message;
  windowEl.append(status);
  noticeTimer=setTimeout(()=>status.remove(),6500);
}
async function send(op,args={},file=null) {
  if(file&&desktopHost){
    await send('yaml-begin');
    try{
      const chunkSize=256*1024;
      for(let offset=0;offset<file.size;offset+=chunkSize){
        const chunk=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(file.slice(offset,offset+chunkSize));
        });
        await send('yaml-chunk',{chunk});
      }
      return await send('yaml-finish',{role:args.role,label:args.label||file.name});
    }catch(error){
      await send('yaml-abort').catch(()=>{});
      throw error;
    }
  }
  if(!bridge)return Promise.reject(new Error('本地服务尚未就绪。'));
  const id=++commandId;
  return new Promise((resolve,reject)=>{
    waiters.set(id,{resolve,reject});
    try{bridge.postMessage({op,id,...args});}
    catch(error){waiters.delete(id);reject(error);}
  });
}
function fire(op,args,after) {
  send(op,args).then(after).catch(error=>notice(error.message,true));
}
async function refreshExitIp(inDetails) {
  if(ipRefreshing()||ipUnavailable())return;
  const family=inDetails?ui.ipFamily.toLowerCase():'';
  ipRefreshPending=true;
  if(inDetails)ui.sheetError='';
  render();
  try{await send('ip',{family});}
  catch(error){
    if(inDetails&&ui.panel==='ip-detail'){
      if(ui.ipFamily.toLowerCase()===family)ui.sheetError=error.message;
    }else notice(error.message,true);
  }finally{
    ipRefreshPending=false;
    render();
  }
}
function close() {
  if(pending)return;
  yamlFile=null;
  const saved=ui.selector;
  ui.selector=ui.panel='';
  ui.sheetError='';
  for(const field of Object.keys(edits))delete edits[field];
  render();
  if(saved)main.querySelector('[data-act="selector:'+saved+'"]')?.focus({preventScroll:true});
}
function page(name,notifyHost=true) {
  if(pending||!(name in titles))return;
  ui.page=name;ui.selector=ui.panel='';pageContent.scrollTop=0;
  ui.sheetError='';
  for(const field of Object.keys(edits))delete edits[field];
  if(notifyHost)fire('page',{page:name});
}
function finish(op,args,after=close,file=null) {
  if(pending)return;
  pending=op;ui.sheetError='';render();
  send(op,args,file).then(value=>{pending=false;after(value);render();}).catch(error=>{
    pending=false;
    if(!ui.panel&&!ui.selector){notice(error.message,true);return;}
    ui.sheetError=error.message;render();
  });
}
function selectTun() {
  finish('network',{value:'tun'},result=>{
    if(result?.requiresInstall){ui.panel='tun';ui.tunFromHome=true;}
    else if(ui.panel==='tun'&&ui.tunFromHome)close();
  });
}
function readTun() {
  ui.tunChecking=true;ui.sheetError='';
  send('tun-status').then(()=>{
    if(ui.panel==='tun'&&ui.tunFromHome&&model.tunStatus?.installed){
      if(prefs().network==='tun')close();
      else selectTun();
    }
  }).catch(error=>{if(ui.panel==='tun')ui.sheetError=error.message;})
    .finally(()=>{ui.tunChecking=false;render();});
}
function openTun(fromHome) {
  ui.panel='tun';ui.tunFromHome=fromHome;readTun();
}
function openUpdate(kind,useCached=false) {
  if(pending||ui.updatePending)return;
  const cached=kind==='core'?coreUpdate():model.state.updates?.software;
  if(useCached&&cached?.result==='update-available'){
    ui.panel='update-result';ui.updateKind=kind;ui.updateResult=null;ui.sheetError='';render();return;
  }
  if(model.serviceReady===false)return;
  ui.panel='update-result';ui.updateKind=kind;ui.updatePending=true;ui.updateResult=null;ui.sheetError='';
  send('update',{kind}).then(value=>ui.updateResult=value).catch(error=>{if(ui.panel==='update-result')ui.sheetError=error.message;})
    .finally(()=>{ui.updatePending=false;render();});
}
function probe(indices){
  const item=catalogFor(ui.selector);
  const nodes=selectorRows();
  const names=indices.map(index=>nodes[index]).filter(node=>node&&!node.missing&&!measuring(item?.id+'|'+node.name)).map(node=>node.name);
  if(item&&names.length)fire('probe',{role:ui.selector,item:item.id,names,group:item.groups?.[ui.group]?.name});
}
const nodeRefreshInterval=5*60*1000;
const nodeRefreshDue=new Map();
let nodeRefreshRunning=false;
let nextNodeRefreshAt=0;
async function refreshVisibleNodeDelays(){
  if(!desktopHost||!ui.selector||document.hidden||model.serviceReady!==true||
     prefs().autoRefreshNodeDelay===false||nodeRefreshRunning||pending||model.connectionPending)return;
  const item=catalogFor(ui.selector);
  if(!item)return;
  const group=item.groups?.[ui.group]?.name??'';
  const now=Date.now();
  if(now<nextNodeRefreshAt)return;
  const updatedAt=Date.parse(item.updatedAt)||0;
  const key=JSON.stringify([item.id,group,updatedAt]);
  for(const [entry,due] of nodeRefreshDue)if(now>=due)nodeRefreshDue.delete(entry);
  if(nodeRefreshDue.has(key))return;
  const names=selectorRows().filter(node=>{
    if(node.missing||measuring(item.id+'|'+node.name))return false;
    const previous=model.delays?.[item.id+'|'+node.name];
    return !previous||(previous.group??'')!==group||previous.measuredAt<updatedAt||!(now-previous.measuredAt<nodeRefreshInterval);
  }).map(node=>node.name);
  if(!names.length)return;
  nodeRefreshRunning=true;
  nodeRefreshDue.set(key,now+nodeRefreshInterval);
  try{
    const started=await send('probe-auto',{role:ui.selector,item:item.id,names,group});
    if(started===false)nodeRefreshDue.set(key,Date.now()+10000);
  }catch{nodeRefreshDue.set(key,Date.now()+30000);}
  finally{nodeRefreshRunning=false;}
}
function closeChoice(restoreFocus=false) {
  if(!choiceTrigger)return;
  const menu=choiceTrigger.nextElementSibling;
  menu.hidePopover?.();
  delete menu.dataset.open;
  choiceTrigger.setAttribute('aria-expanded','false');
  if(restoreFocus)choiceTrigger.focus({preventScroll:true});
  choiceTrigger=null;
}
function positionChoice() {
  if(!choiceTrigger)return;
  const anchor=choiceTrigger.getBoundingClientRect();
  const frame=windowEl.getBoundingClientRect();
  const menu=choiceTrigger.nextElementSibling;
  const edge=8, gap=5;
  const width=Math.min(frame.width-edge*2,Math.max(anchor.width,156));
  const left=Math.max(frame.left+edge,Math.min(anchor.right-width,frame.right-edge-width));
  const below=frame.bottom-edge-anchor.bottom-gap, above=anchor.top-frame.top-edge-gap;
  menu.style.width=width+'px';
  const desired=Math.min(280,menu.scrollHeight+2);
  const openAbove=below<desired&&above>below;
  menu.style.maxHeight=Math.max(0,Math.min(280,openAbove?above:below))+'px';
  menu.style.left=left+'px';
  menu.style.top=(openAbove?anchor.top-gap-menu.offsetHeight:anchor.bottom+gap)+'px';
}
function openChoice(trigger,focusValue) {
  closeChoice();
  choiceTrigger=trigger;
  const menu=trigger.nextElementSibling;
  menu.dataset.open='true';
  trigger.setAttribute('aria-expanded','true');
  menu.showPopover?.();
  positionChoice();
  const options=[...menu.querySelectorAll('[role="option"]')];
  const option=options.find(entry=>entry.dataset.choiceValue===focusValue)??menu.querySelector('[aria-selected="true"]')??options[0];
  option?.focus({preventScroll:true});
  option?.scrollIntoView({block:'nearest'});
}
function choosePreference(key,value) {
  if(key==='importMethod'){
    ui.addType=Number(value);ui.sheetError='';
    render();
    dialogHost.querySelector('[data-pref=importMethod]').focus({preventScroll:true});
    return;
  }
  if(key==='level'){ui.level=value;scroll.logs=0;render();return;}
  if(key==='language'||key==='rounds'){
    fire('preference',{name:key==='rounds'?'delayRounds':key,
      value:key==='rounds'?Number(value):value==='English'?'en':'zh-CN'},render);
    return;
  }
  edits[key]=value;
  render();
}
root.addEventListener('click',event=>{
  const el=event.target.closest('button');
  if(el?.matches('[data-choice-value]')&&choiceTrigger?.nextElementSibling.contains(el)){
    const key=choiceTrigger.dataset.pref, value=el.dataset.choiceValue;
    closeChoice(true);
    choosePreference(key,value);
    return;
  }
  if(el?.matches('[data-choice-toggle]')){
    if(choiceTrigger===el)closeChoice(true);
    else openChoice(el);
    return;
  }
  if(choiceTrigger&&!choiceTrigger.parentElement.contains(event.target))closeChoice();
  if(!el){if(event.target.matches('[data-backdrop]'))close();return;}
  if(el.dataset.window){bridge?.postMessage({op:el.dataset.window});return;}
  if(pending)return;
  if(el.dataset.page)page(el.dataset.page);
  const [op,arg]=(el.dataset.act??'').split(':');
  switch(op){
    case 'close':close();return;
    case 'page':page(arg);break;
    case 'mode':fire('preference',{name:'routeType',value:arg});break;
    case 'network':
      if(arg==='虚拟网卡'){if(prefs().network!=='tun')selectTun();}
      else if(prefs().network==='tun')fire('network',{value:'system'});
      break;
    case 'route':fire('route',{value:({'直连':'direct','全局':'global'})[arg]??'rule'});break;
    case 'selector':
      if(!catalogFor(arg)){notice('请先在订阅页添加订阅。',true);return;}
      ui.selector=arg;
      nextNodeRefreshAt=0;
      ui.group=catalogFor(arg).groups?.findIndex(group=>group.name===itemFor(arg)?.selectedName)??-1;
      break;
    case 'group':
      if(ui.group===Number(arg))return;
      ui.group=Number(arg);
      nextNodeRefreshAt=Date.now()+nodeRefreshInterval;
      dialogHost.querySelector('.nodes').scrollTop=0;
      break;
    case 'node-sort':
      ui.nodeSort=arg;
      dialogHost.querySelector('.nodes').scrollTop=0;
      break;
    case 'pick':case 'pick-group': {
      const item=catalogFor(ui.selector), group=item?.groups?.[ui.group];
      const name=op==='pick-group'?group?.name:selectorRows()[Number(arg)]?.name;
      if(name)finish('select',{item:item.id,name,group:op==='pick'?group?.name:undefined});
      return;
    }
    case 'probe':probe([Number(arg)]);break;
    case 'batch':probe(selectorRows().map((_,i)=>i));break;

    case 'connect':
      if(!connected()&&prefs().network==='tun')
        fire('tun-status',{},()=>{if(model.tunStatus?.installed)fire('connect');else{openTun(true);render();}});
      else fire('connect');
      break;
    case 'ip-display':ui.showIp=!ui.showIp;break;
    case 'ip-refresh':refreshExitIp(arg==='detail');return;
    case 'ip-auto-off':fire('preference',{name:'autoRefreshIp',value:false});return;
    case 'ipFamily':ui.ipFamily=arg;ui.sheetError='';break;
    case 'detail':ui.detail=arg;ui.panel=op;break;
    case 'test':fire('test',{kind:arg==='path'?'chain':arg});break;
    case 'add':
      yamlFile=null;
      for(const key of Object.keys(edits))delete edits[key];
      ui.role=arg;ui.panel=op;ui.addType=0;break;
    case 'choose-yaml':dialogHost.querySelector('[data-upload]').click();return;
    case 'clear-yaml':
      if(edits.label===yamlFile?.name)delete edits.label;
      yamlFile=null;
      ui.sheetError='';
      break;
    case 'add-save': {
      const input=importMethods[ui.addType].input;
      if(input==='fileText'){
        if(yamlFile)finish('add-file',{role:ui.role,label:edits.label},close,yamlFile);
        else{ui.sheetError='请先选择 YAML 文件。';render();}
        return;
      }
      if(!input)finish('manual',{role:ui.role,name:edits.label,protocol:edits.protocol??'HTTP',host:edits.host,port:Number(edits.port),username:edits.username,password:edits.password});
      else finish('add',{role:ui.role,label:edits.label,input:edits[input],subscriptionLink:input==='subscriptionLink',downloadOptions:input==='subscriptionLink'?{
        downloadMode:downloadModes[edits.downloadMode]??'direct',userAgent:edits.userAgent==='自定义'?'custom':'default',
        customUserAgent:edits.customUserAgent??''}:undefined});
      return;
    }
    case 'advanced-add':ui.panel='download-options';break;
    case 'download-back':ui.sheetError='';ui.panel='add';break;
    case 'remove':ui.removing=arg;ui.panel=op;break;
    case 'remove-confirm':finish('remove',{item:ui.removing});return;
    case 'sub-use':fire('use',{item:el.dataset.subId});break;
    case 'sub-refresh':fire('refresh-sub',{item:arg});break;
    case 'audit':ui.audit=arg;break;
    case 'audit-detail':ui.auditDetail=auditItems[Number(arg)];ui.panel=op;break;
    case 'rule-view':ui.liveRules=!ui.liveRules;scroll.rules=0;break;
    case 'rule-add':
      if(!canEditRules())return;
      ui.ruleRevision=model.ruleEditor.revision;ui.panel=op;
      edits.ruleType='DOMAIN-SUFFIX';edits.ruleMatch='';edits.ruleTarget='PROXY';break;
    case 'rule-add-save':
      finish('rule-add',{revision:ui.ruleRevision,ruleType:edits.ruleType,match:edits.ruleMatch,target:edits.ruleTarget},()=>{
        ui.ruleSearch='';scroll.rules=0;close();
      });
      return;
    case 'rule-remove':
      if(!canEditRules()||!auditItems[Number(arg)]?.[4])return;
      ui.auditDetail=auditItems[Number(arg)];ui.ruleRevision=model.ruleEditor.revision;ui.panel=op;break;
    case 'rule-remove-save':
      finish('rule-remove',{revision:ui.ruleRevision,ruleId:ui.auditDetail[4]});return;
    case 'rules-refresh':fire('rules',{},()=>{ui.rulesFresh=true;render();});break;
    case 'pause':
      if(ui.logSnapshot===null)ui.logSnapshot=(model.logs??[]).slice();
      else{ui.logSnapshot=null;scroll.logs=0;}
      break;
    case 'clear':fire('clear-logs',{},()=>{ui.logSnapshot=null;scroll.logs=0;render();});break;
    case 'ip-detail':ui.panel=op;break;
    case 'tun':openTun(false);break;
    case 'tun-remove':ui.panel=op;ui.sheetError='';break;
    case 'tun-uninstall':finish('tun-uninstall',{});return;
    case 'tun-refresh':readTun();break;
    case 'tun-confirm':finish('tun',{selectNetwork:ui.tunFromHome},()=>{if(ui.tunFromHome)close();});return;

    case 'update':openUpdate(arg);break;
    case 'update-entry':openUpdate(arg,true);return;
    case 'update-install': {
      const core=ui.updateKind==='core';
      const version=(ui.updateResult??(core?coreUpdate():model.state.updates?.software))?.remoteVersion;
      if(version&&!el.disabled)finish(core?'update-core':'update-client',{version},result=>{ui.updateResult=result;});
      return;
    }
    case 'update-show-file': {
      const file=(ui.updateResult??model.state.updates?.software)?.file;
      if(file)send('show-update-file',{file}).catch(error=>{ui.sheetError=error.message;render();});
      return;
    }
    case 'dns':edits.dnsDraft=prefs().dnsYaml??'';ui.dnsEnable=Boolean(prefs().dnsOverride);ui.panel=op;break;
    case 'dns-save':finish('dns',{text:edits.dnsDraft,enabled:ui.dnsEnable});return;
  }
  render();
});
root.addEventListener('input',event=>{
  const el=event.target;
  if(el.dataset.edit)edits[el.dataset.edit]=el.value;
  if(!el.matches('[data-search]'))return;
  const logs=ui.audit==='logs';
  ui[logs?'logSearch':'ruleSearch']=el.value;scroll[ui.audit]=0;
  const results=main.querySelector('[data-audit-results]');
  results.innerHTML=auditContents(logs);
  paintAudit(results.querySelector('.audit-grid'));
});
root.addEventListener('change',event=>{
  const el=event.target,k=el.dataset.pref;
  if(el.matches('[data-upload]')){
    readYamlFile(el.files[0]);
    return;
  }
  if(!k)return;
  if(k==='startup'||k==='proxy'){fire(k,{value:el.checked},render);return;}
  if(k==='dns'&&el.checked){edits.dnsDraft=prefs().dnsYaml??'';ui.dnsEnable=true;ui.panel='dns';render();return;}
  const options={dns:'dnsOverride',ipv6:'ipv6',auto:'autoRefreshIp',autoDelay:'autoRefreshDelay',autoNodes:'autoRefreshNodeDelay',saveDelay:'saveDelayResults'};
  if(options[k])fire('preference',{name:options[k],value:el.checked},render);
});
root.addEventListener('dragover',event=>{
  const zone=event.target.closest('[data-yaml-drop]');
  if(!zone||pending||!event.dataTransfer.types.includes('Files'))return;
  event.preventDefault();
  event.dataTransfer.dropEffect='copy';zone.classList.add('dragging');
});
root.addEventListener('dragleave',event=>{
  const zone=event.target.closest('[data-yaml-drop]');
  if(zone&&!zone.contains(event.relatedTarget))zone.classList.remove('dragging');
});
root.addEventListener('drop',event=>{
  const zone=event.target.closest('[data-yaml-drop]');
  if(!zone||!event.dataTransfer.files.length)return;
  event.preventDefault();zone.classList.remove('dragging');
  readYamlFile(event.dataTransfer.files[0]);
});
root.addEventListener('scroll',event=>{
  const grid=event.target;
  if(choiceTrigger&&(grid===pageContent||grid.matches?.('.sheet')))positionChoice();
  if(!grid.matches?.('.audit-grid'))return;
  scroll[ui.audit]=grid.scrollTop;
  if(ui.audit==='logs'&&grid.scrollTop>1&&ui.logSnapshot===null){
    ui.logSnapshot=(model.logs??[]).slice();
    const status=main.querySelector('.audit-status');
    status.title='已固定 · 可查看历史';status.classList.add('paused');status.innerHTML='<span class="dot"></span>已固定 · 可查看历史';
    main.querySelector('[data-act="pause"]').textContent='回到最新';
  }
  paintAudit(grid);
},true);
root.addEventListener('keydown',event=>{
  if(choiceTrigger){
    if(event.key==='Escape'){
      event.preventDefault();closeChoice(true);return;
    }
    if(event.key==='Tab'){closeChoice(true);}
    else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      const options=[...choiceTrigger.nextElementSibling.querySelectorAll('[role="option"]')];
      const index=options.indexOf(document.activeElement);
      const next=event.key==='Home'?0:event.key==='End'?options.length-1:
        (index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
      event.preventDefault();options[next]?.focus();return;
    }
  }else if(event.target.matches('[data-choice-toggle]')&&(event.key==='ArrowDown'||event.key==='ArrowUp')){
    event.preventDefault();openChoice(event.target);return;
  }
  if(event.key==='Escape'&&(ui.selector||ui.panel)){
    event.preventDefault();
    close();
    return;
  }
  if(event.key!=='Tab'||!(ui.selector||ui.panel))return;
  const list=[...dialogHost.querySelectorAll('.sheet :is(button,input,select,textarea,[tabindex="0"]):not(:disabled)')];
  if(!list.length){event.preventDefault();return;}
  if(event.target===(event.shiftKey?list[0]:list.at(-1))){
    event.preventDefault();(event.shiftKey?list.at(-1):list[0])?.focus();
  }
});
root.querySelector('.titlebar').addEventListener('mousedown',event=>{
  if(event.button===0&&!event.target.closest('button'))bridge?.postMessage({op:event.detail===2?'maximize':'drag'});
});

function keyFor(next){
  const s=next.state;
  return JSON.stringify([ui.page=== 'rules'?ui.audit==='rules'?[next.rules,next.ruleEditor]:ui.logSnapshot===null?next.logs:null:null,
    ui.page==='settings'?[next.startup,s.systemProxy,next.clientVersion]:null,ui.page==='settings'||ui.panel==='update-result'?s.updates:null,next.tunStatus,next.serviceReady,s.coreVersion,s.tunCoreVersion,
    s.connected,s.preferences,s.uiRevision??s.items,s.selectedFrontId,s.selectedBackId,s.mode,next.connectionPending,next.connectionFailed,
    ui.page==='home'||ui.panel==='ip-detail'?[next.ip,next.ipBusy,next.ipBusyFamily,next.ipError]:null,
    ui.page==='home'?[next.telemetry.frontSelected,next.telemetry.exitSelected,next.telemetry.frontActual,next.telemetry.exitActual]:null,
    ui.page==='home'||ui.selector?next.delays:null,next.logStream,next.measurementKeys]);
}
let pressedControl=null,queuedSnapshot=null;
function applySnapshot(message){
  const reveal=desktopHost&&firstSnapshot;
  firstSnapshot=false;
  const before=keyFor(model);
  model={clientVersion:model.clientVersion,...message.model};
  if(message.page)page(message.page,false);
  if((message.page||before!==keyFor(model))&&!(ui.panel==='add'&&document.activeElement?.matches('[data-upload]')))render();
  else{updateFooter();tickIpCountdown();}
  if(reveal)requestAnimationFrame(()=>requestAnimationFrame(()=>bridge.postMessage({op:'first-frame'})));
}
root.addEventListener('pointerdown',event=>{
  if(event.isPrimary&&event.button===0&&event.target.closest('button,input,select,textarea'))pressedControl={id:event.pointerId};
},true);
function releaseControl(event){
  if(pressedControl===null||event.type!=='blur'&&event.pointerId!==pressedControl.id)return;
  const pointer=pressedControl;
  // A framework snapshot can arrive between pointerup and the browser click.
  requestAnimationFrame(()=>{
    if(pressedControl!==pointer)return;
    pressedControl=null;
    if(queuedSnapshot){const latest=queuedSnapshot;queuedSnapshot=null;applySnapshot(latest);}
  });
}
window.addEventListener('pointerup',releaseControl,true);
window.addEventListener('pointercancel',releaseControl,true);
window.addEventListener('blur',releaseControl);
bridge?.addEventListener('message',event=>{
  const message=event.data;
  if(message.type==='snapshot'){
    if(pressedControl!==null&&!firstSnapshot)queuedSnapshot={...message,page:message.page??queuedSnapshot?.page};
    else applySnapshot(message);
  }else if(message.type==='reply'){
    const waiting=waiters.get(message.id);
    if(!waiting)return;
    waiters.delete(message.id);
    if(message.error)waiting.reject(new Error(message.error));
    else waiting.resolve(message.value);
  }else if(message.type==='notice')notice(message.message,message.error);
  else if(message.type==='resize-tracking')document.documentElement.toggleAttribute('data-resize-tracking',message.active);
  else if(message.type==='window-state'){
    document.documentElement.toggleAttribute('data-no-resize',!message.canResize);
    document.documentElement.removeAttribute('data-keyboard-focus');
  }else if(message.type==='window-focus-restored')document.documentElement.removeAttribute('data-keyboard-focus');
  else if(message.type==='open-updates')openUpdate(message.kind,true);
});
render();
new ResizeObserver(()=>{
  const grid=main.querySelector('.audit-grid');
  if(grid)paintAudit(grid);
  positionChoice();
}).observe(main);
setInterval(tickIpCountdown,500);
if(desktopHost)setInterval(refreshVisibleNodeDelays,1000);
bridge?.postMessage({op:'ready'});
