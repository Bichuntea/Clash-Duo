// Canonical editable geometry for the human-selected enlarged-loop eye direction.
// SVG paths are imported into Figma as vectors, never as bitmap fills.
const palette = {ink:'#20262D',sage:'#62966C',white:'#FFFFFF',muted:'#697783',blue:'#365674',success:'#207B54',amber:'#A47727',error:'#A63E45',canvas:'#F2F3F5',dark:'#20262D'};
const states = [
  {mode:'Normal',state:'Disconnected',label:'普通 · 未连接'},
  {mode:'Normal',state:'Connecting',label:'普通 · 连接中'},
  {mode:'Normal',state:'Connected',label:'普通 · 已连接'},
  {mode:'Normal',state:'Error',label:'普通 · 连接失败'},
  {mode:'Chain',state:'Disconnected',label:'链式 · 未连接'},
  {mode:'Chain',state:'Connecting',label:'链式 · 连接中'},
  {mode:'Chain',state:'Connected',label:'链式 · 双段已连接'},
  {mode:'Chain',state:'Degraded',label:'链式 · 单段异常'},
  {mode:'Chain',state:'Error',label:'链式 · 链路失败'}
];
// Smooth offset ribbon: continuous Bezier centerlines, gently tapered necks and round caps.
function eyeRibbon(segments, reverseTaper=false) {
  const points=[];
  for(let j=0;j<segments.length;j++)for(let i=j?1:0;i<=20;i++){
    const t=i/20,u=1-t,[a,b,c,d]=segments[j];
    const x=u*u*u*a[0]+3*u*u*t*b[0]+3*u*t*t*c[0]+t*t*t*d[0];
    const y=u*u*u*a[1]+3*u*u*t*b[1]+3*u*t*t*c[1]+t*t*t*d[1];
    const dx=3*u*u*(b[0]-a[0])+6*u*t*(c[0]-b[0])+3*t*t*(d[0]-c[0]);
    const dy=3*u*u*(b[1]-a[1])+6*u*t*(c[1]-b[1])+3*t*t*(d[1]-c[1]);
    const progress=(j+t)/segments.length, neck=reverseTaper?1-progress:progress;
    const blend=Math.min(neck/.20,1),smooth=blend*blend*(3-2*blend),r=(5.2+2.4*smooth)/2;
    const length=Math.hypot(dx,dy);points.push({x,y,nx:-dy/length,ny:dx/length,r});
  }
  const side=sign=>points.map(p=>[p.x+sign*p.nx*p.r,p.y+sign*p.ny*p.r]);
  const a=side(1),b=side(-1).reverse(),fmt=n=>Number(n.toFixed(4));
  function spline(p){let s='';for(let i=0;i<p.length-1;i++){const p0=p[Math.max(0,i-1)],p1=p[i],p2=p[i+1],p3=p[Math.min(p.length-1,i+2)];s+=` C${fmt(p1[0]+(p2[0]-p0[0])/6)} ${fmt(p1[1]+(p2[1]-p0[1])/6)} ${fmt(p2[0]-(p3[0]-p1[0])/6)} ${fmt(p2[1]-(p3[1]-p1[1])/6)} ${fmt(p2[0])} ${fmt(p2[1])}`;}return s;}
  const last=points[points.length-1],first=points[0];
  return `M${fmt(a[0][0])} ${fmt(a[0][1])}`+spline(a)+` A${fmt(last.r)} ${fmt(last.r)} 0 0 0 ${fmt(b[0][0])} ${fmt(b[0][1])}`+spline(b)+` A${fmt(first.r)} ${fmt(first.r)} 0 0 0 ${fmt(a[0][0])} ${fmt(a[0][1])} Z`;
}
const leftEyeCurves=[[[129,145],[122,134],[105,125],[85,125]],[[85,125],[65,125],[54,134],[54,147]],[[54,147],[54,160],[68,170],[86,170]],[[86,170],[98,170],[106,168],[113,165]]];
const rightEyeCurves=[[[141,131],[150,127],[160,125],[170,125]],[[170,125],[190,125],[202,134],[202,147]],[[202,147],[202,160],[188,170],[170,170]],[[170,170],[152,170],[133,160],[123,151]]];
function logoSvg({mode='Chain',state='Brand',tone='Color',micro=false,badge=null}={}) {
  const mono=tone!=='Color', fg=tone==='Light'?palette.white:palette.ink;
  const inverse=tone==='Light'?palette.ink:palette.white;
  let left=mono?fg:palette.ink, right=mono?fg:palette.sage, eye=mono?fg:palette.ink;
  // Keep the body palette stable while switching state; only the badge encodes status.
  const sw=micro?24:21;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path id="head-left" d="M115 65 L86 65 L51 29 L43 92 C23 117 22 156 34 183 C47 211 73 225 105 219 L115 217" stroke="${left}" stroke-width="${sw}"/><path id="head-right" d="M141 65 L170 65 L205 29 L213 92 C233 117 234 156 222 183 C209 211 183 225 151 219 L141 217" stroke="${right}" stroke-width="${sw}"/>`;
  if(mode==='Normal') {
    s+=`<ellipse id="eye-left" cx="86" cy="147" rx="30" ry="22" stroke="${eye}" stroke-width="${micro?13:7}"/><ellipse id="eye-right" cx="170" cy="147" rx="30" ry="22" stroke="${eye}" stroke-width="${micro?13:7}"/>`;
  } else if(micro) {
    s+=`<path id="eye-left" d="M128 139 C120 129 105 125 85 125 C65 125 54 134 54 147 C54 160 68 170 86 170 C98 170 106 168 113 165" stroke="${eye}" stroke-width="13"/><path id="eye-right" d="M141 131 C150 127 160 125 170 125 C190 125 202 134 202 147 C202 160 188 170 170 170 C152 170 134 166 122 158" stroke="${eye}" stroke-width="13"/>`;
  } else {
    s+=`<path id="eye-left" fill="${eye}" d="${eyeRibbon(leftEyeCurves)}"/><path id="eye-right" fill="${eye}" d="${eyeRibbon(rightEyeCurves,true)}"/>`;
  }
  if(!micro) s+=`<path id="mouth" d="M119 185 Q128 189 137 185" stroke="${eye}" stroke-width="4"/>`;
  s+='</g>';
  // Runtime marks reserve a clear lower-right zone for an independent, prominent badge.
  if(state!=='Brand' || badge)s=s.replace('<g fill="none"',`<g transform="scale(${micro?.90:.94})" fill="none"`);
  if(state!=='Brand' || badge) {
    const type=badge||state;
    const color=mono?fg:({Disconnected:palette.muted,Connecting:palette.blue,Connected:palette.success,Degraded:palette.amber,Error:palette.error}[state]||palette.blue);
    s+=`<g id="status-badge"><circle id="status-field" cx="196" cy="196" r="56" fill="${color}" opacity=".9"/>`;
    const stroke=mono?inverse:palette.white;
    const glyphs={
      Disconnected:'<path d="M202 211 H226"/>',Connecting:'<path d="M204 221 A14 14 0 1 1 228 207"/>',
      Connected:'<path d="M202 211 L210 219 L227 202"/>',Degraded:'<path d="M214 198 V213 M214 222 V223"/>',Error:'<path d="M204 201 L224 221 M224 201 L204 221"/>',
      System:'<rect x="201" y="200" width="26" height="18" rx="2"/><path d="M214 218 V224 M207 224 H221"/>',
      TUN:'<path d="M202 201 H226 M214 201 V224"/>',Rule:'<path d="M204 203 H224 M204 211 H218 M204 219 H224"/>',
      Global:'<circle cx="214" cy="211" r="13"/><path d="M201 211 H227 M214 198 C207 206 207 216 214 224 C221 216 221 206 214 198"/>',
      Direct:'<path d="M201 211 H227 M219 203 L227 211 L219 219"/>'
    };
    s+=`<g id="status-glyph" transform="translate(196 196) scale(2.35) translate(-214 -211)" fill="none" stroke="${stroke}" stroke-width="${type==='Global'?4:7}" stroke-linecap="round" stroke-linejoin="round">${glyphs[type]}</g></g>`;
  }
  return s+'</svg>';
}
