using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

internal sealed class DuoHero : DuoCard {
 public bool Connected { get; private set; }
 public DuoHero(){Header=false;}
 public void SetConnection(bool connected){
  if(Connected==connected)return;
  Connected=connected;Invalidate(true);
 }
 protected override void OnPaintBackground(PaintEventArgs e){
  PaintGlass(e.Graphics);
 }
 public void PaintSection(Graphics graphics,int x,int y){
  var saved=graphics.Save();
  graphics.TranslateTransform(-x,-y);
  PaintGlass(graphics);
  graphics.Restore(saved);
 }
 void PaintGlass(Graphics graphics){
  if(Width<1||Height<1)return;
  Color start=Connected?Color.FromArgb(9,81,65):Color.FromArgb(218,225,233);
  Color middle=Connected?Color.FromArgb(12,107,88):Color.FromArgb(235,241,245);
  Color end=Connected?Color.FromArgb(80,157,148):Color.FromArgb(179,195,213);
  using(var gradient=new LinearGradientBrush(ClientRectangle,start,end,22F)){
   gradient.InterpolationColors=new ColorBlend{Colors=new[]{start,middle,end},Positions=new[]{0F,.56F,1F}};
   graphics.FillRectangle(gradient,ClientRectangle);
  }
  graphics.SmoothingMode=SmoothingMode.AntiAlias;
  float scale=graphics.DpiX/96F;
  DrawGlass(graphics,new RectangleF(Width-318*scale,-314*scale,390*scale,511*scale));
  DrawGlass(graphics,new RectangleF(-148*scale,Height-41*scale,450*scale,338*scale));
 }
 static void DrawGlass(Graphics graphics,RectangleF r){
  using(var path=new GraphicsPath()){
   path.AddEllipse(r);
   using(var glass=new PathGradientBrush(path){
    CenterColor=Color.FromArgb(4,225,242,248),
    SurroundColors=new[]{Color.FromArgb(145,223,240,255)}
   })graphics.FillPath(glass,path);
   using(var rim=new Pen(Color.FromArgb(145,250,255,255),1.4F))graphics.DrawPath(rim,path);
  }
 }
}

internal sealed class DuoUsageBar : Control {
 readonly double fraction;
 public DuoUsageBar(double fraction){this.fraction=fraction;SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);}
 protected override void OnPaint(PaintEventArgs e){
  e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
  using(var path=DuoCard.Shape(ClientRectangle,Height/2))
  using(var track=new SolidBrush(Color.FromArgb(215,230,224)))
  using(var used=new SolidBrush(Color.FromArgb(87,147,123))){
   e.Graphics.FillPath(track,path);
   e.Graphics.SetClip(path);
   e.Graphics.FillRectangle(used,0,0,(int)(Width*fraction),Height);
  }
 }
}

internal sealed class DuoTransfer : Control {
 public bool Down { get; set; }
 public DuoTransfer(){SetStyle(ControlStyles.UserPaint|ControlStyles.SupportsTransparentBackColor|ControlStyles.OptimizedDoubleBuffer,true);BackColor=Color.Transparent;AccessibleName="加速到落地";}
 protected override void OnPaint(PaintEventArgs e){
  float scale=e.Graphics.DpiX/96F;
  e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
  using(var shape=DuoCard.Shape(ClientRectangle,(int)(8*scale)))
  using(var background=new SolidBrush(Color.FromArgb(218,238,233)))e.Graphics.FillPath(background,shape);
  e.Graphics.TranslateTransform(Width/2F,Height/2F);
  if(Down)e.Graphics.RotateTransform(90);
  using(var pen=new Pen(Color.FromArgb(18,77,71),2.5F*scale){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
   e.Graphics.DrawLine(pen,-12.75F*scale,0,12.75F*scale,0);
   e.Graphics.DrawLines(pen,new[]{new PointF(7*scale,-5.75F*scale),new PointF(12.75F*scale,0),new PointF(7*scale,5.75F*scale)});
  }
 }
}

internal sealed class DuoRouteArt : Control {
 public Image Body, Badge;
 public DuoRouteArt(){SetStyle(ControlStyles.UserPaint|ControlStyles.SupportsTransparentBackColor|ControlStyles.OptimizedDoubleBuffer,true);BackColor=Color.Transparent;}
 protected override void OnPaint(PaintEventArgs e){
  e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
  var r=new Rectangle(1,1,Width-2,Height-2);
  if(r.Width<1||r.Height<1)return;
  using(var shape=DuoCard.Shape(r,Width/4))
  using(var fill=new LinearGradientBrush(r,Color.FromArgb(250,254,253),Color.FromArgb(166,205,202),60F))
  using(var border=new Pen(Color.White,1.3F)){
   e.Graphics.FillPath(fill,shape);e.Graphics.DrawPath(border,shape);
  }
  r.Inflate(-Width/9,-Height/9);
  e.Graphics.InterpolationMode=InterpolationMode.HighQualityBicubic;
  if(Body!=null)e.Graphics.DrawImage(Body,r);
  if(Badge!=null)e.Graphics.DrawImage(Badge,r);
 }
}

internal sealed partial class ProductWindow {
 DuoHero connectionHero;
 DuoRouteArt connectionArt;
 Label connectionCaption;
 DuoButton connectionAction;
 DuoTransfer transferArrow;

