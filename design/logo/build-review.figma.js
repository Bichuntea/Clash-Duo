const page=await figma.getNodeByIdAsync('124:2');await figma.setCurrentPageAsync(page);
if(page.children.some(n=>n.name==='Clash Duo · Logo 与运行状态设计稿'))throw new Error('Review already exists; update by ledger ID.');
await Promise.all(['Regular','Bold'].map(style=>figma.loadFontAsync({family:'Noto Sans SC',style})));
const created=[],record=n=>{created.push(n.id);return n;};
const token={};for(const [k,id]of Object.entries(ledger.variables))token[k]=await figma.variables.getVariableByIdAsync(id);
const color=k=>[figma.variables.setBoundVariableForPaint({type:'SOLID',color:{r:0,g:0,b:0}},'color',token[k])];
function layout(name,dir='VERTICAL',width=1344,pad=0,bg=null){const f=record(figma.createAutoLayout(dir));f.name=name;f.resize(width,1);f.primaryAxisSizingMode=dir==='HORIZONTAL'?'FIXED':'AUTO';f.counterAxisSizingMode=dir==='HORIZONTAL'?'AUTO':'FIXED';f.itemSpacing=20;f.paddingTop=f.paddingBottom=f.paddingLeft=f.paddingRight=pad;f.fills=bg?color(bg):[];f.clipsContent=false;return f;}
function text(parent,str,size=14,bold=false,tone='ink',width=null){const t=record(figma.createText());t.fontName={family:'Noto Sans SC',style:bold?'Bold':'Regular'};t.fontSize=size;t.lineHeight={unit:'PERCENT',value:150};t.characters=str;t.fills=color(tone);parent.appendChild(t);if(width){t.textAutoResize='HEIGHT';t.resize(width,t.height);}return t;}
function row(parent,name,width=1344){const r=layout(name,'HORIZONTAL',width);r.itemSpacing=20;parent.appendChild(r);return r;}
async function instance(parent,id,size){const c=await figma.getNodeByIdAsync(id);const i=record(c.createInstance());parent.appendChild(i);i.rescale(size/c.width);return i;}
async function card(parent,id,title,description,width=252,size=96,dark=false){const c=layout(title,'VERTICAL',width,20,dark?'dark':'white');c.cornerRadius=16;c.itemSpacing=12;c.counterAxisAlignItems='CENTER';parent.appendChild(c);await instance(c,id,size);text(c,title,14,true,dark?'white':'ink',width-40);if(description)text(c,description,11,false,dark?'white':'muted',width-40);return c;}
const board=layout('Clash Duo · Logo 与运行状态设计稿','VERTICAL',1440,48,'canvas');page.appendChild(board);board.x=100;board.y=100;board.itemSpacing=32;
text(board,'CLASH DUO  /  IDENTITY & CONNECTION',12,true,'blue');
text(board,'双段猫形 · 链环眼',36,true);
text(board,'图标本体不含文字。放大圆润眼环，中央交扣收窄；石墨灰为基础，低饱和绿保留 Duo 的双段识别。',16,false,'muted',1344);
const hero=row(board,'01 · 主标与深浅背景');
await card(hero,ledger.components.base.Brand,'主 Logo · 桌面 / 启动器','透明画布；独立图标，不带名称与编号。',434,256);
await card(hero,ledger.components.base.Reverse,'反白配色 · 深色背景','保留品牌绿；深色界面中保持轮廓清楚。',434,256,true);
await card(hero,ledger.components.base.MonoDark,'单色主标 · 浅色背景','适合印刷、单色展示及受限色彩场景。',434,256);
text(board,'01  配色规范',23,true);
const swatches=row(board,'Palette');swatches.itemSpacing=12;
for(const [k,label,hex]of [['ink','石墨灰','#20262D'],['sage','品牌鼠尾草绿','#62966C'],['blue','连接中蓝灰','#365674'],['success','连接成功','#207B54'],['amber','链路降级','#A47727'],['error','连接失败','#A63E45'],['muted','未连接灰','#606B75']]){const c=layout(label,'VERTICAL',181,14,'white');c.cornerRadius=12;swatches.appendChild(c);const chip=record(figma.createRectangle());chip.resize(153,32);chip.cornerRadius=6;chip.fills=color(k);c.appendChild(chip);text(c,label,12,true);text(c,hex,12,false,'muted');}
text(board,'02  运行状态 · 普通 / 链式',23,true);
text(board,'普通模式：双眼环分开；链式模式：双眼环交扣。右下角使用独立形状标记，单色环境也能区分状态。',14,false,'muted',1344);
const normal=row(board,'Normal states');
const hints={Disconnected:'灰色 + 横杠；尚未建立代理连接。',Connecting:'蓝灰 + 开口圆弧；等待实际连接结果。',Connected:'绿色 + 对勾；连接确认后显示。',Degraded:'琥珀色 + 感叹号；部分链路不可用。',Error:'暗红 + 叉号；连接或整条链路失败。'};
for(const s of states.filter(s=>s.mode==='Normal'))await card(normal,ledger.components.connection[s.mode+'/'+s.state],s.label,hints[s.state],321,88);
const chain=row(board,'Chain states');chain.itemSpacing=16;
for(const s of states.filter(s=>s.mode==='Chain'))await card(chain,ledger.components.connection[s.mode+'/'+s.state],s.label,hints[s.state],256,88);
text(board,'03  托盘 · 原生尺寸与单色状态',23,true);
text(board,'16 / 24 px 使用加粗简化版：去掉嘴部，保留猫耳、双眼与状态形状。下面的图标按实际逻辑像素排布。',14,false,'muted',1344);
for(const tone of ['Dark','Light']){const strip=layout('Tray '+tone,'HORIZONTAL',1344,20,tone==='Light'?'dark':'white');strip.itemSpacing=16;board.appendChild(strip);for(const s of states){const cell=layout(s.label,'VERTICAL',130);cell.itemSpacing=10;cell.counterAxisAlignItems='CENTER';strip.appendChild(cell);const sizes=layout('16 / 24 / 32','HORIZONTAL',110);sizes.itemSpacing=12;sizes.counterAxisAlignItems='CENTER';cell.appendChild(sizes);for(const size of [16,24,32])await instance(sizes,ledger.components.tray[s.mode+'/'+s.state+'/'+tone],size);text(cell,s.label,10,false,tone==='Light'?'white':'ink',130);}}
const sizeRow=row(board,'Size specimens');sizeRow.counterAxisAlignItems='MAX';
for(const size of [16,24,32,48,256]){const cell=layout('Size '+size,'VERTICAL',size===256?320:220,16,'white');cell.cornerRadius=12;cell.counterAxisAlignItems='CENTER';sizeRow.appendChild(cell);await instance(cell,size<=24?ledger.components.tray['Chain/Connected/Dark']:ledger.components.base.Brand,size);text(cell,size+' px',12,false,'muted');}
text(board,'04  接管方式与路由模式 · 附加标记',23,true);
text(board,'模式与连接状态是不同维度。下列是模式预览；小托盘只显示最高优先级状态，完整模式写入托盘提示和菜单。',14,false,'muted',1344);
const modesRow=row(board,'Capture and routing modes');modesRow.itemSpacing=16;
for(const [k,label,desc]of [['System','系统代理','显示器形标记'],['TUN','TUN 接管','T 形标记'],['Rule','规则路由','三条分级短线'],['Global','全局路由','地球形标记'],['Direct','直连路由','直行箭头；不等于未连接']])await card(modesRow,ledger.components.modes[k],label,desc,256,88);
const notes=layout('Implementation notes','VERTICAL',1344,24,'white');notes.cornerRadius=16;notes.itemSpacing=8;board.appendChild(notes);
text(notes,'使用与实现约定',17,true);
text(notes,'• 桌面快捷方式保持主 Logo；运行时状态用于窗口、任务栏和托盘，不频繁改写快捷方式。',13,false,'muted',1296);
text(notes,'• 状态优先级：错误 > 链路降级 > 连接中 > 已连接 > 未连接；模式标记仅用于较大图标或预览。',13,false,'muted',1296);
text(notes,'• 连接中为静态圆弧稿；后续可旋转圆弧，减少动态效果时保持静态。链路降级须由实际分段健康结果驱动。',13,false,'muted',1296);
text(notes,'• SVG 为透明矢量；16 / 24 px 用简化组件。正式 ICO / PNG 交付需再按系统缩放倍率做像素栅格校准。',13,false,'muted',1296);
const all=board.findAll(()=>true),counts={};for(const n of all)counts[n.type]=(counts[n.type]||0)+1;
return {createdNodeIds:created,reviewId:board.id,bounds:{width:board.width,height:board.height},nodeTypes:counts,imageFilledCount:all.filter(n=>'fills'in n&&Array.isArray(n.fills)&&n.fills.some(p=>p.type==='IMAGE')).length,fontFamily:'Noto Sans SC'};
