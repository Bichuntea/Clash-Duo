using System;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;
internal sealed class DuoTrayRenderer:ToolStripProfessionalRenderer {
 public const int CornerRadius=5;
 sealed class Palette:ProfessionalColorTable {
  public override Color ToolStripDropDownBackground{get{return Color.White;}}
  public override Color ImageMarginGradientBegin{get{return Color.White;}}
  public override Color ImageMarginGradientMiddle{get{return Color.White;}}
  public override Color ImageMarginGradientEnd{get{return Color.White;}}
  public override Color MenuBorder{get{return Color.FromArgb(225,225,225);}}
 }
 public DuoTrayRenderer():base(new Palette()){RoundedEdges=false;}
 protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e){
  var bounds=e.TextRectangle;
  bounds.Y=0;
  bounds.Height=e.Item.Height;
  var flags=(e.TextFormat&~(TextFormatFlags.Top|TextFormatFlags.Bottom))|
   TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine;
  var color=!e.Item.Enabled?SystemColors.GrayText:e.Item is ToolStripLabel?e.Item.ForeColor:Color.FromArgb(31,31,31);
  TextRenderer.DrawText(e.Graphics,e.Text,e.TextFont,bounds,color,flags);
 }
 protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e){
  var size=e.ToolStrip.ClientSize;
  if(size.Width<2||size.Height<2)return;
  var rect=new Rectangle(0,0,size.Width-1,size.Height-1);
  int radius=(int)Math.Round(CornerRadius*e.Graphics.DpiX/96F);
  using(var outline=DuoPalette.Shape(rect,radius))
  using(var pen=new Pen(ColorTable.MenuBorder)){
   var smoothing=e.Graphics.SmoothingMode;
   e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
   e.Graphics.DrawPath(pen,outline);
   e.Graphics.SmoothingMode=smoothing;
  }
 }
 protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e){
  if(!e.Item.Enabled||(!e.Item.Selected&&!e.Item.Pressed))return;
  var rect=new Rectangle(3,1,e.Item.Width-6,e.Item.Height-2);
  using(var shape=DuoPalette.Shape(rect,(int)Math.Round(3*e.Graphics.DpiX/96F)))
  using(var fill=new SolidBrush(Color.FromArgb(243,243,243))){
   var smoothing=e.Graphics.SmoothingMode;
   e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
   e.Graphics.FillPath(fill,shape);
   e.Graphics.SmoothingMode=smoothing;
  }
 }
 protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e){
  var box=e.ImageRectangle;
  float scale=e.Graphics.DpiX/96F,cx=box.Left+box.Width/2F,cy=box.Top+box.Height/2F;
  var smoothing=e.Graphics.SmoothingMode;
  e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
  using(var pen=new Pen(e.Item.Enabled?Color.FromArgb(51,51,51):SystemColors.GrayText,1.5F*scale)){
   pen.StartCap=pen.EndCap=System.Drawing.Drawing2D.LineCap.Round;
   pen.LineJoin=System.Drawing.Drawing2D.LineJoin.Round;
   e.Graphics.DrawLines(pen,new[]{
    new PointF(cx-4*scale,cy),new PointF(cx-1.3F*scale,cy+2.5F*scale),new PointF(cx+4*scale,cy-3*scale)
   });
  }
  e.Graphics.SmoothingMode=smoothing;
 }
 protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e){
  using(var line=new Pen(Color.FromArgb(231,231,231)))
   e.Graphics.DrawLine(line,8,e.Item.Height/2,e.Item.Width-8,e.Item.Height/2);
 }
}
internal sealed class DuoTrayBranch:ToolStripMenuItem {
 readonly int gap;
 public DuoTrayBranch(string label,int gap):base(label){this.gap=gap;}
 protected override Point DropDownLocation{
  get{
   var native=base.DropDownLocation;
   var parent=Owner as ToolStripDropDown;
   if(parent==null)return native;
   var parentBounds=parent.Bounds;
   var row=parent.PointToScreen(Bounds.Location);
   var size=DropDown.GetPreferredSize(Size.Empty);
   var work=Screen.FromRectangle(parentBounds).WorkingArea;
   bool right=native.X>=parentBounds.Left+parentBounds.Width/2;
   bool roomRight=work.Right-parentBounds.Right>=size.Width+gap;
   bool roomLeft=parentBounds.Left-work.Left>=size.Width+gap;
   if(roomRight!=roomLeft)right=roomRight;
   int left=right?parentBounds.Right+gap:parentBounds.Left-size.Width-gap;
   int top=row.Y-DropDown.Padding.Top;
   return new Point(Math.Max(work.Left,Math.Min(left,work.Right-size.Width)),
    Math.Max(work.Top,Math.Min(top,work.Bottom-size.Height)));
  }
 }
}
// ToolStrip's built-in drop shadow is a hard system effect. Render a small,
// click-through alpha surface behind each menu while it is open.
internal sealed class DuoTrayShadow:NativeWindow {
 [StructLayout(LayoutKind.Sequential)] struct Blend{public byte Operation,Flags,Opacity,Alpha;}
 [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
 [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc,IntPtr value);
 [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr value);
 [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
 [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr dest,ref Point position,ref Size size,IntPtr source,ref Point origin,int key,ref Blend blend,int flags);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int width,int height,uint flags);
 readonly ToolStripDropDown menu;
 readonly int spread,radius,offset;
 public DuoTrayShadow(ToolStripDropDown menu,int spread,int radius,int offset){
  this.menu=menu;this.spread=spread;this.radius=radius;this.offset=offset;
  menu.Opened+=(s,e)=>Show();
  menu.Closed+=(s,e)=>Close();
  menu.Disposed+=(s,e)=>Close();
 }
 void Close(){if(Handle!=IntPtr.Zero)DestroyHandle();}
 void Show(){
  Close();
  if(menu.Width<2||menu.Height<2)return;
  var position=new Point(menu.Left-spread,menu.Top-spread+offset);
  var size=new Size(menu.Width+2*spread,menu.Height+2*spread);
  using(var bitmap=new Bitmap(size.Width,size.Height,System.Drawing.Imaging.PixelFormat.Format32bppPArgb)){
   using(var graphics=Graphics.FromImage(bitmap)){
    graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
    for(int inset=0;inset<spread;inset++){
     var bounds=new Rectangle(inset,inset,size.Width-2*inset,size.Height-2*inset);
     using(var path=DuoPalette.Shape(bounds,radius+spread-inset))
     using(var brush=new SolidBrush(Color.FromArgb(1+7*inset/spread,0,0,0)))graphics.FillPath(brush,path);
    }
   }
   var dc=CreateCompatibleDC(IntPtr.Zero);
   if(dc==IntPtr.Zero)return;
   var pixels=bitmap.GetHbitmap(Color.FromArgb(0));
   var previous=SelectObject(dc,pixels);
   try{
    const int LayeredNoActivateToolWindow=0x080800a8;
    CreateHandle(new CreateParams{Style=unchecked((int)0x80000000),ExStyle=LayeredNoActivateToolWindow});
    var origin=Point.Empty;
    var blend=new Blend{Opacity=255,Alpha=1};
    if(UpdateLayeredWindow(Handle,IntPtr.Zero,ref position,ref size,dc,ref origin,0,ref blend,2))
     SetWindowPos(Handle,menu.Handle,0,0,0,0,0x0053);
    else Close();
   }finally{SelectObject(dc,previous);DeleteObject(pixels);DeleteDC(dc);}
  }
 }
}
internal sealed partial class ProductWindow {
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern uint RegisterWindowMessage(string name);
 [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window,uint message,IntPtr w,IntPtr l);
 [DllImport("user32.dll")] static extern bool ChangeWindowMessageFilterEx(IntPtr window,uint message,uint action,IntPtr change);
 static string InstanceKey(){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(AppDomain.CurrentDomain.BaseDirectory.ToLowerInvariant())),0,12).Replace("-","");}
 static readonly uint RestoreMessage=RegisterWindowMessage("ClashDuo.Show."+InstanceKey());
 delegate bool WindowEnumerator(IntPtr window,IntPtr parameter);
 [DllImport("user32.dll")] static extern bool EnumWindows(WindowEnumerator callback,IntPtr parameter);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint processId);
 static void RestoreExistingInstance(){
  string own=System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName;
  foreach(var process in System.Diagnostics.Process.GetProcessesByName(System.IO.Path.GetFileNameWithoutExtension(own)))using(process)try{
   if(process.Id==System.Diagnostics.Process.GetCurrentProcess().Id||!string.Equals(process.MainModule.FileName,own,StringComparison.OrdinalIgnoreCase))continue;
   uint target=(uint)process.Id;EnumWindows((window,parameter)=>{uint owner;GetWindowThreadProcessId(window,out owner);if(owner==target)PostMessage(window,RestoreMessage,IntPtr.Zero,IntPtr.Zero);return true;},IntPtr.Zero);
  }catch{}
 }
 protected override void OnHandleCreated(EventArgs args){base.OnHandleCreated(args);try{ChangeWindowMessageFilterEx(Handle,RestoreMessage,1,IntPtr.Zero);}catch{}}
 ToolStripMenuItem trayOpen,trayConnection,trayNormal,trayChain,trayRule,trayGlobal,trayDirect,trayMode,trayRouting,trayRefresh,traySettings,trayExit;
 ToolStripLabel trayStatus;
 readonly Timer noticeTimer=new Timer{Interval=12000};string dismissedNotice="";
 void BuildTray(){
  var menu=new ContextMenuStrip{Font=F(12)};
  var renderer=SystemInformation.HighContrast?(ToolStripRenderer)new ToolStripSystemRenderer():new DuoTrayRenderer();
  StyleTrayMenu(menu,renderer,false);
  trayStatus=new ToolStripLabel{Font=F(12,true),TextAlign=ContentAlignment.MiddleLeft,Padding=new Padding(P(9),P(6),P(9),P(6))};
  trayOpen=TrayAction("显示主窗口",(s,e)=>ShowMainWindow());
  trayConnection=TrayAction("连接",(s,e)=>{ShowMainWindow();Run(ToggleConnection);});
  trayMode=TrayBranch("连接模式");
  trayNormal=TrayAction("普通",(s,e)=>ChangePreference("routeType","normal"));
  trayChain=TrayAction("链式",(s,e)=>ChangePreference("routeType","chain"));
  trayMode.DropDownItems.AddRange(new ToolStripItem[]{trayNormal,trayChain});
  trayRouting=TrayBranch("路由模式");
  trayRule=TrayAction("规则",(s,e)=>SetTrayRouting("rule"));
  trayGlobal=TrayAction("全局",(s,e)=>SetTrayRouting("global"));
  trayDirect=TrayAction("直连",(s,e)=>SetTrayRouting("direct"));
  trayRouting.DropDownItems.AddRange(new ToolStripItem[]{trayRule,trayGlobal,trayDirect});
  StyleTrayMenu((ToolStripDropDownMenu)trayMode.DropDown,renderer,true);
  StyleTrayMenu((ToolStripDropDownMenu)trayRouting.DropDown,renderer,true);
  trayRefresh=TrayAction("刷新出口 IP",(s,e)=>Run(RefreshIp));
  traySettings=TrayAction("设置",(s,e)=>{ShowMainWindow();Navigate(3);});
  trayExit=TrayAction("退出 Clash Duo",(s,e)=>RequestExit());
  menu.Items.AddRange(new ToolStripItem[]{trayStatus,new ToolStripSeparator(),trayOpen,trayConnection,
   new ToolStripSeparator(),trayMode,trayRouting,new ToolStripSeparator(),trayRefresh,traySettings,
   new ToolStripSeparator(),trayExit});
  menu.Opening+=(s,e)=>UpdateTrayMenuState();
  tray=new NotifyIcon{Icon=Icon,Text="Clash Duo · 未连接",ContextMenuStrip=menu,Visible=true};
  tray.DoubleClick+=(s,e)=>ShowMainWindow();
 }
 ToolStripMenuItem TrayAction(string text,EventHandler action=null){
  var item=new ToolStripMenuItem(text){Padding=new Padding(P(9),P(4),P(9),P(4))};
  if(action!=null)item.Click+=action;
  return item;
 }
 ToolStripMenuItem TrayBranch(string text){
  return new DuoTrayBranch(text,P(5)){Padding=new Padding(P(9),P(4),P(9),P(4))};
 }
 void StyleTrayMenu(ToolStripDropDownMenu menu,ToolStripRenderer renderer,bool checkMargin){
  menu.Renderer=renderer;
  menu.Padding=new Padding(P(4));
  menu.ShowImageMargin=false;
  menu.ShowCheckMargin=checkMargin;
  if(checkMargin)foreach(ToolStripItem item in menu.Items){
   item.Margin=Padding.Empty;
   item.Padding=new Padding(P(8),P(5),P(10),P(5));
  }
  if(renderer is DuoTrayRenderer){
   menu.DropShadowEnabled=false;
   EventHandler shape=(s,e)=>{
    if(menu.ClientSize.Width<2||menu.ClientSize.Height<2)return;
    using(var rounded=DuoPalette.Shape(menu.ClientRectangle,P(DuoTrayRenderer.CornerRadius))){
     var previous=menu.Region;
     menu.Region=new Region(rounded);
     if(previous!=null)previous.Dispose();
    }
   };
   menu.SizeChanged+=shape;
   menu.Opened+=shape;
   new DuoTrayShadow(menu,P(10),P(DuoTrayRenderer.CornerRadius),P(2));
  }
 }
 void SetTrayRouting(string mode){Run(async()=>{await Api("/mode",new{mode});await Refresh();Render();});}
 void ShowMainWindow(){if(IsDisposed||closing)return;if(!Visible||WindowState==FormWindowState.Minimized)PostDesign(new{type="window-focus-restored"});Show();if(WindowState==FormWindowState.Minimized)WindowState=lastVisibleState;Activate();}
 void RequestExit(){exitRequested=true;Close();}
 void MainFormClosing(object sender,FormClosingEventArgs args){bool system=args.CloseReason==CloseReason.WindowsShutDown||args.CloseReason==CloseReason.TaskManagerClosing||args.CloseReason==CloseReason.ApplicationExitCall||sessionEnding;if(!exitRequested&&!system){args.Cancel=true;ClosePopup();Hide();if(tray!=null)tray.Visible=true;return;}exitRequested=true;Shutdown();}
 protected override void WndProc(ref Message message){if(RestoreMessage!=0&&message.Msg==(int)RestoreMessage){ShowMainWindow();message.Result=IntPtr.Zero;return;}if(message.Msg==0x11)sessionEnding=true;if(message.Msg==0x16&&message.WParam==IntPtr.Zero)sessionEnding=false;base.WndProc(ref message);}
 void UpdateTrayMenuState(){
  if(tray==null||trayOpen==null)return;
  bool connected=B(state,"connected"),ready=!busy&&!designCommand&&port>0;
  string mode=T(Chain?"链式":"普通"),route=S(state,"mode");
  string routing=T(route=="global"?"全局":route=="direct"?"直连":"规则");
  string status=T(connectionFailed?"连接失败":connectionPending?"连接中":connected?"已连接":"未连接");
  SetMenuText(trayStatus,"Clash Duo · "+status);
  trayStatus.ForeColor=SystemInformation.HighContrast?SystemColors.MenuText:Color.FromArgb(54,54,54);
  SetMenuText(trayOpen,T("显示主窗口"));
  SetMenuText(trayConnection,T(connected?"断开连接":CanConnect()?"连接":"连接（需选择节点）"));
  trayConnection.Enabled=trayMode.Enabled=trayRouting.Enabled=ready;
  trayRefresh.Enabled=ready&&!ipBusy;
  trayNormal.Checked=!Chain;trayChain.Checked=Chain;
  trayRule.Checked=route!="global"&&route!="direct";trayGlobal.Checked=route=="global";trayDirect.Checked=route=="direct";
  SetMenuText(trayMode,T("连接模式")+" · "+mode);
  SetMenuText(trayRouting,T("路由模式")+" · "+routing);
  SetMenuText(trayNormal,T("普通"));SetMenuText(trayChain,T("链式"));
  SetMenuText(trayRule,T("规则"));SetMenuText(trayGlobal,T("全局"));SetMenuText(trayDirect,T("直连"));
  SetMenuText(trayRefresh,T("刷新出口 IP"));SetMenuText(traySettings,T("设置"));SetMenuText(trayExit,T("退出 Clash Duo"));
  string text="Clash Duo · "+mode+" · "+status+" · "+routing;
  string caption=text.Length>63?text.Substring(0,63):text;
  if(tray.Text!=caption)tray.Text=caption;
 }
 void InitializeNotice(){noticeClose=ButtonAt(this,"",0,0,26,26,()=>DismissNotice());noticeClose.WindowGlyph="close";noticeClose.AccessibleName="关闭提示";noticeDetails=ButtonAt(this,"…",0,0,28,26,ShowNoticeDetails);noticeDetails.AccessibleName="查看提示详情";noticeClose.Visible=noticeDetails.Visible=false;notice.Click+=(s,e)=>ShowNoticeDetails();notice.Cursor=Cursors.Hand;noticeTimer.Tick+=(s,e)=>DismissNotice();sidebar.MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left&&e.Y<P(32))DragWindow();};}
 void DismissNotice(){dismissedNotice=lastNotice;notice.Visible=noticeClose.Visible=noticeDetails.Visible=false;noticeTimer.Stop();LayoutWindow();}
 void ShowNoticeDetails(){if(lastNotice=="")return;using(var dialog=NewDialog("提示详情",560,340)){var body=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Font=F(12),Text=T(lastNotice),BorderStyle=BorderStyle.None};dialog.Controls.Add(body);Action layout=()=>body.SetBounds(P(24),P(60),dialog.ClientSize.Width-P(48),dialog.ClientSize.Height-P(84));dialog.Resize+=(s,e)=>layout();layout();ShowGlassDialog(dialog);}}
}