 void BuildHome(){
  bool chainMode=Chain;
  connectionHero=new DuoHero();
  var hero=connectionHero;
  surface.Controls.Add(hero);
  connectionArt=new DuoRouteArt();hero.Controls.Add(connectionArt);
  status=TextAt(hero,"未连接",0,0,100,35,26,true);
  connectionCaption=TextAt(hero,"",0,0,100,38,11);
  connectionAction=ButtonAt(hero,"连接",0,0,94,32,()=>Run(ToggleConnection));
  var network=TextAt(hero,"网络",0,0,34,28,11);
  var routing=TextAt(hero,"路由",0,0,34,28,11);
  var system=ButtonAt(hero,"系统代理",0,0,75,28,()=>SelectNetwork("system"));
  var tun=ButtonAt(hero,"虚拟网卡",0,0,75,28,()=>SelectNetwork("tun"));
  tun.Selected=S(Get(state,"preferences"),"network")=="tun";
  system.Selected=!tun.Selected;
  var modes=new List<DuoButton>();
  for(int i=0;i<3;i++){
   string mode=new[]{"rule","global","direct"}[i];
   var button=ButtonAt(hero,new[]{"规则","全局","直连"}[i],0,0,44,28,()=>Run(async()=>{await Api("/mode",new{mode});await Refresh();Render();}));
   button.Selected=S(state,"mode")==mode||(mode=="rule"&&S(state,"mode")=="");
   modes.Add(button);
  }
  var ipCard=BuildExitCard();
  surface.Controls.Remove(ipCard);hero.Controls.Add(ipCard);
  var path=Card("连接路径");
  var manage=ButtonAt(path,"管理订阅",0,0,96,26,()=>Navigate(1));manage.Quiet=true;
  var front=NodeCard(path,0);
  var back=chainMode?NodeCard(path,1):null;
  transferArrow=chainMode?new DuoTransfer():null;
  if(transferArrow!=null)path.Controls.Add(transferArrow);
  route=TextAt(path,"",0,0,340,20,11);route.ForeColor=Secondary;
  var device=TextAt(path,"本机  →",0,0,62,30,12);
  var target=TextAt(path,"→  目标网站",0,0,74,30,11);
  target.TextAlign=ContentAlignment.MiddleRight;
  var pathHint=TextAt(path,chainMode?"完整链路延迟":"当前线路延迟",0,0,112,28,11);pathHint.ForeColor=Secondary;
  var pathDelay=TextAt(path,routeDelay,0,0,116,28,12);
  pathDelay.Click+=(s,e)=>ShowDelayDetails(pathDelay);RestoreDelay("chain",pathDelay);
  var pathCheck=ButtonAt(path,chainMode?"检测完整链路":"检测当前线路",0,0,132,30,()=>Check("chain",pathDelay));
  pathCheck.Tag="check";
  var statistics=Card("连接统计");
  string[] names={"活跃连接","累计上传","累计下载","内核内存"};
  for(int i=0;i<4;i++){
   metrics[i]=TextAt(statistics,"—",0,0,140,25,16,true);
   metricNames[i]=TextAt(statistics,names[i],0,0,140,22,11);metricNames[i].ForeColor=Secondary;
  }
  layoutPage=()=>{
   int width=(int)Math.Round(surface.Width/scale),margin=TwoColumns?20:14,w=width-margin*2;
   bool wide=TwoColumns;
   int ipWidth=wide?(w-28)*48/100:(w-28)*57/100,ipX=w-ipWidth-14;
   int optionsY=174;
   Bounds(hero,margin,4,w,218);
   int art=wide?58:52;
   Bounds(connectionArt,18,34,art,art);
   Bounds(status,26+art,31,ipX-art-31,36);
   Bounds(connectionCaption,26+art,66,ipX-art-31,42);
   Bounds(connectionAction,18,108,116,32);
   Bounds(ipCard,ipX,14,ipWidth,140);LayoutExitCard(ipCard,ipWidth);
   Bounds(network,14,optionsY,English?55:31,28);
   int nx=English?68:44;
   Bounds(system,nx,optionsY,English?94:68,28);
   Bounds(tun,nx+(English?98:72),optionsY,72,28);
   int rx=nx+(English?177:154);
   Bounds(routing,rx,optionsY,English?53:31,28);
   int mx=rx+(English?56:30);
   for(int i=0;i<3;i++)Bounds(modes[i],mx+i*(English?51:45),optionsY,English?48:42,28);
   int pathY=234, cardY=wide?52:64,nodeHeight=wide?104:76;
   int edge=wide?73:0,available=w-28-2*edge;
   int nodeWidth=wide&&chainMode?(available-42)/2:available;
   int x=14+edge, footY;
   Bounds(manage,w-110,5,96,26);
   route.Visible=!wide;Bounds(route,14,36,w-28,24);
   device.Visible=target.Visible=wide;
   Bounds(device,12,cardY+36,edge,26);
   Bounds(target,w-edge-12,cardY+36,edge,26);
   LayoutNode(front,0,x,cardY,nodeWidth,nodeHeight,wide);
   if(chainMode){
    transferArrow.Down=!wide;
    Bounds(transferArrow,wide?x+nodeWidth+3:(w-32)/2,wide?cardY+38:cardY+nodeHeight+2,wide?36:32,wide?28:32);
    transferArrow.Invalidate();
    LayoutNode(back,1,wide?x+nodeWidth+42:x,wide?cardY:cardY+nodeHeight+36,nodeWidth,nodeHeight,wide);
   }
   footY=cardY+nodeHeight+10+(!wide&&chainMode?nodeHeight+36:0);
   Bounds(pathHint,14,footY,English?116:94,30);
   Bounds(pathDelay,English?132:108,footY,120,30);
   Bounds(pathCheck,w-146,footY,132,30);
   Bounds(path,margin,pathY,w,footY+42);
   int statsY=pathY+footY+54, col=(w-28)/4;
   Bounds(statistics,margin,statsY,w,92);
   for(int i=0;i<4;i++){
    Bounds(metrics[i],14+i*col,41,col-5,24);
    Bounds(metricNames[i],14+i*col,65,col-5,19);
   }
   surface.Height=P(statsY+104);UpdateIp();
  };
  hero.ForeColorChanged+=(s,e)=>{network.ForeColor=hero.ForeColor;routing.ForeColor=hero.ForeColor;};
  UpdateConnectionGlass();
 }

