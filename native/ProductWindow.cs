using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
[assembly:System.Reflection.AssemblyTitle("Clash Duo")]
[assembly:System.Reflection.AssemblyProduct("Clash Duo")]
[assembly:System.Reflection.AssemblyVersion(ProductWindow.Version+".0")]
[assembly:System.Reflection.AssemblyFileVersion(ProductWindow.Version+".0")]
[assembly:System.Reflection.AssemblyInformationalVersion(ProductWindow.Version)]
internal sealed partial class ProductWindow:DuoWindow,IMessageFilter {
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,int message,IntPtr value,string text);
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job,int type,IntPtr info,uint size);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [StructLayout(LayoutKind.Sequential)] struct JobBasic {public long ProcessTime,JobTime;public uint Flags;public UIntPtr Min,Max;public uint Count;public UIntPtr Affinity;public uint Priority,Schedule;}
  [StructLayout(LayoutKind.Sequential)] struct JobIo {public ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes;}
  [StructLayout(LayoutKind.Sequential)] struct JobLimits {public JobBasic Basic;public JobIo Io;public UIntPtr ProcessMemory,JobMemory,PeakProcessMemory,PeakJobMemory;}
  IntPtr job;
#if PACKED_RUNTIME
  internal const string Version=BundledRuntime.Version;
#else
  internal const string Version="1.0.0";
