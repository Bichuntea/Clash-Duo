using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// Captures only this application's managed control tree using WM_PRINT. There is
// no screen/DC capture, desktop sampling, layered window or TransparencyKey.
internal static class DuoBackdrop {
 [ThreadStatic] public static Control Excluded;
 [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr window,int msg,IntPtr wParam,IntPtr lParam);
 [DllImport("gdi32.dll")] static extern int SaveDC(IntPtr dc);
 [DllImport("gdi32.dll")] static extern bool RestoreDC(IntPtr dc,int saved);
 [DllImport("gdi32.dll")] static extern bool SetViewportOrgEx(IntPtr dc,int x,int y,IntPtr old);
 [DllImport("gdi32.dll")] static extern int IntersectClipRect(IntPtr dc,int left,int top,int right,int bottom);
 public static bool MaterialEnabled=true;public static int OwnedRefreshTimers=0;
 public static bool Available{get{return MaterialEnabled&&!SystemInformation.HighContrast;}}
 public static Bitmap Capture(Control owner,Control exclude){
   if(owner.Width<1||owner.Height<1)throw new InvalidOperationException("Empty application client");
   var result=new Bitmap(owner.ClientSize.Width,owner.ClientSize.Height,PixelFormat.Format32bppArgb);
   using(var g=owner.CreateGraphics())result.SetResolution(g.DpiX,g.DpiY);
   var previous=Excluded;Excluded=exclude;
   try{using(var g=Graphics.FromImage(result)){g.Clear(owner.BackColor);IntPtr dc=g.GetHdc();try{Print(owner,owner,exclude,dc,new Rectangle(Point.Empty,owner.ClientSize));}finally{g.ReleaseHdc(dc);}}return result;}
   catch{result.Dispose();throw;}finally{Excluded=previous;}
 }
 static void Print(Control owner,Control control,Control exclude,IntPtr dc,Rectangle inheritedClip){
   if(control==exclude||!control.Visible||control.IsDisposed)return;
   Point origin=owner.PointToClient(control.PointToScreen(Point.Empty));var box=new Rectangle(origin,control.ClientSize);var clip=Rectangle.Intersect(inheritedClip,box);if(clip.IsEmpty)return;
   int saved=SaveDC(dc);try{SetViewportOrgEx(dc,origin.X,origin.Y,IntPtr.Zero);IntersectClipRect(dc,clip.Left-origin.X,clip.Top-origin.Y,clip.Right-origin.X,clip.Bottom-origin.Y);
     SendMessage(control.Handle,0x0317,dc,(IntPtr)(0x04|0x08));
   }finally{RestoreDC(dc,saved);}
   foreach(Control child in control.Controls.Cast<Control>().Reverse())Print(owner,child,exclude,dc,clip);
 }
 public static Bitmap Frost(Bitmap source,Rectangle rectangle,float logicalBlur,float dpi,float whiteOpacity){
   int factor=3,width=Math.Max(1,rectangle.Width/factor),height=Math.Max(1,rectangle.Height/factor);
   using(var small=new Bitmap(width,height,PixelFormat.Format32bppArgb)){
     using(var g=Graphics.FromImage(small)){g.Clear(Color.FromArgb(237,243,247));g.InterpolationMode=InterpolationMode.HighQualityBicubic;g.DrawImage(source,new Rectangle(0,0,width,height),rectangle,GraphicsUnit.Pixel);}
     double sigma=Math.Max(1,logicalBlur*dpi/96F/factor/2);int radius=Math.Min(24,(int)Math.Ceiling(sigma*2.5));double[] kernel=new double[2*radius+1];double total=0;for(int i=-radius;i<=radius;i++){kernel[i+radius]=Math.Exp(-i*i/(2*sigma*sigma));total+=kernel[i+radius];}for(int i=0;i<kernel.Length;i++)kernel[i]/=total;
     var data=small.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadWrite,PixelFormat.Format32bppArgb);try{int stride=data.Stride;byte[] input=new byte[stride*height],middle=new byte[input.Length],output=new byte[input.Length];Marshal.Copy(data.Scan0,input,0,input.Length);
       for(int y=0;y<height;y++)for(int x=0;x<width;x++){int at=y*stride+x*4;for(int c=0;c<3;c++){double v=0;for(int k=-radius;k<=radius;k++)v+=input[y*stride+Math.Min(width-1,Math.Max(0,x+k))*4+c]*kernel[k+radius];middle[at+c]=(byte)Math.Round(v);}middle[at+3]=255;}
       for(int y=0;y<height;y++)for(int x=0;x<width;x++){int at=y*stride+x*4;for(int c=0;c<3;c++){double v=0;for(int k=-radius;k<=radius;k++)v+=middle[Math.Min(height-1,Math.Max(0,y+k))*stride+x*4+c]*kernel[k+radius];output[at+c]=(byte)Math.Round(v);}output[at+3]=255;}Marshal.Copy(output,0,data.Scan0,output.Length);
     }finally{small.UnlockBits(data);}
     var result=new Bitmap(rectangle.Width,rectangle.Height,PixelFormat.Format32bppArgb);result.SetResolution(dpi,dpi);using(var g=Graphics.FromImage(result)){g.InterpolationMode=InterpolationMode.HighQualityBicubic;g.DrawImage(small,new Rectangle(0,0,result.Width,result.Height));using(var tint=new SolidBrush(Color.FromArgb((int)(255*whiteOpacity),255,255,255)))g.FillRectangle(tint,0,0,result.Width,result.Height);}return result;
   }
 }
 public static bool PaintBehind(Control control,Graphics graphics){
   Control ancestor=control.Parent;while(ancestor!=null){Bitmap image=null;var card=ancestor as DuoCard;if(card!=null)image=card.Backdrop;var window=ancestor as DuoWindow;if(window!=null)image=window.Backdrop;if(image!=null){Point p=ancestor.PointToClient(control.PointToScreen(Point.Empty));graphics.DrawImage(image,new Rectangle(Point.Empty,control.Size),new Rectangle(p,control.Size),GraphicsUnit.Pixel);return true;}ancestor=ancestor.Parent;}return false;
 }
}
internal sealed class DuoScrim:Control {
 Bitmap image;
 public DuoScrim(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);TabStop=false;}
 public void SetImage(Bitmap value){var old=image;image=value;if(old!=null)old.Dispose();Invalidate();}
 protected override void OnPaint(PaintEventArgs e){if(image!=null)e.Graphics.DrawImageUnscaled(image,0,0);using(var b=new SolidBrush(Color.FromArgb(41,36,51,61)))e.Graphics.FillRectangle(b,ClientRectangle);}
 protected override void Dispose(bool disposing){if(disposing&&image!=null){image.Dispose();image=null;}base.Dispose(disposing);}
}
internal sealed class DuoModalFrost:IDisposable {
 readonly DuoWindow owner,dialog;readonly DuoScrim scrim;bool disposed;
 public int Frames;public string Status="Flat fallback";
 public DuoModalFrost(DuoWindow owner,DuoWindow dialog){this.owner=owner;this.dialog=dialog;float scale;using(var g=owner.CreateGraphics())scale=g.DpiX/96F;dialog.Size=new Size(Math.Min(dialog.Width,owner.ClientSize.Width-(int)(32*scale)),Math.Min(dialog.Height,owner.ClientSize.Height-(int)(32*scale)));using(var shape=DuoCard.Shape(dialog.ClientRectangle,(int)(16*scale))){var previous=dialog.Region;dialog.Region=new Region(shape);if(previous!=null)previous.Dispose();}dialog.StartPosition=FormStartPosition.Manual;dialog.Location=owner.PointToScreen(new Point((owner.ClientSize.Width-dialog.Width)/2,(owner.ClientSize.Height-dialog.Height)/2));scrim=new DuoScrim{Bounds=owner.ClientRectangle,BackColor=owner.BackColor};owner.Controls.Add(scrim);scrim.BringToFront();Refresh();dialog.Resize+=ResizeDialog;dialog.ResizeEnd+=EndResize;}
 void EndResize(object sender,EventArgs args){Refresh();}
 void ResizeDialog(object sender,EventArgs args){if(disposed||dialog.IsDisposed)return;float scale;using(var g=dialog.CreateGraphics())scale=g.DpiX/96F;using(var shape=DuoCard.Shape(dialog.ClientRectangle,(int)(16*scale))){var previous=dialog.Region;dialog.Region=new Region(shape);if(previous!=null)previous.Dispose();}dialog.Invalidate(true);}
 public void Refresh(){if(disposed||owner.IsDisposed||dialog.IsDisposed)return;if(!DuoBackdrop.Available){dialog.SetBackdrop(null);scrim.SetImage(null);scrim.Visible=false;Status="Accessibility/policy flat fallback";return;}try{using(var source=DuoBackdrop.Capture(owner,scrim)){var origin=owner.PointToClient(dialog.Location);var image=DuoBackdrop.Frost(source,new Rectangle(origin,dialog.ClientSize),32,source.HorizontalResolution,.90F);dialog.SetBackdrop(image);scrim.SetImage((Bitmap)source.Clone());scrim.Bounds=owner.ClientRectangle;scrim.Visible=true;}Frames++;Status="Live application content blur";}catch{dialog.SetBackdrop(null);scrim.SetImage(null);scrim.Visible=false;Status="Capture failure flat fallback";}}
 public void Dispose(){if(disposed)return;disposed=true;dialog.Resize-=ResizeDialog;dialog.ResizeEnd-=EndResize;if(!dialog.IsDisposed)dialog.SetBackdrop(null);if(!owner.IsDisposed)owner.Controls.Remove(scrim);scrim.Dispose();}
}