 DuoCard NodeCard(Control parent,int side){
  var card=new DuoCard{Header=false,BackColor=side==0?Color.FromArgb(230,244,240):Color.FromArgb(240,235,247)};
  parent.Controls.Add(card);
  var title=TextAt(card,side==0?"加速节点":"落地节点",0,0,115,20,11,true);title.Tag="title";
  selectors[side]=new DuoNodeButton{Font=F(14,true),ForeColor=Ink,Scale=scale};
  card.Controls.Add(selectors[side]);selectors[side].Click+=(s,e)=>OpenSelector(side);
  nodeInfo[side]=TextAt(card,"",0,0,160,20,11);nodeInfo[side].ForeColor=Secondary;UiText.Preserve(nodeInfo[side]);
  if(Chain){
   delays[side]=TextAt(card,"尚未检测",0,0,100,21,11);delays[side].Click+=(s,e)=>ShowDelayDetails(delays[side]);
   var check=ButtonAt(card,"检测",0,0,52,24,()=>Check(side==0?"front":"back",delays[side]));check.Tag="check";
   RestoreDelay(side==0?"front":"back",delays[side]);
  }
  return card;
 }
 void LayoutNode(DuoCard card,int side,int x,int y,int width,int height,bool wide){
  Bounds(card,x,y,width,height);
  Bounds(selectors[side],9,27,width-18,31);
  int latencyWidth=Chain?54:0;
  Bounds(nodeInfo[side],10,59,width-20-latencyWidth,16);
  if(delays[side]!=null)Bounds(delays[side],10,wide?78:6,width-76,19);
  if(delays[side]!=null&&!wide){
   delays[side].TextAlign=ContentAlignment.MiddleRight;
   Bounds(delays[side],116,6,width-178,19);
  }
  foreach(Control child in card.Controls){
   if(Convert.ToString(child.Tag)=="title")Bounds(child,10,5,116,20);
   if(Convert.ToString(child.Tag)=="check")Bounds(child,width-60,wide?76:4,50,22);
  }
 }

 void UpdateConnectionGlass(){
  if(connectionHero==null||connectionHero.IsDisposed)return;
  bool connected=B(state,"connected"),tun=S(Get(state,"preferences"),"network")=="tun";
  connectionHero.SetConnection(connected);
  Color ink=connected?Color.FromArgb(246,255,252):Ink;
  connectionHero.ForeColor=status.ForeColor=connectionCaption.ForeColor=ink;
  string condition=connectionPending?"连接中":connected?"已连接":connectionFailed?"连接失败":"未连接";
  SetText(status,T(condition));
  string mode=S(state,"mode");
  SetText(connectionCaption,T(tun?"虚拟网卡（TUN）":"系统代理")+" · "+T(connected?(mode=="global"?"全局路由":mode=="direct"?"直连路由":"规则路由"):"待连接"));
  SetText(connectionAction,T(connected?"断开连接":"连接"));connectionAction.Enabled=!busy;
  string badge=connectionFailed?"error":connectionPending?"connecting":connected?"connected":"disconnected";
  var body=Asset(Chain?"route-chain-body":"route-normal-body");
  var icon=Asset("badge-"+badge);
  connectionArt.AccessibleName=(tun?"TUN · ":"")+T(condition);
  if(connectionArt.Body!=body||connectionArt.Badge!=icon){
   connectionArt.Body=body;connectionArt.Badge=icon;connectionArt.Invalidate();
  }
 }
}
