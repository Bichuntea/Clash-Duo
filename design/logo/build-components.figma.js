const page=await figma.getNodeByIdAsync('124:2');
await figma.setCurrentPageAsync(page);
if(page.children.some(n=>n.name==='Clash Duo / Logo')) throw new Error('Logo component set already exists; read ledger before updating.');
const created=[], record=n=>{created.push(n.id);return n;};
const tokenMap={};
const collections=await figma.variables.getLocalVariableCollectionsAsync();
let collection=collections.find(c=>c.name==='Clash Duo / Logo');
if(!collection){collection=figma.variables.createVariableCollection('Clash Duo / Logo');collection.renameMode(collection.modes[0].modeId,'Default');}
const existing=await figma.variables.getLocalVariablesAsync();
const alias={ink:'VariableID:52:10',white:'VariableID:52:13',muted:'VariableID:52:11',blue:'VariableID:52:17',success:'VariableID:52:15',error:'VariableID:52:16',canvas:'VariableID:52:3',dark:'VariableID:52:10'};
for(const [name,hex] of Object.entries(palette)){
 let v=existing.find(v=>v.name===name && v.variableCollectionId===collection.id);
 if(!v){v=figma.variables.createVariable(name,collection,'COLOR'); v.scopes=['SHAPE_FILL','STROKE_COLOR','FRAME_FILL','TEXT_FILL']; const h=hex.slice(1); const val=alias[name]?{type:'VARIABLE_ALIAS',id:alias[name]}:{r:parseInt(h.slice(0,2),16)/255,g:parseInt(h.slice(2,4),16)/255,b:parseInt(h.slice(4,6),16)/255,a:1};v.setValueForMode(collection.modes[0].modeId,val);v.setVariableCodeSyntax('WEB','--duo-logo-'+name);}
 tokenMap[name]=v;
}
function bindGeometry(root){
 for(const n of root.findAll(()=>true)){
  for(const prop of ['fills','strokes']){
   if(!(prop in n)||!Array.isArray(n[prop]))continue;
   n[prop]=n[prop].map(p=>{if(p.type!=='SOLID')return p;const hex='#'+['r','g','b'].map(k=>Math.round(p.color[k]*255).toString(16).padStart(2,'0')).join(''); const name=Object.keys(palette).find(k=>palette[k].toLowerCase()===hex);return name?figma.variables.setBoundVariableForPaint(p,'color',tokenMap[name]):p;});
  }
 }
}
function make(name,options,size=256){
 const c=record(figma.createComponent());c.name=name;c.resize(size,size);c.fills=[];c.clipsContent=false;
 const svg=figma.createNodeFromSvg(logoSvg(options));svg.name='Editable mark';c.appendChild(svg);svg.rescale(size/256);svg.x=0;svg.y=0;bindGeometry(svg);
 c.description='Clash Duo: human-selected split cat silhouette; enlarged round linked eyes with tapered central necks. Transparent icon; no text. '+JSON.stringify(options);
 c.exportSettings=[{format:'SVG',suffix:'',contentsOnly:true}];
 for(const n of [svg,...svg.findAll(()=>true)])created.push(n.id);
 return c;
}
// Variant naming and grid construction follow the skill helper createComponentWithVariants.
// Explicit inventories avoid invalid Normal/Degraded combinations and keep sets below 30 variants.
function combine(name,variants,x,y,cols,cell){
 const set=record(figma.combineAsVariants(variants,page));set.name=name;set.fills=[];
 variants.forEach((v,i)=>{v.x=24+(i%cols)*(cell+24);v.y=24+Math.floor(i/cols)*(cell+24);});
 set.resize(48+cols*cell+(cols-1)*24,48+Math.ceil(variants.length/cols)*cell+(Math.ceil(variants.length/cols)-1)*24);set.x=x;set.y=y;
 return set;
}
const base={};
for(const [style,tone] of [['Brand','Color'],['Reverse','Light'],['MonoDark','Dark'],['MonoLight','Light']]){
 const c=make('Style='+style,{tone});
 if(style==='Reverse') {const mark=c.children[0];const n=mark.findAllWithCriteria({types:['VECTOR']});const r=n.find(n=>n.name==='head-right');if(r)r.strokes=[figma.variables.setBoundVariableForPaint({type:'SOLID',color:{r:.38,g:.59,b:.42}},'color',tokenMap.sage)];}
 base[style]=c;
}
const baseSet=combine('Clash Duo / Logo',Object.values(base),2100,100,4,256);
const runtime={};
for(const s of states){runtime[s.mode+'/'+s.state]=make('Route='+s.mode+', State='+s.state,{mode:s.mode,state:s.state});}
const runtimeSet=combine('Clash Duo / Connection',Object.values(runtime),2100,500,5,256);
const tray={};
for(const tone of ['Dark','Light'])for(const s of states){tray[s.mode+'/'+s.state+'/'+tone]=make('Route='+s.mode+', State='+s.state+', Tone='+tone,{mode:s.mode,state:s.state,tone,micro:true},32);}
const traySet=combine('Clash Duo / Tray',Object.values(tray),2100,1200,9,32);
const modes={};
for(const badge of ['System','TUN','Rule','Global','Direct'])modes[badge]=make('Mode='+badge,{badge});
const modesSet=combine('Clash Duo / Mode preview',Object.values(modes),2100,1500,5,256);
const result={createdNodeIds:created,collections:{logo:collection.id},variables:Object.fromEntries(Object.entries(tokenMap).map(([k,v])=>[k,v.id])),sets:{base:baseSet.id,connection:runtimeSet.id,tray:traySet.id,modes:modesSet.id},components:{base:Object.fromEntries(Object.entries(base).map(([k,v])=>[k,v.id])),connection:Object.fromEntries(Object.entries(runtime).map(([k,v])=>[k,v.id])),tray:Object.fromEntries(Object.entries(tray).map(([k,v])=>[k,v.id])),modes:Object.fromEntries(Object.entries(modes).map(([k,v])=>[k,v.id]))},counts:{base:4,connection:9,tray:18,modes:5}};
return result;
