using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
internal sealed partial class ProductWindow {
 void BuildSubscriptions(){
  var columns=new List<DuoCard>();
  for(int side=0;side<(Chain?2:1);side++){
   int role=side;
   var card=Card(Chain?(side==0?"加速订阅":"落地订阅"):"订阅列表");columns.Add(card);
   var add=ButtonAt(card,"＋ 添加",0,0,92,27,()=>AddSubscription(role),true);add.Tag="add";
   var entries=List(Get(state,"items")).Select(M).Where(item=>S(item,"role")== (role==0?"front":"back")).ToArray();
   foreach(var item in entries)BuildSubscriptionRow(card,role,item);
   if(entries.Length==0)TextAt(card,"暂无订阅。添加链接、节点或 YAML 文件。",14,52,290,48);
  }
  layoutPage=()=>LayoutSubscriptionGrid(columns);
 }
 void BuildSubscriptionRow(DuoCard card,int role,Dictionary<string,object> item){
  string id=S(item,"id");
  bool selected=id==S(state,role==0?"selectedFrontId":"selectedBackId");
  var row=new DuoCard{Header=false,BackColor=role==1?Color.FromArgb(243,240,248):Color.FromArgb(235,246,245),Tag="subscription"};
  card.Controls.Add(row);
  var label=TextAt(row,S(item,"label"),0,0,200,24,14,true);label.Tag="label";UiText.Preserve(label);
  var origin=TextAt(row,T(S(item,"origin"))+" · "+List(Get(item,"nodes")).Count()+(English?" nodes":" 个节点"),0,0,200,20,11);
  origin.Tag="origin";origin.ForeColor=Secondary;UiText.Preserve(origin);
  var usage=Get(item,"usage");
  double used=Number(usage,"upload")+Number(usage,"download"),total=Number(usage,"total");
  TextAt(row,"流量用量："+(usage==null?"—":Bytes(used)+" / "+Bytes(total)),0,0,200,20,11).Tag="usage";
  if(total>0){
   var bar=new DuoUsageBar(Math.Max(0,Math.Min(1,used/total)));bar.Tag="bar";row.Controls.Add(bar);
  }
  TextAt(row,"到期："+Expiry(usage),0,0,200,20,11).Tag="expiry";
  string updated=S(item,"updatedAt");
  DateTime date;
  TextAt(row,"更新："+(DateTime.TryParse(updated,out date)?date.ToLocalTime().ToString("MM-dd HH:mm"):"—"),0,0,200,20,11).Tag="updated";
  if(selected){
   var active=TextAt(row,"使用中",0,0,80,24,11,true);active.ForeColor=Color.FromArgb(21,95,84);active.Tag="select";
  }else{
   ButtonAt(row,"设为当前",0,0,80,24,()=>SelectSubscription(item)).Tag="select";
  }
  ButtonAt(row,"刷新",0,0,58,27,()=>Run(async()=>{await Api("/item/refresh",new{id});await Refresh();Render();})).Tag="refresh";
  var remove=ButtonAt(row,"移除",0,0,58,27,()=>{
   if(MessageBox.Show(this,T("移除此订阅？本地已选节点将同时取消。"),"Clash Duo",MessageBoxButtons.OKCancel)==DialogResult.OK)
    Run(async()=>{await Api("/item/remove",new{id});await Refresh();Render();});
  });
  remove.Tag="remove";remove.ForeColor=Color.FromArgb(145,60,52);remove.Quiet=true;
  if(S(item,"error")!=""){
   var error=TextAt(row,S(item,"error"),0,0,230,26,11);error.ForeColor=Color.FromArgb(152,56,62);error.Tag="error";
  }
 }
 void LayoutSubscriptionGrid(List<DuoCard> columns){
  int margin=TwoColumns?20:14,w=(int)Math.Round(surface.Width/scale)-2*margin;
  bool split=Chain&&TwoColumns;
  int cw=split?(w-12)/2:w,y=4,max=0;
  for(int group=0;group<columns.Count;group++){
   var card=columns[group];
   int rowWidth=cw-28,next=46;
   foreach(Control child in card.Controls){
    string tag=Convert.ToString(child.Tag);
    if(tag=="add"){Bounds(child,cw-104,4,92,26);continue;}
    if(tag!="subscription"){Bounds(child,14,48,cw-28,48);continue;}
    var fields=child.Controls.Cast<Control>().ToDictionary(c=>Convert.ToString(c.Tag));
    int height=LayoutSubscriptionRow(fields,rowWidth);
    Bounds(child,14,next,rowWidth,height);next+=height+10;
   }
   int cardHeight=Math.Max(108,next+4);
   Bounds(card,margin+(split?group*(cw+12):0),split?4:y,cw,cardHeight);
   if(!split)y+=cardHeight+12;
   max=Math.Max(max,cardHeight);
  }
  surface.Height=P(split?max+16:y);
 }
 int LayoutSubscriptionRow(Dictionary<string,Control> fields,int w){
  bool inline=!Chain&&w>=545;
  int headWidth=inline?(w-146)*55/100:w-24;
  int titleWidth=Math.Min(headWidth-90,(int)Math.Ceiling(TextRenderer.MeasureText(fields["label"].Text,fields["label"].Font).Width/scale)+4);
  Bounds(fields["label"],10,7,titleWidth,24);
  Bounds(fields["select"],Math.Max(12,titleWidth+15),7,80,24);
  Bounds(fields["origin"],10,30,headWidth,20);
  int usageX=inline?headWidth+10:10,usageY=inline?10:52;
  int usageWidth=inline?w-usageX-132:w-22;
  Bounds(fields["usage"],usageX,usageY,usageWidth,19);
  if(fields.ContainsKey("bar"))Bounds(fields["bar"],usageX,usageY+22,Math.Max(16,Math.Min(usageWidth-8,190)),5);
  int actionY=inline?12:Chain?110:53;
  Bounds(fields["refresh"],w-126,actionY,56,26);Bounds(fields["remove"],w-66,actionY,56,26);
  if(!Chain&&!inline){
   Bounds(fields["usage"],10,usageY,w-145,19);
   if(fields.ContainsKey("bar"))Bounds(fields["bar"],10,usageY+20,Math.Min(w-145,190),5);
  }
  int datesY=inline?55:79;
  Bounds(fields["updated"],10,datesY,150,19);Bounds(fields["expiry"],164,datesY,w-174,19);
  if(Chain){
   Bounds(fields["updated"],10,81,Math.Max(128,(w-28)/2),20);
   Bounds(fields["expiry"],Math.Max(146,w/2),81,w-Math.Max(146,w/2)-10,20);
  }
  int height=inline?82:Chain?146:106;
  if(fields.ContainsKey("error")){Bounds(fields["error"],10,height-3,w-20,25);height+=27;}
  return height;
 }