#endif
  static readonly Color Canvas=Color.FromArgb(237,242,244),Ink=DuoPalette.Ink,Secondary=DuoPalette.Muted,Accent=Color.FromArgb(54,86,116);
  readonly string root=AppDomain.CurrentDomain.BaseDirectory;
  readonly Panel titlebar=new Panel(),footer=new Panel(),sidebar=new Panel(),viewport=new Panel{AutoScroll=true},surface=new DuoSurface();
  readonly Label notice=new Label();readonly Timer timer=new Timer{Interval=1800};readonly ToolTip tips=new ToolTip();
  readonly List<DuoButton> nav=new List<DuoButton>();
  readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=16*1024*1024};
  Dictionary<string,object> state=new Dictionary<string,object>(),ip;
  Label live,status,route,heading,brandText,appVersion,coreVersion,footerStatus;
  Label[] metrics=new Label[4],metricNames=new Label[4];
  Control ipEye;DuoSwitch proxy;PictureBox brand;
  DuoButton normal,chain,minimize,maximize,close;DuoNodeButton[] selectors=new DuoNodeButton[2];Label[] nodeInfo=new Label[2],delays=new Label[2];

  Process service;int port,page;string token,catalogSignature="",ipError="尚未检测",routeDelay="尚未检测";
  bool busy,polling,closing,ipBusy,showIp,connectionPending,connectionFailed;DateTime nextIp=DateTime.MinValue;
  float scale=1;Action layoutPage;Panel popup;int sidebarWidth=128;
  bool Chain{get{return S(Get(state,"preferences"),"routeType")!="normal";}}
  bool TwoColumns{get{return Width>=P(800);}}
  readonly List<Dictionary<string,object>> ruleRows=new List<Dictionary<string,object>>();
  readonly Dictionary<string,Image> images=new Dictionary<string,Image>();NotifyIcon tray;
  static Dictionary<string,object> M(object v){return v as Dictionary<string,object>;}
  static object Get(object v,string k){object o;var m=M(v);return m!=null&&m.TryGetValue(k,out o)?o:null;}
  static string S(object v,string k){return Convert.ToString(Get(v,k))??"";}
  static bool B(object v,string k){return Get(v,k) is bool&&(bool)Get(v,k);}
  static IEnumerable<object> List(object v){var a=v as IEnumerable;return a==null||v is string?new object[0]:a.Cast<object>();}
  int P(double v){return (int)Math.Round(v*scale);}
  static readonly string Typeface="Microsoft YaHei UI";
  Font F(float px,bool bold=false){return new Font(Typeface,px*.75F,bold?FontStyle.Bold:FontStyle.Regular);}
  new void Bounds(Control c,int x,int y,int w,int h){c.SetBounds(P(x),P(y),Math.Max(1,P(w)),Math.Max(1,P(h)));}
  Label TextAt(Control parent,string text,int x,int y,int w,int h,float size=12,bool bold=false){var l=new Label{Text=text,Font=F(size),ForeColor=Ink,BackColor=Color.Transparent,AutoEllipsis=true,UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft};parent.Controls.Add(l);Bounds(l,x,y,w,h);SetTip(l,text);return l;}
  DuoButton ButtonAt(Control parent,string text,int x,int y,int w,int h,Action action=null,bool primary=false){var b=new DuoButton{Text=text,Font=F(12),ForeColor=Ink,Primary=primary,AccessibleName=text};parent.Controls.Add(b);Bounds(b,x,y,w,h);if(action!=null)b.Click+=(s,e)=>action();return b;}
  DuoCard Card(string title){var c=new DuoCard{Title=title,Font=F(14)};surface.Controls.Add(c);return c;}
  Dictionary<string,object> Selected(string role){return List(Get(state,"items")).Select(M).FirstOrDefault(x=>S(x,"id")==S(state,role=="front"?"selectedFrontId":"selectedBackId"));}
  Image Asset(string name){if(!images.ContainsKey(name))images[name]=Image.FromFile(Path.Combine(root,"assets","logo",name+".png"));return images[name];}
  public ProductWindow():this(false){}
  public ProductWindow(bool useDesign){
    ClientResizeFrame=useDesign;
    designStarting=useDesign;
    if(useDesign)Opacity=0;
    try{string saved=Path.Combine(root,"data","preferences.json");if(File.Exists(saved))state["preferences"]=M(json.DeserializeObject(File.ReadAllText(saved,Encoding.UTF8)));}catch{}
    Application.AddMessageFilter(this);KeyPreview=true;KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape)ClosePopup();};
    using(var g=CreateGraphics())scale=g.DpiX/96F;
    Text="Clash Duo";Font=F(12);AutoScaleMode=AutoScaleMode.None;StartPosition=FormStartPosition.CenterScreen;
    int frame=useDesign?2*ResizeFrameInset:0;
    MinimumSize=new Size(P(533)+frame,P(440)+frame);
    Size=new Size(P(800)+frame,P(useDesign?707:719)+frame);
    string icon=Path.Combine(root,"source","native","ClashDuo.ico");if(File.Exists(icon))Icon=new Icon(icon);
    sidebar.BackColor=Color.FromArgb(234,243,249);viewport.BackColor=surface.BackColor=Canvas;
    titlebar.BackColor=Color.FromArgb(247,250,253);footer.BackColor=Color.FromArgb(242,249,250);
    notice.BackColor=Color.FromArgb(248,250,251);notice.ForeColor=Secondary;notice.Font=F(11);notice.TextAlign=ContentAlignment.MiddleLeft;notice.Visible=false;
    Controls.Add(viewport);Controls.Add(sidebar);Controls.Add(titlebar);Controls.Add(footer);Controls.Add(notice);viewport.Controls.Add(surface);
    brand=new PictureBox{Image=Asset("clash-duo-brand"),SizeMode=PictureBoxSizeMode.Zoom,AccessibleName="Clash Duo 正式猫形标志"};titlebar.Controls.Add(brand);
    brandText=TextAt(titlebar,"Clash Duo",48,0,160,40,15,true);
    string[] names={"首页","订阅","规则与日志","设置"};
    for(int i=0;i<4;i++){
      int n=i;
      var button=ButtonAt(sidebar,names[i],0,0,110,34,()=>Navigate(n));
      button.Font=F(13);button.Quiet=true;button.NavGlyph=i;
      nav.Add(button);
    }
    normal=ButtonAt(this,"普通模式",0,0,72,28,()=>ChangePreference("routeType","normal"));
    chain=ButtonAt(this,"链式模式",0,0,72,28,()=>ChangePreference("routeType","chain"));
    normal.Font=chain.Font=F(11);
    live=TextAt(sidebar,"实时流量",12,0,108,70,11);UiText.Preserve(live);
    appVersion=TextAt(footer,"Clash Duo "+Version,0,0,140,30,11);appVersion.TextAlign=ContentAlignment.MiddleRight;
    coreVersion=TextAt(sidebar,"● Mihomo\nv1.19.33",12,0,112,39,11);coreVersion.ForeColor=Secondary;
    footerStatus=TextAt(footer,"未连接",12,0,220,30,11);UiText.Preserve(footerStatus);
    heading=TextAt(this,"首页",140,42,300,42,26,true);
    minimize=ButtonAt(titlebar,"",0,0,34,40,()=>WindowState=FormWindowState.Minimized);minimize.WindowGlyph="min";minimize.AccessibleName="最小化";
    maximize=ButtonAt(titlebar,"",0,0,34,40,()=>WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized);maximize.WindowGlyph="max";maximize.AccessibleName="最大化或还原";
    close=ButtonAt(titlebar,"",0,0,34,40,()=>Close());close.WindowGlyph="close";close.AccessibleName="关闭";minimize.Quiet=maximize.Quiet=close.Quiet=true;
    foreach(Control drag in new Control[]{titlebar,brand,brandText}){
      drag.MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left)DragWindow();};
      drag.DoubleClick+=(s,e)=>maximize.PerformClick();
    }

    BuildTray();InitializeNotice();
    Resize+=(s,e)=>{
      if(designView==null){ClosePopup();LayoutWindow();}
      else{
        if(InSizeMove&&designStatus!=null)designStatus.Update();
        if(WindowState!=FormWindowState.Minimized)lastVisibleState=WindowState;
        UpdateDesignWindowState();
      }
    };
    viewport.Resize+=(s,e)=>LayoutCurrent();Shown+=async(s,e)=>{StartService();if(useDesign)await StartDesign();};FormClosing+=MainFormClosing;timer.Tick+=async(s,e)=>await Poll();

    if(useDesign){
      compatibilityPanel=new Panel{Dock=DockStyle.Fill,Visible=false};
      compatibilityPanel.Controls.AddRange(Controls.Cast<Control>().ToArray());
      Controls.Add(compatibilityPanel);
    }else Render();
  }
  bool layingOutPage;int requestedScrollOffset=-1;
  void LayoutWindow(){
    if(heading==null)return;
    requestedScrollOffset=Math.Max(0,-viewport.AutoScrollPosition.Y);
    int w=(int)Math.Round(ClientSize.Width/scale),h=(int)Math.Round(ClientSize.Height/scale);
    bool wide=TwoColumns;
    sidebarWidth=wide?(w>=1100?176:128):0;
    Bounds(titlebar,0,0,w,40);
    Bounds(brand,12,6,28,28);Bounds(brandText,48,0,160,40);
    Bounds(minimize,w-102,0,34,40);Bounds(maximize,w-68,0,34,40);Bounds(close,w-34,0,34,40);
    maximize.WindowGlyph=WindowState==FormWindowState.Maximized?"restore":"max";maximize.Invalidate();
    if(WindowState!=FormWindowState.Minimized)lastVisibleState=WindowState;
    Bounds(sidebar,0,40,wide?sidebarWidth:w,wide?h-70:42);
    for(int i=0;i<nav.Count;i++){
      int cell=(w-16)/4;
      Bounds(nav[i],wide?8:8+i*cell,wide?16+i*42:4,wide?sidebarWidth-16:cell-4,34);
    }
    int y=wide?54:94,margin=wide?20:14;
    Bounds(heading,sidebarWidth+margin,y,w-sidebarWidth-178,42);
    bool showModes=page<2&&!notice.Visible;
    normal.Visible=chain.Visible=showModes;
    Bounds(normal,w-margin-146,y+7,72,30);Bounds(chain,w-margin-72,y+7,72,30);
    Bounds(footer,0,h-30,w,30);
    Bounds(footerStatus,wide?12:w-139,0,wide?w-180:130,30);
    footerStatus.TextAlign=wide?ContentAlignment.MiddleLeft:ContentAlignment.MiddleRight;
    appVersion.Visible=wide;
    Bounds(appVersion,w-152,0,140,30);
    if(live.Parent!=(wide?sidebar:footer))(wide?sidebar:footer).Controls.Add(live);
    Bounds(live,12,wide?h-192:0,wide?sidebarWidth-24:w-152,wide?70:30);
    live.BackColor=wide?Color.FromArgb(241,249,250):Color.Transparent;
    coreVersion.Visible=wide;
    Bounds(coreVersion,12,h-117,sidebarWidth-18,39);
    UpdateLiveText();
    heading.Visible=!notice.Visible||w>=640;
    if(noticeClose!=null){
      int nx=Math.Max(sidebarWidth+margin,w-430);
      Bounds(notice,nx,y+4,w-nx-72,30);Bounds(noticeDetails,w-68,y+6,28,26);Bounds(noticeClose,w-36,y+6,26,26);
      noticeClose.Visible=noticeDetails.Visible=notice.Visible;
    }

    int top=y+51;
    Bounds(viewport,sidebarWidth,top,w-sidebarWidth,h-top-30);
    LayoutCurrent();requestedScrollOffset=-1;
  }
  string liveUp="—",liveDown="—";
  void UpdateLiveText(){
    SetText(live,TwoColumns?T("实时流量")+"\n↑ "+T("上传")+"  "+liveUp+"\n↓ "+T("下载")+"  "+liveDown:
      T("实时流量")+"  ↑ "+liveUp+"  ↓ "+liveDown);
  }

  void LayoutCurrent(){
    if(layoutPage==null||layingOutPage)return;
    layingOutPage=true;
    int offset=requestedScrollOffset>=0?requestedScrollOffset:Math.Max(0,-viewport.AutoScrollPosition.Y);
    viewport.SuspendLayout();
    try{
      viewport.AutoScroll=false;
      viewport.AutoScrollPosition=Point.Empty;
      surface.Location=Point.Empty;
      surface.Width=Math.Max(1,viewport.Width);
      layoutPage();
      if(surface.Height>viewport.Height){
        surface.Width=Math.Max(1,viewport.Width-SystemInformation.VerticalScrollBarWidth-1);
        layoutPage();
      }else surface.Height=viewport.Height;
      viewport.AutoScroll=true;
    }finally{viewport.ResumeLayout(true);layingOutPage=false;}
    viewport.AutoScrollPosition=new Point(0,offset);
  }

  void Navigate(int n){if(designReady){designPage=new[]{"home","subs","rules","settings"}[n];PushDesign(designPage);return;}CaptureAuditScroll();page=n;viewport.AutoScrollPosition=Point.Empty;Render();if(n==2&&port>0)Run(RefreshRules);}
  void Render(){if(designStarting||designReady){UpdateState();return;}if(rendering){QueueRender();return;}rendering=true;languageDirty=true;settingsBusy=null;try{if(page==2)CaptureAuditScroll();layoutPage=null;ClosePopup();delayDetails.Clear();surface.SuspendLayout();foreach(Control c in surface.Controls.Cast<Control>().ToArray())c.Dispose();selectors=new DuoNodeButton[2];nodeInfo=new Label[2];delays=new Label[2];metrics=new Label[4];metricNames=new Label[4];proxy=null;logs=null;rules=null;route=null;status=null;heading.Text=new[]{"首页","订阅管理","规则与日志","设置"}[page];for(int i=0;i<4;i++){nav[i].Selected=i==page;nav[i].Invalidate();}normal.Selected=!Chain;chain.Selected=Chain;normal.Invalidate();chain.Invalidate();if(page==0)BuildHome();if(page==1)BuildSubscriptions();if(page==2)BuildRules();if(page==3)BuildSettings();surface.ResumeLayout();LayoutWindow();UpdateState();ApplyLanguage();catalogSignature=UiCatalogSignature(state);}finally{rendering=false;}}
  void UpdateState(bool publishDesign=true){if(publishDesign)PushDesign();if(designStarting||designReady){UpdateTray();return;}if(page==3&&settingsBusy!=busy){settingsBusy=busy;foreach(Control c in WalkControls(surface))if(c is DuoSwitch||c is DuoButton||c is ComboBox)c.Enabled=!busy;}UpdateConnectionGlass();SetText(footerStatus,(B(state,"connected")?"● ":"○ ")+T(B(state,"connected")?"已连接":"未连接")+" · "+T(Chain?"链式模式":"普通模式"));footerStatus.ForeColor=B(state,"connected")?Color.FromArgb(17,100,77):Secondary;if(proxy!=null&&!proxy.IsDisposed)proxy.Checked=S(state,"systemProxy")=="OURS";for(int i=0;i<2;i++)if(selectors[i]!=null&&!selectors[i].IsDisposed){var item=Selected(i==0?"front":"back");string name=S(item,"selectedName"),member=S(item,"selectedMember");var group=List(Get(item,"groups")).Select(M).FirstOrDefault(g=>S(g,"name")==name);var node=List(Get(item,"nodes")).Select(M).FirstOrDefault(n=>S(n,"name")==name);selectors[i].Protocol=group!=null?(S(group,"type")=="select"?"SELECT":"AUTO"):Protocol(S(node,"type"));string actual=S(designTelemetry,i==0?"frontActual":"exitActual"),current=S(designTelemetry,i==0?"frontSelected":"exitSelected");selectors[i].NodeName=name==""?T("选择节点"):member!=""?member:B(state,"connected")&&current==name&&List(Get(group,"nodes")).Any(value=>Convert.ToString(value)==actual)?actual:name;selectors[i].AccessibleName=selectors[i].NodeName;SetTip(selectors[i],selectors[i].NodeName);SetText(nodeInfo[i],T("当前订阅 · ")+(item==null?"—":S(item,"label")));SetTip(nodeInfo[i],nodeInfo[i].Text);}if(route!=null&&!route.IsDisposed){SetText(route,T("本机 → ")+(Chain?T("加速节点")+" → "+T("落地节点"):T("当前节点"))+T(" → 目标网站"));UiText.Preserve(route);SetTip(route,route.Text);}UpdateTray();}
  string lastTray="";
  [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
  void UpdateTray(){if(tray==null)return;UpdateTrayMenuState();string badge=connectionFailed?"error":connectionPending?"connecting":B(state,"connected")?"connected":"disconnected",key=(Chain?"chain":"normal")+badge;if(key==lastTray)return;lastTray=key;using(var b=new Bitmap(32,32))using(var g=Graphics.FromImage(b)){g.DrawImage(Asset(Chain?"route-chain-body":"route-normal-body"),0,0,32,32);g.DrawImage(Asset("badge-"+badge),0,0,32,32);IntPtr h=b.GetHicon();using(var icon=Icon.FromHandle(h)){var old=tray.Icon;tray.Icon=(Icon)icon.Clone();if(old!=null&&old!=Icon)old.Dispose();}DestroyIcon(h);}}

  void UpdateMetrics(object data){string[] values={S(data,"connections"),Bytes(Number(data,"upload")),Bytes(Number(data,"download")),Get(data,"memory")==null?"—":Bytes(Number(data,"memory"))};for(int i=0;i<4;i++)if(metrics[i]!=null&&!metrics[i].IsDisposed)SetText(metrics[i],B(data,"available")?values[i]:"—");}
  static string Bytes(double n){string[] units={"B","KB","MB","GB","TB"};int i=0;while(n>=1024&&i<4){n/=1024;i++;}return n.ToString(i==0?"0":"0.##")+" "+units[i];}
  static string DateText(string raw){DateTime date;return DateTime.TryParse(raw,out date)?date.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss"):"—";}
  static string Expiry(object usage){double timestamp=Number(usage,"expire");return timestamp<=0?"—":new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddSeconds(timestamp).ToLocalTime().ToString("yyyy-MM-dd");}
  void ChangePreference(string key,string value){Run(async()=>{connectionFailed=false;await SavePreferences(new Dictionary<string,object>{{key,value}});ip=null;retainedIp=null;ipError="待刷新";UpdateIp();});}
  async void Run(Func<Task> action){if(busy||designCommand){Notify("正在执行其他操作，请稍候。",false);return;}dismissedNotice="";busy=true;Cursor=Cursors.WaitCursor;UpdateState();try{await action();}catch(Exception error){if(!IsDisposed&&!closing)Notify(error.Message,true);}finally{busy=false;if(!IsDisposed&&!closing){Cursor=Cursors.Default;UpdateState();}}}
  void Notify(string text,bool error=false){
    lastNotice=text;if(dismissedNotice==text)return;
    if(designStarting){pendingDesignNoticeError=error;return;}
    if(designReady)PostDesign(new{type="notice",message=T(text),error});
    else{
      notice.Text=T(text);notice.ForeColor=error?Color.FromArgb(150,67,61):Secondary;notice.BackColor=error?Color.FromArgb(255,243,236):Color.FromArgb(239,247,242);SetTip(notice,T(text));notice.Visible=true;notice.BringToFront();noticeClose.BringToFront();noticeDetails.BringToFront();noticeTimer.Stop();noticeTimer.Start();LayoutWindow();
    }
    if(!Visible&&tray!=null)tray.ShowBalloonTip(5000,"Clash Duo",T(text).Substring(0,Math.Min(180,T(text).Length)),error?ToolTipIcon.Warning:ToolTipIcon.Info);
  }
  async Task<Dictionary<string,object>> Api(string path,object payload=null,Stream upload=null,int? deadlineMs=null){
    if(port<=0||token==null)throw new Exception("本地服务尚未就绪。");
    var request=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+port+path);
    request.Proxy=null;request.ServicePoint.ConnectionLimit=8;request.Headers["X-Lian-Token"]=token;
    request.Method=payload==null&&upload==null?"GET":"POST";
    int requestDeadline=deadlineMs??((path=="/tun/install"||path=="/tun/uninstall")?195000:path=="/updates/install-core"?180000:165000);
    request.Timeout=requestDeadline;
    using(var deadline=new System.Threading.Timer(_=>{try{request.Abort();}catch{}},null,requestDeadline,-1)){
      try{
        if(upload!=null){
          request.ContentType="application/yaml";request.ContentLength=upload.Length;
          request.AllowWriteStreamBuffering=false;
          using(var stream=await request.GetRequestStreamAsync())await upload.CopyToAsync(stream);
        }else if(payload!=null){
          request.ContentType="application/json";
          byte[] bytes=Encoding.UTF8.GetBytes(json.Serialize(payload));
          using(var stream=await request.GetRequestStreamAsync())await stream.WriteAsync(bytes,0,bytes.Length);
        }
        using(var response=await request.GetResponseAsync())
        using(var reader=new StreamReader(response.GetResponseStream())){
          string raw=await reader.ReadToEndAsync();
          return await Task.Run(()=>M(new JavaScriptSerializer{MaxJsonLength=16*1024*1024}.DeserializeObject(raw)));
        }
      }catch(WebException error){
        if(error.Response!=null)
          using(var reader=new StreamReader(error.Response.GetResponseStream())){
            var data=M(json.DeserializeObject(reader.ReadToEnd()));
            throw new DuoApiException(S(data,"error"),S(data,"code"));
          }
        throw new Exception("本地服务暂时不可用或请求超时，请重试。");
      }
    }
  }
  async Task ImportYamlFile(string file,string role,string label){
    string extension=Path.GetExtension(file);
    if(!String.Equals(extension,".yaml",StringComparison.OrdinalIgnoreCase)&&
       !String.Equals(extension,".yml",StringComparison.OrdinalIgnoreCase))
      throw new InvalidOperationException("请选择 .yaml 或 .yml 文件。");
    if(String.IsNullOrWhiteSpace(label))label=Path.GetFileName(file);
    using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read,65536,true))
      await ImportYamlStream(stream,role,label);
  }
  async Task ImportYamlStream(Stream stream,string role,string label){
    if(label.Length>60)label=label.Substring(0,60);
    string path="/item/add-file?role="+Uri.EscapeDataString(role)+"&label="+Uri.EscapeDataString(label);
    await Api(path,upload:stream);
  }
  new async Task Refresh(){ApplyClientState(await Api("/state"));}
  void ApplyClientState(Dictionary<string,object> latest){if(popup!=null&&UiCatalogSignature(state)!=UiCatalogSignature(latest))ClosePopup();if(IpIdentity(state)!=IpIdentity(latest)){ipEpoch++;ip=null;retainedIp=null;ipError="待刷新";nextIp=DateTime.MinValue;}state=latest;}
  async Task Poll(){
    if(polling||busy||designCommand||InSizeMove||port<=0||closing)return;
    timer.Interval=!Visible||WindowState==FormWindowState.Minimized?6000:1800;
    polling=true;
    try{
      await Refresh();
      if(busy)return;
      if(!Visible||WindowState==FormWindowState.Minimized){UpdateTray();return;}
      string signature=UiCatalogSignature(state);
      if(signature!=catalogSignature&&activeOperation==""){
        catalogSignature=signature;
        if(page!=2&&!designStarting&&!designReady)Render();
      }
      var data=await Api("/telemetry",new{});
      designTelemetry=data;
      UpdateState(false);
      bool available=B(data,"available");
      liveUp=available?Bytes(Number(data,"uploadSpeed"))+"/s":"—";
      liveDown=available?Bytes(Number(data,"downloadSpeed"))+"/s":"—";
      if(!designStarting&&!designReady){UpdateLiveText();UpdateMetrics(data);}
      if(designReady?designPage=="rules":page==2){
        if(rulesIdentity!=CurrentRulesIdentity())await RefreshRules();
        await PollLogs();
      }
      if(designReady&&designPage=="settings"&&!designTunKnown)await ReadDesignTun();
      if(B(Get(state,"preferences"),"autoRefreshIp")&&activeOperation==""&&DateTime.Now>=nextIp&&!ipBusy)await RefreshIp();
      else{UpdateIp();PushDesign();}
      RefreshActiveDelayIfDue();
      ApplyLanguage();
    }catch(Exception error){Notify(error.Message,true);}
    finally{polling=false;}
  }
  readonly Dictionary<string,Dictionary<string,object>> delayCache=new Dictionary<string,Dictionary<string,object>>();
  string DelayIdentity(string kind){return kind+"|"+IpIdentity(state)+"|"+json.Serialize(Selected("front"))+"|"+json.Serialize(Selected("back"))+"|"+S(Get(state,"preferences"),"delayRounds");}
  void RestoreDelay(string kind,Label label){Dictionary<string,object> result;if(delayCache.TryGetValue(DelayIdentity(kind),out result)){label.Text=DelaySummary(result);AttachDelayReport(label,result);}}
  async void Check(string kind,Label label){if(busy){Notify("正在执行其他操作，请稍候。",false);return;}string identity=DelayIdentity(kind);var button=label.Parent.Controls.OfType<DuoButton>().FirstOrDefault(c=>Convert.ToString(c.Tag)=="check");if(button!=null&&!button.Enabled)return;string jobId=Guid.NewGuid().ToString("N");if(button!=null)button.Enabled=false;label.Text=T("检测中…");try{var result=await Measure(new{kind,operationId=jobId});if(identity!=DelayIdentity(kind))return;if(!B(result,"cancelled"))delayCache[identity]=result;if(!label.IsDisposed){label.Text=DelaySummary(result);AttachDelayReport(label,result);}}catch(Exception error){if(!label.IsDisposed)label.Text=T("检测失败");if(!closing&&!IsDisposed)Notify(error.Message,true);}finally{FinishProbe(jobId);if(button!=null&&!button.IsDisposed)button.Enabled=true;}}
  static double Number(object value,string key){double n;return double.TryParse(S(value,key),out n)?n:0;}
  static string Protocol(string raw){if(String.IsNullOrEmpty(raw))return "—";switch(raw.ToLowerInvariant()){case "hysteria2":return "HY2";case "hysteria":return "HY";case "ss":return "SS";case "ssr":return "SSR";default:return raw.ToUpperInvariant();}}
  void SelectSubscription(Dictionary<string,object> item){Run(async()=>{var first=List(Get(item,"nodes")).Select(M).FirstOrDefault();if(first==null)return;await Api("/item/select",new{id=S(item,"id"),name=S(item,"selectedName")==""?S(first,"name"):S(item,"selectedName")});await Refresh();Render();});}
  async void StartService(){
    try{
      string runtime=await Task.Run(()=>RuntimeDirectory());
      if(closing||IsDisposed)return;
      var info=new ProcessStartInfo(Path.Combine(runtime,"node.exe"),"\""+Path.Combine(root,"src","native-service.js")+"\""){
        WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
        RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8
      };
      info.EnvironmentVariables["LIAN_LAUNCHER_PID"]=Process.GetCurrentProcess().Id.ToString();
      info.EnvironmentVariables["LIAN_CORE_PATH"]=Path.Combine(runtime,"mihomo.exe");
      service=new Process{StartInfo=info,EnableRaisingEvents=true};
      bool handshaken=false;
      service.OutputDataReceived+=(s,e)=>{
        if(e.Data==null||handshaken)return;
        if(e.Data.StartsWith("IPC_PORT="))int.TryParse(e.Data.Substring(9),out port);
        if(e.Data.StartsWith("IPC_TOKEN="))token=e.Data.Substring(10);
        if(port<=0||token==null||closing)return;
        handshaken=true;
        BeginInvoke((Action)(async()=>{PushDesign();await Poll();if(!closing)timer.Start();}));
      };
      service.Exited+=(s,e)=>{
        if(!closing&&IsHandleCreated)BeginInvoke((Action)(()=>{
          port=0;token=null;state["connected"]=false;connectionFailed=true;UpdateState();Notify("本地服务已退出，请重新启动 Clash Duo。",true);
        }));
      };
      service.Start();ProtectChild(service);service.BeginOutputReadLine();service.BeginErrorReadLine();
    }catch(Exception error){
      if(!closing&&!IsDisposed)Notify("本地服务启动失败。"+error.GetBaseException().Message,true);
    }
  }
  void Migrate(){var dir=new DirectoryInfo(root);if(dir.Name!="ClashDuo-Client"||dir.Parent==null)return;string old=Path.Combine(dir.Parent.FullName,"LianChain-Client","data"),dest=Path.Combine(root,"data");if(!Directory.Exists(old))return;Directory.CreateDirectory(dest);foreach(string name in new[]{"subscriptions.json","mode.txt","preferences.json","source.yaml","front-name.txt","import-notice.txt"})if(File.Exists(Path.Combine(old,name))&&!File.Exists(Path.Combine(dest,name)))File.Copy(Path.Combine(old,name),Path.Combine(dest,name));}
  void ProtectChild(Process process){job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)return;var limits=new JobLimits();limits.Basic.Flags=0x2000;int size=Marshal.SizeOf(limits);IntPtr memory=Marshal.AllocHGlobal(size);try{Marshal.StructureToPtr(limits,memory,false);if(!SetInformationJobObject(job,9,memory,(uint)size)||!AssignProcessToJobObject(job,process.Handle)){CloseHandle(job);job=IntPtr.Zero;}}finally{Marshal.FreeHGlobal(memory);}}
  protected override void Dispose(bool disposing){if(disposing){DiscardYamlUpload();if(service!=null&&!closing)Shutdown();noticeTimer.Stop();noticeTimer.Dispose();timer.Dispose();Application.RemoveMessageFilter(this);if(tray!=null){var menu=tray.ContextMenuStrip;tray.Visible=false;tray.Dispose();if(menu!=null)menu.Dispose();}foreach(var image in images.Values)image.Dispose();}if(job!=IntPtr.Zero){CloseHandle(job);job=IntPtr.Zero;}base.Dispose(disposing);}
  void Shutdown(){if(closing)return;closing=true;noticeTimer.Stop();timer.Stop();try{if(service!=null&&!service.HasExited){service.StandardInput.WriteLine("shutdown");if(!service.WaitForExit(6000)){var killer=Process.Start(new ProcessStartInfo("taskkill.exe","/T /F /PID "+service.Id){UseShellExecute=false,CreateNoWindow=true});killer.WaitForExit(3000);}}}catch{}}
  [STAThread] static void Main(string[] args){foreach(string arg in args??new string[0]){int previous;if(arg.StartsWith("--wait-for-exit=")&&int.TryParse(arg.Substring(16),out previous)&&previous!=Process.GetCurrentProcess().Id)try{Process.GetProcessById(previous).WaitForExit(12000);}catch{}}bool created;using(var mutex=new System.Threading.Mutex(true,"Local\\ClashDuo_"+InstanceKey(),out created)){if(!created){RestoreExistingInstance();return;}ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);Application.Run(new ProductWindow(true));}}
}
