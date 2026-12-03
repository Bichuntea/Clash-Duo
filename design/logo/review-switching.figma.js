const page=await figma.getNodeByIdAsync('124:2');await figma.setCurrentPageAsync(page);
await Promise.all(['Regular','Bold'].map(style=>figma.loadFontAsync({family:'Noto Sans SC',style})));
const review=await figma.getNodeByIdAsync('156:690');if(review.children.some(n=>n.name==='05 · Easy switching'))throw new Error('Switching review already exists');
const created=[],mutated=[review.id],rec=n=>{created.push(n.id);return n;};
const ink=await figma.variables.getVariableByIdAsync(ledger.variables.ink),muted=await figma.variables.getVariableByIdAsync(ledger.variables.muted),white=await figma.variables.getVariableByIdAsync(ledger.variables.white);
const paint=v=>[figma.variables.setBoundVariableForPaint({type:'SOLID',color:{r:0,g:0,b:0}},'color',v)];
function frame(name,dir,width,pad=0,fill=null){const f=rec(figma.createAutoLayout(dir));f.name=name;f.resize(width,1);f.primaryAxisSizingMode=dir==='VERTICAL'?'AUTO':'FIXED';f.counterAxisSizingMode=dir==='VERTICAL'?'FIXED':'AUTO';f.itemSpacing=16;f.paddingTop=f.paddingRight=f.paddingBottom=f.paddingLeft=pad;f.fills=fill?paint(fill):[];f.clipsContent=false;return f;}
function label(parent,str,size=13,bold=false,width=1344){const t=rec(figma.createText());t.fontName={family:'Noto Sans SC',style:bold?'Bold':'Regular'};t.characters=str;t.fontSize=size;t.lineHeight={unit:'PERCENT',value:150};t.fills=paint(bold?ink:muted);parent.appendChild(t);t.textAutoResize='HEIGHT';t.resize(width,t.height);return t;}
const section=frame('05 · Easy switching','VERTICAL',1344);const index=review.children.findIndex(n=>n.name==='Implementation notes');review.insertChild(index,section);
label(section,'05  图标切换 · 固定骨架与独立角标',23,true);
label(section,'所有状态使用同一画布、同一猫形位置、同一角标锚点。切换连接状态只替换角标；普通 / 链式只切换眼环，整体大小不变。',14);
const control=await figma.getNodeByIdAsync(switching.control.id),keys=switching.control.properties;
const trials=[];
async function example(row,title,symbol,route='Chain',show=true){const card=frame(title,'VERTICAL',256,20,white);card.cornerRadius=14;card.counterAxisAlignItems='CENTER';row.appendChild(card);const i=rec(control.createInstance());card.appendChild(i);i.setProperties({[keys.bodyKey]:switching.body[route+'/Color/Standard'],[keys.badgeKey]:switching.badge[symbol+'/Color'],[keys.showKey]:show});i.rescale(96/256);label(card,title,13,true,216);const children=i.children.filter(n=>n.type==='INSTANCE');trials.push({id:i.id,title,size:[i.width,i.height],slots:children.map(n=>({id:n.id,name:n.name,x:n.x,y:n.y,width:n.width,height:n.height,visible:n.visible}))});}
const states=frame('State switch examples','HORIZONTAL',1344);section.appendChild(states);
for(const[s,t]of [['Disconnected','未连接'],['Connecting','连接中'],['Connected','已连接'],['Degraded','链路异常'],['Error','连接失败']])await example(states,t,s);
const modes=frame('Mode switch examples','HORIZONTAL',1344);section.appendChild(modes);
for(const[t,s,r,v]of [['普通 · 已连接','Connected','Normal',true],['链式 · 已连接','Connected','Chain',true],['TUN 模式预览','TUN','Chain',true],['直连模式预览','Direct','Chain',true],['关闭角标显示','Connected','Chain',false]])await example(modes,t,s,r,v);
label(section,'Figma 控件：Main mark 选择猫形 / 深浅主题 / 细节级别；Badge 选择状态或模式；Show badge 一键隐藏。已有运行组件继续用 Route / State / Tone 切换。',13);
label(section,'显示优先级：失败 > 链路异常 > 连接中 > 已连接 > 未连接。状态角标始终优先；系统代理 / TUN / 路由模式在提示和菜单中说明，避免同时堆叠多个小角标。',13);
label(section,'运行时建议：采用最后一次模式选择，连接结果确认后再更新图标；避免短时间内反复闪过中间状态。以上为交互约定，尚未接入软件。',13);
const desc=await figma.getNodeByIdAsync('156:759');desc.characters='普通模式：双眼环分开；链式模式：双眼环交扣。主标颜色与位置固定，仅以右下角独立标记表达状态，切换时不跳动。';mutated.push(desc.id);
const bad=trials.filter(t=>t.size[0]!==96||t.size[1]!==96||t.slots.some(s=>s.x!==0||s.y!==0||Math.abs(s.width-96)>.01||Math.abs(s.height-96)>.01));
return {createdNodeIds:created,mutatedNodeIds:mutated,sectionId:section.id,trialInstances:trials,alignmentErrors:bad.map(t=>t.id),reviewBounds:{width:review.width,height:review.height}};
