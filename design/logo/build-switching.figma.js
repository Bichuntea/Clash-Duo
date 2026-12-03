const page=await figma.getNodeByIdAsync('124:2');await figma.setCurrentPageAsync(page);
if(page.children.some(n=>n.name==='Clash Duo / Runtime body'))throw new Error('Switching library exists; use its ledger for updates.');
const created=[],removed=[],mutated=[],rec=n=>{created.push(n.id);return n;};
const tokens={};for(const[k,id]of Object.entries(ledger.variables))tokens[k]=await figma.variables.getVariableByIdAsync(id);
function bind(root){for(const n of root.findAll(()=>true))for(const prop of ['fills','strokes'])if(prop in n&&Array.isArray(n[prop]))n[prop]=n[prop].map(p=>{if(p.type!=='SOLID')return p;const h='#'+['r','g','b'].map(k=>Math.round(p.color[k]*255).toString(16).padStart(2,'0')).join('');const k=Object.keys(palette).find(k=>palette[k].toLowerCase()===h);return k?figma.variables.setBoundVariableForPaint(p,'color',tokens[k]):p;});}
function component(name,svg){const c=rec(figma.createComponent());c.name=name;c.resize(256,256);c.fills=[];c.clipsContent=false;const m=figma.createNodeFromSvg(svg);m.name='Editable vectors';c.appendChild(m);m.x=0;m.y=0;bind(m);created.push(m.id,...m.findAll(()=>true).map(n=>n.id));c.exportSettings=[{format:'SVG',suffix:'',contentsOnly:true}];return c;}
function combine(name,items,x,y,cols){const set=rec(figma.combineAsVariants(items,page));set.name=name;set.fills=[];items.forEach((c,i)=>{c.x=24+i%cols*280;c.y=24+Math.floor(i/cols)*280;});set.resize(cols*280+24,Math.ceil(items.length/cols)*280+24);set.x=x;set.y=y;return set;}
const body={},badge={};
for(const tone of ['Color','Dark','Light'])for(const mode of ['Normal','Chain'])for(const detail of ['Standard','Small']){
 const micro=detail==='Small';let svg=logoSvg({mode,tone,micro});svg=svg.replace('<g fill="none"',`<g transform="scale(${micro?.90:.94})" fill="none"`);
 const c=component(`Route=${mode}, Tone=${tone}, Detail=${detail}`,svg);body[mode+'/'+tone+'/'+detail]=c;
}
const bodySet=combine('Clash Duo / Runtime body',Object.values(body),4000,100,6);
const symbols=['Disconnected','Connecting','Connected','Degraded','Error','System','TUN','Rule','Global','Direct'];
for(const tone of ['Color','Dark','Light'])for(const symbol of symbols){const isState=symbols.indexOf(symbol)<5;const svg=logoSvg({tone,state:isState?symbol:'Brand',badge:isState?null:symbol});const head=svg.slice(0,svg.indexOf('>')+1);const only=head+svg.slice(svg.indexOf('<g id="status-badge">'));const c=component('Symbol='+symbol+', Tone='+tone,only);badge[symbol+'/'+tone]=c;}
const badgeSet=combine('Clash Duo / Runtime badge',Object.values(badge),4000,800,10);
function childInstance(c,master,name,size){const i=rec(master.createInstance());i.name=name;c.appendChild(i);if(size!==256)i.rescale(size/256);i.x=0;i.y=0;return i;}
const composition=[];
for(const family of ['connection','tray','modes'])for(const[key,id]of Object.entries(ledger.components[family])){
 const c=await figma.getNodeByIdAsync(id);if(c?.type!=='COMPONENT'||c.parent.parent.id!==page.id)throw new Error('Component scope mismatch');
 let route='Chain',tone='Color',detail='Standard',symbol=key;
 if(family!=='modes'){const a=key.split('/');route=a[0];symbol=a[1];if(family==='tray'){tone=a[2];detail='Small';}}
 const old=c.children.find(n=>n.name==='Editable mark');if(!old)throw new Error('Expected editable mark');
 childInstance(c,body[route+'/'+tone+'/'+detail],'Main mark',c.width);childInstance(c,badge[symbol+'/'+tone],'Status badge',c.width);
 removed.push(old.id,...old.findAll(()=>true).map(n=>n.id));old.remove();mutated.push(c.id);composition.push({id:c.id,body:body[route+'/'+tone+'/'+detail].id,badge:badge[symbol+'/'+tone].id,size:c.width});
}
const control=rec(figma.createComponent());control.name='Clash Duo / Switchable icon';control.resize(256,256);control.fills=[];control.x=4000;control.y=1800;control.clipsContent=false;
const bodyKey=control.addComponentProperty('Main mark','INSTANCE_SWAP',body['Chain/Color/Standard'].id);
const badgeKey=control.addComponentProperty('Badge','INSTANCE_SWAP',badge['Connected/Color'].id);
const showKey=control.addComponentProperty('Show badge','BOOLEAN',true);
const mainSlot=childInstance(control,body['Chain/Color/Standard'],'Main mark',256);mainSlot.componentPropertyReferences={mainComponent:bodyKey};
const badgeSlot=childInstance(control,badge['Connected/Color'],'Status badge',256);badgeSlot.componentPropertyReferences={mainComponent:badgeKey,visible:showKey};
control.editComponentProperty(bodyKey,{preferredValues:[{type:'COMPONENT_SET',key:bodySet.key}]});
control.editComponentProperty(badgeKey,{preferredValues:[{type:'COMPONENT_SET',key:badgeSet.key}]});
control.description='Fixed 256x256 canvas. Swap Main mark for route/theme/detail, Badge for status or capture/routing symbol; Show badge toggles visibility. Badge center 196,196, diameter 112, field opacity .9, glyph opacity 1. No icon text.';
return {createdNodeIds:created,removedNodeIds:removed,mutatedNodeIds:mutated,sets:{body:bodySet.id,badge:badgeSet.id},body:Object.fromEntries(Object.entries(body).map(([k,v])=>[k,v.id])),badge:Object.fromEntries(Object.entries(badge).map(([k,v])=>[k,v.id])),control:{id:control.id,properties:{bodyKey,badgeKey,showKey}},composition,summary:{sharedBodies:12,sharedBadges:30,composedVariants:32}};
