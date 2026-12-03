using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// Glass uses opaque final composites of live application-only blur and tint.
// No TransparencyKey or desktop/layered-window sampling is required.
internal static class DuoPalette {
 public static readonly Color Ink=Color.FromArgb(22,44,57),Muted=Color.FromArgb(66,91,105),Line=Color.FromArgb(210,225,230),Card=Color.FromArgb(247,251,252),Blue=Color.FromArgb(218,240,235);
 public static GraphicsPath Shape(Rectangle r,int radius){var p=new GraphicsPath();int d=Math.Min(radius*2,Math.Min(r.Width,r.Height));if(d<1){p.AddRectangle(r);return p;}p.AddArc(r.X,r.Y,d,d,180,90);p.AddArc(r.Right-d,r.Y,d,d,270,90);p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);p.AddArc(r.X,r.Bottom-d,d,d,90,90);p.CloseFigure();return p;}
 public static void Background(Graphics g,Rectangle r){if(r.Width<1||r.Height<1)return;using(var b=new LinearGradientBrush(r,Color.FromArgb(232,239,244),Color.FromArgb(235,241,237),25F)){var blend=new ColorBlend();blend.Colors=new[]{Color.FromArgb(233,243,249),Color.FromArgb(228,228,246),Color.FromArgb(214,236,229)};blend.Positions=new[]{0F,.52F,1F};b.InterpolationColors=blend;g.FillRectangle(b,r);}}
}
internal sealed class DuoSurface:Panel {
 public DuoSurface(){DoubleBuffered=true;}
 protected override void OnPaintBackground(PaintEventArgs e){DuoPalette.Background(e.Graphics,ClientRectangle);foreach(Control child in Controls){if(!(child is DuoCard)||!child.Visible||child==DuoBackdrop.Excluded)continue;var r=child.Bounds;r.Offset(0,2);using(var p=DuoCard.Shape(r,12))using(var brush=new SolidBrush(Color.FromArgb(10,46,61,74)))e.Graphics.FillPath(brush,p);}}
}
internal sealed class DuoCombo:ComboBox {
 public DuoCombo(){DrawMode=DrawMode.OwnerDrawFixed;FlatStyle=FlatStyle.Flat;}
 protected override void OnDrawItem(DrawItemEventArgs e){e.DrawBackground();if((e.State&DrawItemState.Focus)!=0)using(var b=new SolidBrush(DuoPalette.Blue))e.Graphics.FillRectangle(b,e.Bounds);int index=e.Index<0?SelectedIndex:e.Index;if(index>=0&&index<Items.Count)TextRenderer.DrawText(e.Graphics,GetItemText(Items[index]),Font,e.Bounds,ForeColor,TextFormatFlags.Left|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);}
}
internal sealed class DuoGrid:DataGridView {
 protected override void OnCellPainting(DataGridViewCellPaintingEventArgs e){base.OnCellPainting(e);if(e.Handled)return;e.Paint(e.ClipBounds,e.PaintParts&~DataGridViewPaintParts.Focus);e.Handled=true;}
}
internal class DuoWindow:Form {
 [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr handle,int attr,ref int value,int size);
 [DllImport("dwmapi.dll")] static extern int DwmFlush();
 [DllImport("user32.dll")] static extern bool ReleaseCapture();
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
 [DllImport("ntdll.dll",CharSet=CharSet.Unicode)] static extern int RtlGetVersion(ref OsVersion v);
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct OsVersion {public int Size,Major,Minor,Build,Platform;[MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)]public string Pack;}
 public string MaterialMode="Composited fallback";public bool SupportsResize=true;public Bitmap Backdrop;
 protected bool ClientResizeFrame,InSizeMove;
 public DuoWindow(){FormBorderStyle=FormBorderStyle.None;DoubleBuffered=true;BackColor=Color.FromArgb(238,243,245);}
 protected override CreateParams CreateParams{get{var p=base.CreateParams;p.Style|=0x00080000;if(SupportsResize)p.Style|=0x00040000|0x00020000|0x00010000;return p;}}
 [StructLayout(LayoutKind.Sequential)] struct MinMaxInfo{public Point Reserved,MaxSize,MaxPosition,MinTrackSize,MaxTrackSize;}
 [StructLayout(LayoutKind.Sequential)] struct WindowRect{public int Left,Top,Right,Bottom;}
 [StructLayout(LayoutKind.Sequential)] struct WindowPosition{public IntPtr Window,InsertAfter;public int X,Y,Width,Height;public uint Flags;}
 const uint SwpNoSize=0x0001,SwpNoCopyBits=0x0100;
 const int WvrRedraw=0x0300;
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window,out WindowRect rectangle);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
 [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
 bool nativeWindowCollapsed;
 Size nativeRestoreSize;
 protected override Size SizeFromClientSize(Size clientSize){return ClientResizeFrame?clientSize:base.SizeFromClientSize(clientSize);}
 protected override void SetBoundsCore(int x,int y,int width,int height,BoundsSpecified specified){
   if(!nativeRestoreSize.IsEmpty){width=nativeRestoreSize.Width;height=nativeRestoreSize.Height;}
   base.SetBoundsCore(x,y,width,height,specified);
 }
 int ResizeBorder(IntPtr window){uint dpi=96;try{uint actual=GetDpiForWindow(window);if(actual>0)dpi=actual;}catch{}return Math.Max(6,(int)Math.Round(6*dpi/96F));}
 protected int ResizeFrameInset{get{return ClientResizeFrame?0:ResizeBorder(Handle);}}
 internal int ResizeGripWidth{get{return ResizeBorder(Handle);}}
 protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);try{var os=new OsVersion{Size=Marshal.SizeOf(typeof(OsVersion))};RtlGetVersion(ref os);int color=ClientResizeFrame?0x00D6CBBA:0x00F3EFEB;DwmSetWindowAttribute(Handle,35,ref color,4);int corner=2;DwmSetWindowAttribute(Handle,33,ref corner,4);if(os.Build>=22621&&!ClientResizeFrame){int backdrop=2;int result=DwmSetWindowAttribute(Handle,38,ref backdrop,4);if(result==0)MaterialMode="DWM system backdrop requested; opaque readable client surfaces";}}catch{}}
 protected override void OnPaintBackground(PaintEventArgs e){if(Backdrop!=null)e.Graphics.DrawImage(Backdrop,ClientRectangle);else DuoPalette.Background(e.Graphics,ClientRectangle);}
 public void SetBackdrop(Bitmap image){var old=Backdrop;Backdrop=image;if(old!=null)old.Dispose();Invalidate();}
 protected override void Dispose(bool disposing){if(disposing&&Backdrop!=null){Backdrop.Dispose();Backdrop=null;}base.Dispose(disposing);}
 public void DragWindow(){ReleaseCapture();SendMessage(Handle,0xA1,(IntPtr)2,IntPtr.Zero);}
 internal int ResizeHit(Point screen){
   if(!SupportsResize||WindowState!=FormWindowState.Normal)return 1;
   WindowRect r;GetWindowRect(Handle,out r);
   int edge=ResizeBorder(Handle);
   bool left=screen.X<r.Left+edge,right=screen.X>=r.Right-edge,top=screen.Y<r.Top+edge,bottom=screen.Y>=r.Bottom-edge;
   if(top)return left?13:right?14:12;
   if(bottom)return left?16:right?17:15;
   return left?10:right?11:1;
 }
 internal Cursor ResizeCursor(int hit){
   return hit==10||hit==11?Cursors.SizeWE:hit==12||hit==15?Cursors.SizeNS:
     hit==13||hit==17?Cursors.SizeNWSE:hit==14||hit==16?Cursors.SizeNESW:Cursors.Default;
 }
 internal void BeginGripResize(int hit,Point screen){
   if(hit<10||hit>17||WindowState!=FormWindowState.Normal)return;
   ReleaseCapture();
   SendMessage(Handle,0xA1,(IntPtr)hit,(IntPtr)((screen.Y&0xffff)<<16|(screen.X&0xffff)));
 }
 protected virtual void OnResizeTrackingStarted(){}
 protected virtual void OnResizeTrackingFinished(){}
 protected override void WndProc(ref Message m){
   if(m.Msg==0x83){if(!ClientResizeFrame&&SupportsResize&&WindowState==FormWindowState.Normal){var r=(WindowRect)Marshal.PtrToStructure(m.LParam,typeof(WindowRect));int edge=ResizeBorder(m.HWnd);r.Left+=edge;r.Top+=edge;r.Right-=edge;r.Bottom-=edge;Marshal.StructureToPtr(r,m.LParam,false);}m.Result=ClientResizeFrame&&m.WParam!=IntPtr.Zero?(IntPtr)WvrRedraw:IntPtr.Zero;return;}
   if(m.Msg==0x46&&ClientResizeFrame){
    // A preserved client bitmap contains the WebView's old edge at its previous size.
    var position=(WindowPosition)Marshal.PtrToStructure(m.LParam,typeof(WindowPosition));
    if((position.Flags&SwpNoSize)==0){
     position.Flags|=SwpNoCopyBits;
     Marshal.StructureToPtr(position,m.LParam,false);
    }
   }
   if(m.Msg==0x86){m.Result=(IntPtr)1;return;}
   if(m.Msg==0x84&&SupportsResize){long packed=m.LParam.ToInt64();int hit=ResizeHit(new Point((short)packed,(short)(packed>>16)));if(hit!=1){m.Result=(IntPtr)hit;return;}}
   if(m.Msg==0x231){InSizeMove=true;OnResizeTrackingStarted();}
   if(m.Msg==0x47&&ClientResizeFrame){
    bool collapsed=IsIconic(m.HWnd)||IsZoomed(m.HWnd);
    bool wasCollapsed=nativeWindowCollapsed;
    nativeWindowCollapsed=collapsed;
    WindowRect restored;
    // WinForms can reapply a cached client size with a thick-frame allowance
    // after Windows has already restored the full-size client rectangle.
    if(wasCollapsed&&!collapsed&&GetWindowRect(m.HWnd,out restored)){
     nativeRestoreSize=new Size(restored.Right-restored.Left,restored.Bottom-restored.Top);
     try{base.WndProc(ref m);}finally{nativeRestoreSize=Size.Empty;}
    }else base.WndProc(ref m);
   }else base.WndProc(ref m);
   if(m.Msg==0x47&&ClientResizeFrame&&InSizeMove){
    var position=(WindowPosition)Marshal.PtrToStructure(m.LParam,typeof(WindowPosition));
    // Present the updated geometry before accepting the next drag step.
    if((position.Flags&SwpNoSize)==0)DwmFlush();
   }
   if(m.Msg==0x232){InSizeMove=false;OnResizeTrackingFinished();}
   if(m.Msg==0x24&&SupportsResize){var v=(MinMaxInfo)Marshal.PtrToStructure(m.LParam,typeof(MinMaxInfo));var screen=Screen.FromHandle(Handle);v.MaxPosition=new Point(screen.WorkingArea.Left-screen.Bounds.Left,screen.WorkingArea.Top-screen.Bounds.Top);v.MaxSize=new Point(screen.WorkingArea.Width,screen.WorkingArea.Height);Marshal.StructureToPtr(v,m.LParam,false);}
 }
 protected double DeviceScale{get{using(var g=CreateGraphics())return g.DpiX/96F;}}
 protected override void OnResize(EventArgs e){base.OnResize(e);if(WindowState==FormWindowState.Maximized)MaximizedBounds=Screen.FromControl(this).WorkingArea;}
}
internal class DuoCard:Panel {
 public string Title="";public bool Header=true,Overlay;public Bitmap Backdrop;public int FrostFrames;public string FrostStatus="Flat fallback";
 Control frostOwner;
 public DuoCard(){DoubleBuffered=true;BackColor=DuoPalette.Card;}
 protected override void OnPaintBackground(PaintEventArgs e){if(Backdrop!=null){e.Graphics.DrawImageUnscaled(Backdrop,0,0);return;}e.Graphics.Clear(Parent==null?BackColor:Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;using(var p=Shape(new Rectangle(0,0,Width,Height),(int)(12*e.Graphics.DpiX/96F)))using(var b=new SolidBrush(BackColor))e.Graphics.FillPath(b,p);}
 public void StartFrost(Control owner){frostOwner=owner;RefreshFrost();}
 public void RefreshFrost(){if(frostOwner==null||frostOwner.IsDisposed||IsDisposed)return;Bitmap image=null;try{if(DuoBackdrop.Available){using(var source=DuoBackdrop.Capture(frostOwner,this)){var origin=frostOwner.PointToClient(PointToScreen(Point.Empty));image=DuoBackdrop.Frost(source,new Rectangle(origin,ClientSize),28,source.HorizontalResolution,.85F);}FrostFrames++;FrostStatus="Live application content blur";}else FrostStatus="Accessibility/policy flat fallback";}catch{FrostStatus="Capture failure flat fallback";}var old=Backdrop;Backdrop=image;if(old!=null)old.Dispose();Invalidate(true);}
 protected override void Dispose(bool disposing){if(disposing){if(Backdrop!=null){Backdrop.Dispose();Backdrop=null;}}base.Dispose(disposing);}
 internal static GraphicsPath Shape(Rectangle r,int radius){return DuoPalette.Shape(r,radius);}
 protected override void OnResize(EventArgs e){base.OnResize(e);if(Width>0&&Height>0){using(var p=Shape(ClientRectangle,12)){var old=Region;Region=new Region(p);if(old!=null)old.Dispose();}}Invalidate();}
 protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);float s=e.Graphics.DpiX/96F;e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;using(var p=Shape(new Rectangle(0,0,Width-1,Height-1),(int)(12*s)))using(var pen=new Pen(Color.FromArgb(Overlay?220:245,255,255,255),1))e.Graphics.DrawPath(pen,p);if(Header){using(var pen=new Pen(DuoPalette.Line))e.Graphics.DrawLine(pen,0,(int)(34*s),Width,(int)(34*s));TextRenderer.DrawText(e.Graphics,Title,Font,new Rectangle((int)(14*s),0,Math.Max(1,Width-(int)(28*s)),(int)(34*s)),DuoPalette.Ink,TextFormatFlags.NoPrefix|TextFormatFlags.Left|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);}}
}
internal static class DuoFocus {
 public static void Draw(Graphics g,Control c){if(c is DuoButton||c is DuoCheckBox||c is DuoSwitch)return;if(c.Focused)Paint(g,c.ClientRectangle,g.DpiX/96F);}
 public static void Paint(Graphics g,Rectangle r,float scale){r.Inflate(-1,-1);if(r.Width<1||r.Height<1)return;g.SmoothingMode=SmoothingMode.AntiAlias;using(var p=DuoCard.Shape(r,(int)(5*scale)))using(var pen=new Pen(Color.FromArgb(45,83,115),Math.Max(1.5F,1.5F*scale)))g.DrawPath(pen,p);}
}
internal class DuoButton:Button {
 bool selected;public bool Selected{get{return selected;}set{if(selected==value)return;selected=value;Invalidate();}}public bool Primary,Quiet;public string WindowGlyph="";
 public int NavGlyph=-1;
 bool hovered;protected virtual bool VisualFocus{get{return Focused;}}
 public DuoButton(){FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;Cursor=Cursors.Hand;BackColor=DuoPalette.Card;SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);}
 protected override void OnMouseEnter(EventArgs e){hovered=true;Invalidate();base.OnMouseEnter(e);}
 protected override void OnMouseLeave(EventArgs e){hovered=false;Invalidate();base.OnMouseLeave(e);}
 protected override void OnPaint(PaintEventArgs e){float s=e.Graphics.DpiX/96F;bool frost=DuoBackdrop.PaintBehind(this,e.Graphics);if(!frost){var hero=Parent as DuoHero;if(hero!=null)hero.PaintSection(e.Graphics,Left,Top);else e.Graphics.Clear(Parent==null||Parent.BackColor.A<255?DuoPalette.Card:Parent.BackColor);}e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;var r=new Rectangle(0,0,Width-1,Height-1);Color bg=Selected?DuoPalette.Blue:Primary?Color.FromArgb(33,103,106):Quiet?Parent.BackColor:Color.FromArgb(252,253,254);if(!Enabled)bg=Color.FromArgb(228,232,235);else if(hovered)bg=WindowGlyph=="close"?Color.FromArgb(196,53,62):Selected?Color.FromArgb(204,232,225):Color.FromArgb(229,237,242);if(frost&&WindowGlyph=="")bg=Color.FromArgb(Primary?255:Selected?230:Quiet?0:150,bg);using(var p=DuoCard.Shape(r,(int)(5*s))){using(var b=new SolidBrush(bg))e.Graphics.FillPath(b,p);if((WindowGlyph==""||WindowGlyph=="refresh")&&(!Quiet||Selected||VisualFocus))using(var pen=new Pen(VisualFocus?Color.FromArgb(45,83,115):Selected?Color.FromArgb(144,190,183):DuoPalette.Line,VisualFocus?2F:Selected?1.4F:1F))e.Graphics.DrawPath(pen,p);}Color ink=!Enabled?DuoPalette.Muted:WindowGlyph=="close"&&hovered?Color.White:Primary&&!Selected?Color.White:ForeColor;
 if(WindowGlyph!=""){float cx=Width/2F,cy=Height/2F,d=4.5F*s;using(var p=new Pen(ink,s)){if(WindowGlyph=="min")e.Graphics.DrawLine(p,cx-d,cy,cx+d,cy);else if(WindowGlyph=="refresh"){e.Graphics.DrawArc(p,cx-d,cy-d,d*2,d*2,40,280);e.Graphics.DrawLine(p,cx+d,cy-d,cx+d,cy);e.Graphics.DrawLine(p,cx+d,cy-d,cx,cy-d);}else if(WindowGlyph=="close"){e.Graphics.DrawLine(p,cx-d,cy-d,cx+d,cy+d);e.Graphics.DrawLine(p,cx-d,cy+d,cx+d,cy-d);}else{e.Graphics.DrawRectangle(p,cx-d,cy-d,d*2,d*2);if(WindowGlyph=="restore"){e.Graphics.DrawLine(p,cx-d+3*s,cy-d-3*s,cx+d+3*s,cy-d-3*s);e.Graphics.DrawLine(p,cx+d+3*s,cy-d-3*s,cx+d+3*s,cy+d-3*s);}}}}
 else {
  int inset=(int)((NavGlyph<0?6:29)*s);
  if(NavGlyph>=0)DrawNavigation(e.Graphics,s,ink);
  TextRenderer.DrawText(e.Graphics,Text,Font,new Rectangle(inset,0,Math.Max(1,Width-inset-(int)(5*s)),Height),ink,TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|(NavGlyph>=0||TextAlign==ContentAlignment.MiddleLeft?TextFormatFlags.Left:TextFormatFlags.HorizontalCenter));
 }DuoFocus.Draw(e.Graphics,this);}
 void DrawNavigation(Graphics graphics,float scale,Color ink){
  var saved=graphics.Save();
  graphics.TranslateTransform(8*scale,Height/2F-7*scale);graphics.ScaleTransform(scale,scale);
  using(var pen=new Pen(ink,1.45F){LineJoin=LineJoin.Round,StartCap=LineCap.Round,EndCap=LineCap.Round}){
   if(NavGlyph==0){
    graphics.DrawPolygon(pen,new[]{new Point(1,6),new Point(7,1),new Point(13,6),new Point(13,13),new Point(1,13)});
    graphics.DrawLines(pen,new[]{new Point(5,13),new Point(5,8),new Point(9,8),new Point(9,13)});
   }else if(NavGlyph==1){
    graphics.DrawPolygon(pen,new[]{new Point(0,4),new Point(7,0),new Point(14,4),new Point(7,8)});
    graphics.DrawLines(pen,new[]{new Point(0,7),new Point(7,11),new Point(14,7)});
    graphics.DrawLines(pen,new[]{new Point(0,10),new Point(7,14),new Point(14,10)});
   }else if(NavGlyph==2){
    for(int i=0;i<3;i++){graphics.DrawLine(pen,1,3+i*4,3,3+i*4);graphics.DrawLine(pen,6,3+i*4,14,3+i*4);}
   }else{
    graphics.DrawEllipse(pen,1,1,4,4);graphics.DrawLine(pen,5,3,14,3);
    graphics.DrawEllipse(pen,9,9,4,4);graphics.DrawLine(pen,1,11,9,11);
   }
  }
  graphics.Restore(saved);
 }
}
internal sealed class DuoNodeButton:DuoButton {
 string protocol="",nodeName="",result="⌄";public string Protocol{get{return protocol;}set{if(protocol==value)return;protocol=value;Invalidate();}}public string NodeName{get{return nodeName;}set{if(nodeName==value)return;nodeName=value;Invalidate();}}public string Result{get{return result;}set{if(result==value)return;result=value;if(ResultBounds.Width>0)Invalidate(ResultBounds);else Invalidate();}}public new float Scale=1;public bool ListRow;
 public Rectangle ProtocolBounds,NameBounds,ResultBounds;
 protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);int x=(int)(8*Scale),bw=(int)(58*Scale),h=(int)(24*Scale),y=(Height-h)/2;ProtocolBounds=new Rectangle(x,y,bw,h);int rw=(int)((ListRow?64:24)*Scale);NameBounds=new Rectangle(x+bw+(int)(8*Scale),0,Math.Max(1,Width-x-bw-(int)(20*Scale)-rw),Height);ResultBounds=new Rectangle(Width-rw-(int)(8*Scale),0,rw,Height);using(var p=DuoCard.Shape(ProtocolBounds,(int)(4*Scale))){using(var b=new SolidBrush(Color.FromArgb(247,250,252)))e.Graphics.FillPath(b,p);if(!Selected)using(var pen=new Pen(Color.FromArgb(83,117,150),Scale))e.Graphics.DrawPath(pen,p);}using(var font=new Font("Microsoft YaHei UI",(ListRow?11F:11F)*.75F,FontStyle.Regular)){TextRenderer.DrawText(e.Graphics,Protocol,font,ProtocolBounds,Color.FromArgb(42,79,115),TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);}TextRenderer.DrawText(e.Graphics,NodeName,Font,NameBounds,Enabled?ForeColor:DuoPalette.Muted,TextFormatFlags.NoPrefix|TextFormatFlags.Left|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);TextRenderer.DrawText(e.Graphics,Result,Font,ResultBounds,DuoPalette.Muted,TextFormatFlags.Right|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);DuoFocus.Draw(e.Graphics,this);}
}
internal sealed class DuoSwitch:CheckBox {
 bool hover,pressed;protected override void OnMouseEnter(EventArgs e){hover=true;Invalidate();base.OnMouseEnter(e);}protected override void OnMouseLeave(EventArgs e){hover=pressed=false;Invalidate();base.OnMouseLeave(e);}protected override void OnMouseDown(MouseEventArgs e){pressed=true;Invalidate();base.OnMouseDown(e);}protected override void OnMouseUp(MouseEventArgs e){pressed=false;Invalidate();base.OnMouseUp(e);}

