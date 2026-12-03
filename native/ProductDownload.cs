using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
internal sealed partial class ProductWindow {
 async void FinishProbe(string id){try{await Api("/checks/finish",new{operationId=id});}catch{}}
 object EditDownloadOptions(object saved){saved=json.DeserializeObject(json.Serialize(saved));using(var dialog=new DuoWindow{Text=T("下载选项"),Size=new Size(P(510),P(388)),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.None,MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false,BackColor=Color.FromArgb(247,250,252),Font=F(12)}){
  using(var shape=DuoCard.Shape(dialog.ClientRectangle,P(16)))dialog.Region=new Region(shape);
  TextAt(dialog,T("下载选项"),20,12,400,30,16).MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left)dialog.DragWindow();};var close=ButtonAt(dialog,"",462,12,28,28,()=>dialog.Close());close.WindowGlyph="close";close.AccessibleName=T("关闭");
  TextAt(dialog,T("下载方式"),20,60,450,22);var mode=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Left=P(20),Top=P(88),Width=P(450)};mode.Items.AddRange(new object[]{T("直连"),T("系统代理"),T("本软件代理（遵循当前路由）")});dialog.Controls.Add(mode);string current=S(saved,"downloadMode");mode.SelectedIndex=current=="system"?1:current=="software"?2:0;
  TextAt(dialog,T("客户端标识 (User-Agent)"),20,128,450,22);var ua=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Left=P(20),Top=P(156),Width=P(450)};ua.Items.AddRange(new object[]{T("默认 (clash.meta)"),T("自定义")});dialog.Controls.Add(ua);ua.SelectedIndex=S(saved,"userAgent")=="custom"?1:0;
  var custom=new TextBox{Left=P(20),Top=P(192),Width=P(450),MaxLength=256,Text=S(saved,"customUserAgent"),Enabled=ua.SelectedIndex==1};dialog.Controls.Add(custom);ua.SelectedIndexChanged+=(s,e)=>custom.Enabled=ua.SelectedIndex==1;
  var hint=TextAt(dialog,T("仅此订阅保存；保存后手动刷新。未连接时无法使用本软件代理。"),20,230,450,44,11);var error=TextAt(dialog,"",20,274,240,38,10);error.ForeColor=Color.Maroon;object result=null;
  var ok=ButtonAt(dialog,"保存",374,294,96,32,()=>{if(ua.SelectedIndex==1&&string.IsNullOrWhiteSpace(custom.Text)){error.Text=T("请输入客户端标识。");return;}if(mode.SelectedIndex==2&&!B(state,"connected")){error.Text=T("本软件代理未连接。");return;}result=new{downloadMode=mode.SelectedIndex==1?"system":mode.SelectedIndex==2?"software":"direct",userAgent=ua.SelectedIndex==1?"custom":"default",customUserAgent=custom.Text};dialog.DialogResult=DialogResult.OK;dialog.Close();});var cancel=ButtonAt(dialog,"取消",274,294,90,32,()=>dialog.Close());dialog.CancelButton=cancel;Action availability=()=>{bool unavailable=mode.SelectedIndex==2&&!B(state,"connected");ok.Enabled=!unavailable;error.Text=unavailable?T("本软件代理未连接。"):"";};mode.SelectedIndexChanged+=(s,e)=>availability();availability();dialog.AcceptButton=ok;ApplyLanguage(dialog);using(var frost=new DuoModalFrost(this,dialog)){dialog.ShowDialog(this);}return result;
 }}
}
