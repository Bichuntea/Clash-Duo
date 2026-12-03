using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// Paint the footer in the window's own resize cycle, independent of Chromium frames.
internal sealed class DesignStatusBar:Control {
 readonly DuoWindow owner;
 readonly Font labelFont,boldFont;
 readonly Func<double,int> px;
 readonly Button release;
 string status="",traffic="",up="",down="";
 bool connected,dimmed;
 public DesignStatusBar(DuoWindow owner,float scale,Action openUpdates){
  this.owner=owner;
  px=value=>(int)Math.Round(value*scale);
  labelFont=new Font("Microsoft YaHei UI",8.25F);
  boldFont=new Font(labelFont,FontStyle.Bold);
  DoubleBuffered=true;ResizeRedraw=true;TabStop=false;
  BackColor=Color.FromArgb(243,249,251);
  AccessibleRole=AccessibleRole.StatusBar;
  release=new Button{Font=labelFont,Text="Clash Duo "+ProductWindow.Version,FlatStyle=FlatStyle.Flat,
   TextAlign=ContentAlignment.MiddleCenter,BackColor=BackColor,ForeColor=Color.FromArgb(64,88,101),
   AutoEllipsis=true,UseVisualStyleBackColor=false,AccessibleName="客户端更新"};
  release.FlatAppearance.BorderSize=0;
  release.FlatAppearance.MouseOverBackColor=Color.FromArgb(229,240,243);
  release.Click+=(s,e)=>openUpdates();
  Controls.Add(release);LayoutRelease();
 }
 void LayoutRelease(){
  if(release==null)return;
  int width=TextRenderer.MeasureText(release.Text,labelFont).Width+px(12);
  release.SetBounds(Width-width-px(9),px(3),width,Math.Max(1,Height-px(9)));
 }
 protected override void OnResize(EventArgs e){base.OnResize(e);LayoutRelease();}
 protected override void OnMouseMove(MouseEventArgs e){
  Cursor=owner.ResizeCursor(owner.ResizeHit(PointToScreen(e.Location)));
  base.OnMouseMove(e);
 }
 protected override void OnMouseDown(MouseEventArgs e){
  if(e.Button==MouseButtons.Left){
   Point point=PointToScreen(e.Location);
   owner.BeginGripResize(owner.ResizeHit(point),point);
  }
  base.OnMouseDown(e);
 }
 public void Update(string status,string traffic,string up,string down,bool connected,bool dimmed,string releaseText,string releaseLabel,bool updateAvailable){
  this.status=status;this.traffic=traffic;this.up=up;this.down=down;
  this.connected=connected;this.dimmed=dimmed;
  AccessibleName=status;AccessibleDescription=traffic+" "+up+" "+down;
  release.Text=releaseText;
  release.AccessibleName=releaseLabel;
  release.ForeColor=updateAvailable?Color.FromArgb(23,95,80):Color.FromArgb(64,88,101);
  release.Visible=!dimmed;
  LayoutRelease();
  Invalidate();
 }
 protected override void OnPaint(PaintEventArgs e){
  var g=e.Graphics;
  using(var border=new Pen(Color.White))g.DrawLine(border,0,0,Width,0);
  bool wide=Width>=px(798);
  var ink=Color.FromArgb(64,88,101);
  var stateColor=connected?Color.FromArgb(23,95,80):ink;
  const TextFormatFlags flags=TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPadding|TextFormatFlags.EndEllipsis;
  int inset=px(13);
  int statusWidth=TextRenderer.MeasureText(g,status,labelFont,new Size(Width,Height),flags).Width;
  int stateLeft=wide?inset:Math.Max(inset,release.Left-statusWidth-px(18));
  int diameter=px(6);
  var smoothing=g.SmoothingMode;
  g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
  using(var dot=new SolidBrush(connected?Color.FromArgb(88,148,122):Color.FromArgb(129,144,135)))
   g.FillEllipse(dot,stateLeft,(Height-diameter)/2f,diameter,diameter);
  g.SmoothingMode=smoothing;
  TextRenderer.DrawText(g,status,labelFont,new Rectangle(stateLeft+px(12),0,Math.Max(0,release.Left-stateLeft-px(15)),Height),stateColor,flags);
  if(!wide){
   int x=inset;
   foreach(var part in new[]{traffic,up,down}){
    var font=x==inset?boldFont:labelFont;
    int available=stateLeft-x-px(7);
    if(available<=0)break;
    TextRenderer.DrawText(g,part,font,new Rectangle(x,0,available,Height),ink,flags);
    x+=TextRenderer.MeasureText(g,part,font,new Size(Width,Height),flags).Width+px(9);
   }
  }
  if(dimmed){
   TextRenderer.DrawText(g,release.Text,labelFont,release.Bounds,ink,flags|TextFormatFlags.HorizontalCenter);
   using(var shade=new SolidBrush(Color.FromArgb(51,31,54,67)))g.FillRectangle(shade,ClientRectangle);
  }
 }
 protected override void Dispose(bool disposing){if(disposing){labelFont.Dispose();boldFont.Dispose();}base.Dispose(disposing);}
}