 void ClosePopup(){if(popup!=null){popup.Dispose();popup=null;}}
 public bool PreFilterMessage(ref Message message){if(message.Msg==0x0201&&popup!=null&&!popup.IsDisposed&&!popup.RectangleToScreen(popup.ClientRectangle).Contains(Cursor.Position)&&!selectors.Any(button=>button!=null&&!button.IsDisposed&&button.RectangleToScreen(button.ClientRectangle).Contains(Cursor.Position)))ClosePopup();return false;}
 void AddSubscription(int side){ClosePopup();bool showManual=false;using(var dialog=new DuoWindow{Text="添加订阅",AutoScaleMode=AutoScaleMode.None,Font=F(12),BackColor=Color.FromArgb(247,250,252),FormBorderStyle=FormBorderStyle.None,SupportsResize=true,StartPosition=FormStartPosition.CenterParent,Size=new Size(P(536),P(Chain?484:444)),MinimumSize=new Size(P(480),P(400)),MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false}){
   using(var shape=DuoCard.Shape(dialog.ClientRectangle,P(16)))dialog.Region=new Region(shape);
   var panel=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(P(22)),ColumnCount=1,RowCount=9,BackColor=Color.Transparent};dialog.Controls.Add(panel);int[] heights={36,Chain?36:0,28,0,30,28,48,26,42};for(int i=0;i<heights.Length;i++)panel.RowStyles.Add(new RowStyle(i==3?SizeType.Percent:SizeType.Absolute,i==3?100:P(heights[i])));var header=new Panel{Dock=DockStyle.Fill,BackColor=Color.Transparent};panel.Controls.Add(header,0,0);TextAt(header,"添加订阅",0,0,350,30,16).MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left)dialog.DragWindow();};var exit=ButtonAt(header,"",450,0,28,28,()=>dialog.Close());exit.WindowGlyph="close";exit.AccessibleName="关闭导入弹窗";header.Resize+=(s,e)=>exit.Left=Math.Max(0,header.ClientSize.Width-exit.Width);
   var roles=new FlowLayoutPanel{Dock=DockStyle.Fill,Visible=Chain,BackColor=Color.Transparent};panel.Controls.Add(roles,0,1);int role=side;for(int i=0;i<2;i++){int n=i;var b=new DuoButton{Text=i==0?"加速订阅":"落地订阅",Font=F(12),Width=P(112),Height=P(28),Selected=i==side};roles.Controls.Add(b);b.Click+=(s,e)=>{role=n;foreach(DuoButton other in roles.Controls){other.Selected=other==b;other.Invalidate();}};}
   panel.Controls.Add(new Label{Text="粘贴内容",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft},0,2);var input=new TextBox{Multiline=true,Dock=DockStyle.Fill,ScrollBars=ScrollBars.Vertical,AccessibleName="粘贴内容",BackColor=Color.FromArgb(252,253,254),BorderStyle=BorderStyle.FixedSingle};panel.Controls.Add(input,0,3);SendMessage(input.Handle,0x1501,(IntPtr)1,"粘贴订阅链接、节点链接或 YAML 内容");object options=new{downloadMode="direct",userAgent="default",customUserAgent=""};var helper=new Panel{Dock=DockStyle.Fill,BackColor=Color.Transparent};ButtonAt(helper,"下载选项 ▸",0,0,180,24,()=>{var edited=EditDownloadOptions(options);if(edited!=null)options=edited;});var manual=ButtonAt(helper,"手动填写 SOCKS5 / HTTP",250,0,220,24,()=>{showManual=true;dialog.Close();});helper.Resize+=(s,e)=>manual.Left=Math.Max(0,helper.ClientSize.Width-manual.Width);panel.Controls.Add(helper,0,4);
   var name=new TextBox{Dock=DockStyle.Fill,Font=F(12),AccessibleName="订阅名称（可选）"};SendMessage(name.Handle,0x1501,(IntPtr)1,T("名称（可选）"));panel.Controls.Add(name,0,5);var upload=new DuoButton{Text="选择或拖放本地 YAML 文件",Font=F(12),Dock=DockStyle.Fill,AllowDrop=true};panel.Controls.Add(upload,0,6);string selectedFile=null;Action addFileReady=()=>{};Action<string> load=path=>{input.Clear();selectedFile=path;upload.Text=Path.GetFileName(path);if(name.Text=="")name.Text=Path.GetFileName(path);};upload.Click+=(s,e)=>{using(var file=new OpenFileDialog{Filter="YAML|*.yaml;*.yml|所有文件|*.*"})if(file.ShowDialog(dialog)==DialogResult.OK){load(file.FileName);addFileReady();}};upload.DragEnter+=(s,e)=>e.Effect=e.Data.GetDataPresent(DataFormats.FileDrop)?DragDropEffects.Copy:DragDropEffects.None;upload.DragDrop+=(s,e)=>{var files=(string[])e.Data.GetData(DataFormats.FileDrop);if(files.Length>0){load(files[0]);addFileReady();}};var errorLabel=new Label{Dock=DockStyle.Fill,ForeColor=Color.FromArgb(164,57,65),AutoEllipsis=true};panel.Controls.Add(errorLabel,0,7);var actions=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft,BackColor=Color.Transparent};panel.Controls.Add(actions,0,8);var add=new DuoButton{Text="添加订阅",Font=F(12),Width=P(130),Height=P(32),Enabled=false,Primary=true};var cancel=new DuoButton{Text="取消",Font=F(12),Width=P(80),Height=P(32)};actions.Controls.Add(add);actions.Controls.Add(cancel);cancel.Click+=(s,e)=>dialog.Close();dialog.CancelButton=cancel;dialog.AcceptButton=add;addFileReady=()=>add.Enabled=true;input.TextChanged+=(s,e)=>{selectedFile=null;upload.Text="选择或拖放本地 YAML 文件";add.Enabled=!string.IsNullOrWhiteSpace(input.Text);};add.Click+=async(s,e)=>{add.Enabled=false;try{string target=role==1&&Chain?"back":"front";if(selectedFile!=null)await ImportYamlFile(selectedFile,target,name.Text);else await Api("/item/add",new{role=target,input=input.Text,label=name.Text,downloadOptions=options});dialog.DialogResult=DialogResult.OK;dialog.Close();await Refresh();Render();}catch(Exception error){errorLabel.Text=error.Message;tips.SetToolTip(errorLabel,error.Message);add.Enabled=true;}};ApplyLanguage(dialog);using(var frost=new DuoModalFrost(this,dialog)){dialog.ShowDialog(this);}
  }
  if(showManual)BeginInvoke((Action)(()=>ManualProxyDialog(side)));
 }
}