 public DuoSwitch(string name){AccessibleName=name;AutoCheck=false;Cursor=Cursors.Hand;SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);}
 protected override void OnPaint(PaintEventArgs e){float s=e.Graphics.DpiX/96F;e.Graphics.Clear(Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;int inset=Math.Max(2,(int)(2*s)),h=Height-inset*2;using(var p=DuoCard.Shape(new Rectangle(inset,inset,Width-inset*2,h),h/2)){Color track=!Enabled?Color.FromArgb(231,237,241):Checked?pressed?Color.FromArgb(15,71,66):hover?Color.FromArgb(40,122,111):Color.FromArgb(26,94,87):pressed?Color.FromArgb(187,202,213):hover?Color.FromArgb(204,214,222):Color.FromArgb(223,228,232);using(var b=new SolidBrush(track))e.Graphics.FillPath(b,p);if(Focused)using(var pen=new Pen(Color.FromArgb(45,83,115),2*s))e.Graphics.DrawPath(pen,p);}int d=h-(int)(6*s);using(var b=new SolidBrush(Color.White))e.Graphics.FillEllipse(b,Checked?Width-inset-d-3*s:inset+3*s,inset+3*s,d,d);DuoFocus.Draw(e.Graphics,this);}
}
internal sealed class DuoCheckBox:CheckBox {
 public DuoCheckBox(){SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);Cursor=Cursors.Hand;}
 protected override void OnPaint(PaintEventArgs e){if(!DuoBackdrop.PaintBehind(this,e.Graphics))e.Graphics.Clear(Parent.BackColor.A<255?DuoPalette.Card:Parent.BackColor);float s=e.Graphics.DpiX/96F;var r=new Rectangle((int)(3*s),(Height-(int)(14*s))/2,(int)(14*s),(int)(14*s));using(var b=new SolidBrush(Checked?Color.FromArgb(54,86,116):Color.White))e.Graphics.FillRectangle(b,r);using(var p=new Pen(Color.FromArgb(83,117,150),Focused?2F:1F))e.Graphics.DrawRectangle(p,r);if(Checked)TextRenderer.DrawText(e.Graphics,"✓",Font,r,Color.White,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);TextRenderer.DrawText(e.Graphics,Text,Font,new Rectangle((int)(22*s),0,Width-(int)(22*s),Height),ForeColor,TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);DuoFocus.Draw(e.Graphics,this);}
}
internal sealed class DuoEye:Button {
 readonly Image eye,pupil;readonly float scale;
 public DuoEye(string root,float dpi){scale=dpi;eye=Image.FromFile(System.IO.Path.Combine(root,"assets","ip-eye.png"));pupil=Image.FromFile(System.IO.Path.Combine(root,"assets","ip-pupil.png"));AccessibleName="显示或隐藏 IP";FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;Cursor=Cursors.Hand;}
 protected override void OnPaint(PaintEventArgs e){e.Graphics.Clear(Parent.BackColor);float x=(Width-18*scale)/2,y=(Height-11*scale)/2;e.Graphics.DrawImage(eye,x,y,18*scale,11*scale);e.Graphics.DrawImage(pupil,x+6.5F*scale,y+3*scale,5*scale,5*scale);DuoFocus.Draw(e.Graphics,this);}
 protected override void Dispose(bool disposing){if(disposing){eye.Dispose();pupil.Dispose();}base.Dispose(disposing);}
}