internal sealed partial class ProductWindow {
 const string DesignOrigin="https://clashduo.invalid";
 WebView2 designView;
 DesignStatusBar designStatus;
 FileStream yamlUpload;
 FormWindowState? designWindowState;
 bool designWindowSyncQueued;
 Panel compatibilityPanel;
 bool designStarting,designReady,designCommand,designStartup,designTunKnown,pendingDesignNoticeError;
 string designPage="home",delayHistoryPath;
 DateTime nextAutoDelay=DateTime.UtcNow.AddMinutes(5);
 object designTelemetry=new Dictionary<string,object>();
 Dictionary<string,object> designTunStatus;
 readonly Dictionary<string,object> designDelays=new Dictionary<string,object>();
 readonly HashSet<string> designMeasurementKeys=new HashSet<string>();
 Dictionary<string,object> delayHistory=new Dictionary<string,object>();
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int w,int h,uint flags);

 async Task StartDesign(){
  WatchDesignStartup();
  try{
   string folder=Path.Combine(root,"ui");
   if(!File.Exists(Path.Combine(folder,"index.html")))throw new IOException("The packaged UI assets are missing.");
   string data=Environment.GetEnvironmentVariable("LIAN_DATA_DIR");
   if(String.IsNullOrEmpty(data))data=Path.Combine(root,"data");
   LoadDelayHistory(data);
   var browser=new WebView2{DefaultBackgroundColor=Color.FromArgb(237,244,249)};
   designView=browser;Controls.Add(browser);LayoutDesignWindow();browser.BringToFront();
   var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"WebView2"));
   if(closing||browser.IsDisposed)return;
   await browser.EnsureCoreWebView2Async(environment);
   if(closing||browser.IsDisposed)return;
   designStatus=new DesignStatusBar(this,scale,()=>PostDesign(new{type="open-updates",kind="software"}));
   Controls.Add(designStatus);LayoutDesignWindow();browser.BringToFront();
   var web=browser.CoreWebView2;
   web.Settings.AreHostObjectsAllowed=false;
   web.Settings.AreDevToolsEnabled=false;
   web.Settings.AreDefaultContextMenusEnabled=false;
   web.Settings.AreBrowserAcceleratorKeysEnabled=false;
   web.Settings.IsZoomControlEnabled=false;
   web.SetVirtualHostNameToFolderMapping("clashduo.invalid",folder,CoreWebView2HostResourceAccessKind.Deny);
   web.NavigationStarting+=(s,e)=>{if(!String.Equals(e.Uri,DesignOrigin+"/index.html",StringComparison.Ordinal))e.Cancel=true;};
   web.NewWindowRequested+=(s,e)=>e.Handled=true;
   web.WebMessageReceived+=OnDesignMessage;
   web.ProcessFailed+=(s,e)=>{if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited&&!closing)
    BeginInvoke((Action)(()=>FailDesign("界面运行时已退出。")));};
   web.NavigationCompleted+=(s,e)=>{if(!e.IsSuccess&&!closing)FailDesign("无法加载便携包中的界面文件。");};
   ReadDesignStartup();
   web.Navigate(DesignOrigin+"/index.html");
  }catch(Exception error){
   if(designStarting&&!closing&&!IsDisposed)FailDesign("无法启动 WebView2 界面。"+error.GetBaseException().Message);
  }
 }

 protected override void OnLayout(LayoutEventArgs e){
  base.OnLayout(e);
  LayoutDesignWindow();
 }
 void LayoutDesignWindow(){
  if(designView==null||WindowState==FormWindowState.Minimized)return;
  var client=ClientSize;
  int footerHeight=designStatus==null?0:Math.Min(P(30),client.Height);
  // Anchor both hosts to the client origin even when the outer window moves on maximize.
  var viewBounds=new Rectangle(0,0,client.Width,client.Height-footerHeight);
  if(designView.Bounds!=viewBounds)designView.Bounds=viewBounds;
  var footerBounds=new Rectangle(0,viewBounds.Bottom,client.Width,footerHeight);
  if(designStatus!=null&&designStatus.Bounds!=footerBounds)designStatus.Bounds=footerBounds;
 }

 async void WatchDesignStartup(){
  await Task.Delay(15000);
  if(designStarting&&!closing&&!IsDisposed)FailDesign("WebView2 界面加载超时。");
 }
 async Task ShowFirstDesignFrame(){
  var browser=designView;
  try{
   // The renderer has applied the first snapshot. Wait until Chromium can capture it.
   using(var frame=new MemoryStream()){
    await browser.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,frame);
    if(frame.Length==0)throw new IOException("WebView2 did not render the first frame.");
   }
   if(!designStarting||closing||browser!=designView)return;
   designStarting=false;
   Opacity=1;
   if(lastNotice!=""&&lastNotice!=dismissedNotice)
    PostDesign(new{type="notice",message=T(lastNotice),error=pendingDesignNoticeError});
  }catch(Exception error){
   if(designStarting&&!closing&&browser==designView)FailDesign("无法显示 WebView2 界面。"+error.GetBaseException().Message);
  }
 }

 void FailDesign(string message){
  if(designView==null&&!designStarting)return;
  designStarting=false;
  designReady=false;
  DiscardYamlUpload();
  if(designStatus!=null){designStatus.Dispose();designStatus=null;}
  if(designView!=null){designView.Dispose();designView=null;}
  ClientResizeFrame=false;SetWindowPos(Handle,IntPtr.Zero,0,0,0,0,0x37);
  compatibilityPanel.Visible=true;
  Render();
  Notify(message,true);
  Opacity=1;
 }
 void ReadDesignStartup(){
  using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")){
   designStartup=key!=null&&Convert.ToString(key.GetValue("Clash Duo",""))=="\""+Application.ExecutablePath+"\"";
  }
 }
 void WriteDesignStartup(bool enabled){
  using(var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")){
   if(enabled)key.SetValue("Clash Duo","\""+Application.ExecutablePath+"\"");
   else if(Convert.ToString(key.GetValue("Clash Duo",""))=="\""+Application.ExecutablePath+"\"")key.DeleteValue("Clash Duo",false);
  }
  ReadDesignStartup();
 }
 void PostDesign(object payload){
  if(designReady&&designView!=null&&!designView.IsDisposed&&!closing)designView.CoreWebView2.PostWebMessageAsJson(json.Serialize(payload));
 }
 void PushDesign(string navigate=null){
  if(!designReady||closing||(InSizeMove&&navigate==null))return;
  PostDesign(new{type="snapshot",page=navigate,model=new{
   state,clientVersion=Version,rules=designPage=="rules"?ruleRows:null,ruleEditor=designPage=="rules"?designRuleEditor:null,
   logs=designPage=="rules"?logHistory:null,logStream,telemetry=designTelemetry,ip=ip??retainedIp,ipBusy,ipBusyFamily,ipError,
   serviceReady=port>0&&token!=null,
   ipRefreshAt=nextIp==DateTime.MinValue?(long?)null:new DateTimeOffset(nextIp).ToUnixTimeMilliseconds(),
   connectionPending,connectionFailed,delays=DelaySnapshot(),tunStatus=designTunStatus,
   startup=designStartup,measurementKeys=designMeasurementKeys.ToArray(),
   translations=English?UiText.Dictionary():null
  }});
 }
 void UpdateDesignWindowState(){
  if(!designReady||designWindowState==WindowState)return;
  designWindowState=WindowState;
  if(designWindowSyncQueued)return;
  designWindowSyncQueued=true;
  BeginInvoke((Action)(()=>{
   designWindowSyncQueued=false;
   if(!designReady||closing)return;
   // Windows moves child HWNDs during the maximize/restore transaction, after
   // the form's first Layout event. Reapply the client bounds once it settles.
   LayoutDesignWindow();
   PostDesign(new{type="window-state",canResize=WindowState==FormWindowState.Normal});
  }));
 }
 protected override void OnResizeTrackingStarted(){PostDesign(new{type="resize-tracking",active=true});}
 protected override void OnResizeTrackingFinished(){PostDesign(new{type="resize-tracking",active=false});PushDesign();}

 void DiscardYamlUpload(){
  if(yamlUpload==null)return;
  yamlUpload.Dispose();
  yamlUpload=null;
 }

 async void OnDesignMessage(object sender,CoreWebView2WebMessageReceivedEventArgs args){
  if(closing||args.Source!=DesignOrigin+"/index.html")return;
  Dictionary<string,object> message;
  try{message=M(json.DeserializeObject(args.WebMessageAsJson));}catch(ArgumentException){return;}
  if(message==null)return;
  string op=S(message,"op");
  if(op=="ready"){if(!designReady){designReady=true;UpdateDesignWindowState();PushDesign();}return;}
  if(!designReady)return;
  if(op=="first-frame"){if(designStarting)await ShowFirstDesignFrame();return;}
  if(op=="status-bar"){
   designStatus.Update(S(message,"status"),S(message,"traffic"),S(message,"up"),S(message,"down"),
    B(message,"online"),B(message,"dimmed"),S(message,"release"),S(message,"releaseLabel"),B(message,"releaseAvailable"));
   return;
  }
  if(op=="minimize"){WindowState=FormWindowState.Minimized;return;}
  if(op=="maximize"){WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized;return;}
  if(op=="close"){Close();return;}
  if(op=="drag"){DragWindow();return;}
  if(op=="resize"){
   int hit;
   if(Int32.TryParse(S(message,"hit"),out hit)&&hit>=10&&hit<=14){
    Point point=MousePosition;
    BeginInvoke((Action)(()=>{if(!closing)BeginGripResize(hit,point);}));
   }
   return;
  }
  object id=Get(message,"id");
  if(id==null)return;
  object value=null;string error=null;
  bool measures=op=="probe"||op=="probe-auto"||op=="test";
  bool ownsCommand=op!="page"&&op!="cancel"&&!measures;
  if(ownsCommand&&(designCommand||busy)){PostDesign(new{type="reply",id,error=T("正在执行其他操作，请稍候。")});return;}
  if(ownsCommand)designCommand=true;
  try{value=await ExecuteDesign(op,message);}
  catch(Exception failure){error=DesignError(failure.GetBaseException().Message);}
  finally{
   if(ownsCommand)designCommand=false;
   if(op!="yaml-begin"&&op!="yaml-chunk"&&op!="yaml-abort")PushDesign();
   PostDesign(new{type="reply",id,value,error});
  }
 }

 string DesignError(string message){
  if(!English){
   if(message=="TUN installation cancelled; connection and settings were not changed.")return "已取消 TUN 安装。接管方式保持不变。";
   if(message=="TUN installation failed; connection and settings were not changed.")return "TUN 组件安装失败。可以重试，当前接管方式保持不变。";
   if(message=="TUN installer found a different Mihomo beside it.")return "安装目录已有不同版本的 Mihomo，请使用新解压的便携目录安装 TUN。";
   if(message=="The bundled Mihomo for TUN is missing or invalid.")return "TUN 所需的随包内核缺失或校验失败，请重新解压便携包。";
   if(message=="TUN installer could not prepare its bundled Mihomo.")return "无法准备 TUN 内核，请确认便携目录可写后重试。";
   if(message=="TUN service did not become available.")return "TUN 组件安装后未就绪，请刷新状态。";
   if(message=="TUN service is not installed or unavailable. Click Install TUN first."||
      message=="TUN service cannot be started. It must be explicitly installed first."||
      message=="TUN service connection closed."||message=="TUN service request timed out.")return "虚拟网卡暂时无法启动，请重试。";
  }
  return T(message);
 }

 async Task<object> ExecuteDesign(string op,Dictionary<string,object> message){
  string value=S(message,"value"), itemId=S(message,"item"), role=S(message,"role");
  if(op=="page"){
   string next=S(message,"page");
   if(!new[]{"home","subs","rules","settings"}.Contains(next))return null;
   designPage=next;
   if(port<=0)return null;
   if(next=="rules"){if(rulesIdentity!=CurrentRulesIdentity())await RefreshRules();if(!polling)await PollLogs();}
   if(next=="settings"){ReadDesignStartup();await ReadDesignTun();}
   return null;
  }
  if(op=="startup"){WriteDesignStartup(B(message,"value"));return null;}

  if(op=="probe-auto"){
   if(!B(Get(state,"preferences"),"autoRefreshNodeDelay")||!Visible||WindowState==FormWindowState.Minimized||InSizeMove)return false;
   await MeasureDesign("probe",message,true);
   return true;
  }
  if(op=="test"||op=="probe"){await MeasureDesign(op,message);return null;}
  switch(op){
   case "connect": await ToggleConnection();return null;
   case "ip":
    string family=S(message,"family");
    if(family!=""&&family!="ipv4"&&family!="ipv6")throw new ArgumentException("地址类型无效。");
    await RefreshIpFamily(family);return null;
   case "rules": await RefreshRules();return null;
   case "rule-add":
    await Api("/rules/add",new{revision=S(message,"revision"),type=S(message,"ruleType"),match=S(message,"match"),target=S(message,"target")});
    await RefreshRules();return null;
   case "rule-remove":
    await Api("/rules/remove",new{revision=S(message,"revision"),ruleId=S(message,"ruleId")});
    await RefreshRules();return null;
   case "clear-logs": await ClearLogs();return null;
   case "route":
    if(!new[]{"rule","global","direct"}.Contains(value))throw new ArgumentException("路由模式无效。");
    await Api("/mode",new{mode=value});break;
   case "network":
    if(value!="system"&&value!="tun")throw new ArgumentException("接管方式无效。");
    if(value=="tun"){
     await ReadDesignTun();
     if(!tunComponentInstalled)return new{requiresInstall=true};
    }
    await SavePreferences(new{network=value});return null;
   case "tun-status":
    await ReadDesignTun();return null;
   case "tun":
    var installed=await Api("/tun/install",new{});
    SetDesignTun(installed);
    if(B(message,"selectNetwork")&&tunComponentInstalled)await SavePreferences(new{network="tun"});
    return null;
   case "tun-uninstall":
    var removed=await Api("/tun/uninstall",new{});
    SetDesignTun(removed);
    await Refresh();
    if(B(removed,"filesRemaining"))Notify("TUN 服务已卸载，部分组件文件未能清理。",true);
    return null;
   case "proxy":
    await Api("/proxy",new{enabled=B(message,"value"),overrideProxy=true});break;
   case "update":
    string kind=S(message,"kind");
    if(kind!="core"&&kind!="software")throw new ArgumentException("更新类型无效。");
    var checkedVersion=await Api("/updates/check",new{kind});
    await Refresh();return checkedVersion;
   case "update-core":
    var installedCore=await Api("/updates/install-core",new{version=S(message,"version")});
    await Refresh();return installedCore;
   case "update-client":
    var downloaded=await Api("/updates/download-client",new{version=S(message,"version")});
    await Refresh();return downloaded;
   case "show-update-file":
    string file=S(message,"file");
    if(!System.Text.RegularExpressions.Regex.IsMatch(file,@"\AClashDuo-\d+\.\d+\.\d+-win-x64\.zip\z"))
     throw new InvalidOperationException("客户端更新文件无效。");
    string updates=Environment.GetEnvironmentVariable("LIAN_DATA_DIR");
    if(String.IsNullOrEmpty(updates))updates=Path.Combine(root,"data");
    string package=Path.Combine(updates,"client-updates",file);
    if(!File.Exists(package))throw new IOException("找不到已下载的更新包。");
    System.Diagnostics.Process.Start("explorer.exe","/select,\""+package+"\"");
    return null;
   case "dns":
    await SavePreferences(new{dnsYaml=S(message,"text"),dnsOverride=B(message,"enabled")});return null;
   case "preference":
    string name=S(message,"name");
    if(!new[]{"routeType","dnsOverride","ipv6","autoRefreshIp","autoRefreshDelay","autoRefreshNodeDelay","saveDelayResults","delayRounds","language","updateManifestUrl"}.Contains(name))
     throw new ArgumentException("偏好设置无效。");
    if(name=="routeType")connectionFailed=false;
    await SavePreferences(new Dictionary<string,object>{{name,Get(message,"value")}});
    if(name=="saveDelayResults")SaveDelayHistory();
    return null;
   case "add":
    await Api("/item/add",new{role,label=S(message,"label"),input=S(message,"input"),subscriptionLink=B(message,"subscriptionLink"),
      downloadOptions=Get(message,"downloadOptions")??new object()});break;
   case "yaml-begin":
    DiscardYamlUpload();
    var temp=Path.Combine(Path.GetTempPath(),"ClashDuo-yaml-"+Guid.NewGuid().ToString("N"));
    yamlUpload=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None,65536,
      FileOptions.Asynchronous|FileOptions.DeleteOnClose);
    return null;
   case "yaml-chunk":
    string chunk=S(message,"chunk");
    if(yamlUpload==null||chunk.Length>350000)throw new InvalidOperationException("无法读取 YAML 文件分段。");
    var bytes=Convert.FromBase64String(chunk);
    await yamlUpload.WriteAsync(bytes,0,bytes.Length);
    return null;
   case "yaml-abort":
    DiscardYamlUpload();return null;
   case "yaml-finish":
    if(yamlUpload==null)throw new InvalidOperationException("请先选择 YAML 文件。");
    using(var upload=yamlUpload){
     yamlUpload=null;
     upload.Position=0;
     await ImportYamlStream(upload,role,S(message,"label"));
    }
    break;
   case "manual":
    await Api("/item/manual",new{role,name=S(message,"name"),protocol=S(message,"protocol").ToLowerInvariant(),
      host=S(message,"host"),port=Get(message,"port"),username=S(message,"username"),password=S(message,"password")});break;
   case "select":
    await Api("/item/select",new{id=itemId,name=S(message,"name"),group=S(message,"group")});break;
   case "use":
    var selected=List(Get(state,"items")).Select(M).FirstOrDefault(entry=>S(entry,"id")==itemId);
    string node=S(selected,"selectedName");
    var available=List(Get(selected,"nodes")).Concat(List(Get(selected,"groups")));
    if(!available.Any(entry=>S(entry,"name")==node))node=S(available.FirstOrDefault(),"name");
    if(node=="")throw new InvalidOperationException("此订阅没有可选节点，请先刷新。");
    await Api("/item/select",new{id=itemId,name=node});break;
   case "refresh-sub":
    await Api("/item/refresh",new{id=itemId});break;
   case "remove":
    await Api("/item/remove",new{id=itemId});break;
   default: throw new ArgumentException("界面操作无效。");
  }
  await Refresh();UpdateState();
  return null;
 }

 async Task ReadDesignTun(){
  try{SetDesignTun(await Api("/tun/status",new{}));}
  catch(Exception error){designTunStatus=new Dictionary<string,object>{{"error",T(error.GetBaseException().Message)}};throw;}
 }
 void SetDesignTun(Dictionary<string,object> result){
  designTunStatus=result;tunComponentInstalled=B(result,"installed");designTunKnown=true;
 }

 void LoadDelayHistory(string data){
  delayHistoryPath=Path.Combine(data,"latency-history.json");
  try{
   var file=new FileInfo(delayHistoryPath);
   if(file.Exists&&file.Length<=4*1024*1024)
    delayHistory=M(json.DeserializeObject(File.ReadAllText(delayHistoryPath,Encoding.UTF8)))??new Dictionary<string,object>();
  }catch(IOException){}
  catch(UnauthorizedAccessException){}
  catch(ArgumentException){}
  catch(InvalidOperationException){}
 }
 long DelayHistoryTime(object entry){
  long milliseconds;return long.TryParse(S(entry,"measuredAt"),out milliseconds)?milliseconds:0;
 }
 void SaveDelayHistory(){
  if(String.IsNullOrEmpty(delayHistoryPath))return;
  string temporary=delayHistoryPath+".tmp";
  try{
   if(!B(Get(state,"preferences"),"saveDelayResults")){
    if(File.Exists(delayHistoryPath))File.Delete(delayHistoryPath);
    return;
   }
   long cutoff=DateTimeOffset.UtcNow.AddHours(-24).ToUnixTimeMilliseconds();
   delayHistory=delayHistory.Where(entry=>DelayHistoryTime(entry.Value)>=cutoff)
    .OrderByDescending(entry=>DelayHistoryTime(entry.Value)).Take(2000)
    .ToDictionary(entry=>entry.Key,entry=>entry.Value);
   Directory.CreateDirectory(Path.GetDirectoryName(delayHistoryPath));
   File.WriteAllText(temporary,json.Serialize(delayHistory),new UTF8Encoding(false));
   if(File.Exists(delayHistoryPath))File.Replace(temporary,delayHistoryPath,null);
   else File.Move(temporary,delayHistoryPath);
  }catch(IOException){}
  catch(UnauthorizedAccessException){}
  finally{try{if(File.Exists(temporary))File.Delete(temporary);}catch(IOException){}catch(UnauthorizedAccessException){}}
 }
 string HomeDelayKey(string kind){
  var prefs=Get(state,"preferences");
  var front=Selected("front");var back=Chain?Selected("back"):null;
  var key=json.Serialize(new[]{kind,S(prefs,"routeType"),S(prefs,"network"),S(state,"mode"),
   S(front,"id"),S(front,"selectedName"),S(front,"selectedMember"),S(front,"updatedAt"),
   S(back,"id"),S(back,"selectedName"),S(back,"selectedMember"),S(back,"updatedAt")});
  if(kind=="chain")key+=":direct-probe-v2";
  using(var sha=SHA256.Create())return "home:"+Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(key)));
 }
 Dictionary<string,object> DelaySnapshot(){
  long cutoff=DateTimeOffset.UtcNow.AddHours(-24).ToUnixTimeMilliseconds();
  var items=new HashSet<string>(List(Get(state,"items")).Select(item=>S(item,"id")));
  var result=new Dictionary<string,object>();
  foreach(var entry in delayHistory){
   int split=entry.Key.IndexOf('|');
   if(split>0&&items.Contains(entry.Key.Substring(0,split))&&DelayHistoryTime(entry.Value)>=cutoff)result[entry.Key]=entry.Value;
  }
  foreach(string kind in new[]{"front","back","chain"}){
   object value;
   if(delayHistory.TryGetValue(HomeDelayKey(kind),out value)&&DelayHistoryTime(value)>=cutoff)result[kind]=value;
  }
  foreach(var entry in designDelays)result[entry.Key]=entry.Value;
  return result;
 }
 async void RefreshActiveDelayIfDue(){
  if(!designReady||closing||busy||designCommand||designMeasurementKeys.Contains("chain")||!B(state,"connected")||
   !B(Get(state,"preferences"),"autoRefreshDelay")||S(state,"mode")=="direct"||!CanConnect()||DateTime.UtcNow<nextAutoDelay)return;
  nextAutoDelay=DateTime.UtcNow.AddMinutes(5);
  try{await MeasureDesign("test",new Dictionary<string,object>{{"kind","chain"}},true);}
  catch(Exception){/* Leave the previous result visible when a scheduled probe fails. */}
 }
 string ProbeItemIdentity(string id){
  var item=List(Get(state,"items")).FirstOrDefault(value=>S(value,"id")==id);
  return json.Serialize(new[]{S(item,"id"),S(item,"updatedAt"),S(item,"error")});
 }
 async Task MeasureDesign(string op,Dictionary<string,object> message,bool automatic=false){
  bool independent=op=="probe";
  string kind=independent?S(message,"role"):S(message,"kind");
  if(!new[]{"front","back","chain"}.Contains(kind))throw new ArgumentException("检测类型无效。");
  string item=S(message,"item");
  Func<string,string> keyFor=name=>independent?item+"|"+name:kind;
  string[] names=(independent?List(Get(message,"names")).Select(Convert.ToString).Where(n=>n!="").Distinct():new[]{""})
   .Where(name=>!designMeasurementKeys.Contains(keyFor(name))).ToArray();
  if(names.Length==0)return;
  Func<string> currentIdentity=()=>independent?ProbeItemIdentity(item):
   (kind=="chain"&&!Chain?HomeDelayKey(kind):DelayIdentity(kind));
  string identity=currentIdentity();
  string homeKey=independent?null:HomeDelayKey(kind);
  string jobId=Guid.NewGuid().ToString("N");
  string[] running=names.Select(keyFor).ToArray();
  foreach(string key in running){
   designMeasurementKeys.Add(key);
   if(!automatic)designDelays[key]=new{label="检测中…",report=""};
  }
  PushDesign();
  try{
   var replies=independent?await MeasureNodes(kind,item,jobId,names,S(message,"group")):
    new[]{await Measure(new{kind,operationId=jobId})};
   if(identity!=currentIdentity())return;
   bool hasResults=false;
   for(int i=0;i<running.Length&&i<replies.Length;i++){
    var response=replies[i];
    if(response==null||B(response,"cancelled"))continue;
    string historyKey=homeKey??running[i];
    object previous;
    if(automatic&&!B(response,"available")&&delayHistory.TryGetValue(historyKey,out previous)&&
      S(previous,"label").EndsWith(" ms",StringComparison.Ordinal))continue;
    var rounds=List(Get(response,"rounds")).ToArray();
    bool timedOut=rounds.Length>0&&rounds.All(round=>S(round,"message")=="测速请求超时。");
    delayHistory[historyKey]=new Dictionary<string,object>{
     {"label",B(response,"available")?S(response,"delay")+" ms":timedOut?"超时":"失败"},
     {"report",DelayReport(response)},{"measuredAt",DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()},{"group",S(message,"group")},
    };
    hasResults=true;
   }
   if(hasResults)SaveDelayHistory();
  }finally{
   foreach(string key in running){designMeasurementKeys.Remove(key);designDelays.Remove(key);}
   FinishProbe(jobId);
   PushDesign();
  }
 }
}
