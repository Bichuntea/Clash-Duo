// Run after figma-logo-source.js, with ledger injected from figma-state.json.
const page=await figma.getNodeByIdAsync(ledger.pageId);await figma.setCurrentPageAsync(page);
const targets=[];
for(const [key,id]of Object.entries(ledger.components.base))targets.push({id,key,options:{tone:key==='Brand'?'Color':key==='MonoDark'?'Dark':'Light'},reverse:key==='Reverse'});
for(const [key,id]of Object.entries(ledger.components.connection)){const [mode,state]=key.split('/');targets.push({id,key,options:{mode,state}});}
for(const [key,id]of Object.entries(ledger.components.tray)){const [mode,state,tone]=key.split('/');targets.push({id,key,options:{mode,state,tone,micro:true}});}
for(const [key,id]of Object.entries(ledger.components.modes))targets.push({id,key,options:{badge:key}});
const tokens={};for(const [k,id]of Object.entries(ledger.variables))tokens[k]=await figma.variables.getVariableByIdAsync(id);
const created=[],removed=[],mutated=[],audit=[];
function bind(root){for(const n of root.findAll(()=>true)){for(const prop of ['fills','strokes']){if(!(prop in n)||!Array.isArray(n[prop]))continue;n[prop]=n[prop].map(p=>{if(p.type!=='SOLID')return p;const hex='#'+['r','g','b'].map(k=>Math.round(p.color[k]*255).toString(16).padStart(2,'0')).join('');const k=Object.keys(palette).find(k=>palette[k].toLowerCase()===hex);return k?figma.variables.setBoundVariableForPaint(p,'color',tokens[k]):p;});}}}
for(const t of targets){
 const c=await figma.getNodeByIdAsync(t.id);if(c?.type!=='COMPONENT'||c.parent.parent.id!==page.id)throw new Error('Unexpected component location: '+t.id);
 const old=c.children.filter(n=>n.name==='Editable mark');if(old.length!==1)throw new Error('Unexpected mark count: '+c.id);
 const mark=figma.createNodeFromSvg(logoSvg(t.options));mark.name='Editable mark';c.appendChild(mark);mark.rescale(c.width/256);mark.x=0;mark.y=0;bind(mark);
 if(t.reverse){const right=mark.findAllWithCriteria({types:['VECTOR']}).find(n=>n.name==='head-right');right.strokes=right.strokes.map(p=>figma.variables.setBoundVariableForPaint(p,'color',tokens.sage));}
 created.push(mark.id,...mark.findAll(()=>true).map(n=>n.id));
 removed.push(old[0].id,...old[0].findAll(()=>true).map(n=>n.id));old[0].remove();mutated.push(c.id);
 const field=mark.findAllWithCriteria({types:['VECTOR']}).find(n=>n.name==='status-field');audit.push({id:c.id,name:c.name,eyeCount:mark.findAllWithCriteria({types:['VECTOR']}).filter(n=>n.name.startsWith('eye-')).length,badgeDiameter:field?field.width:0,size:c.width});
}
return {createdNodeIds:created,removedNodeIds:removed,mutatedNodeIds:mutated,audit,scope:page.id,summary:{components:targets.length,regularBadgeDiameter:104,trayBadgeDiameter:14,bodyScale:.94,trayBodyScale:.90,badgeOpacity:.86,trayBadgeOpacity:.92}};
