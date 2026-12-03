using System.Linq;
using System;
using System.Drawing;
using System.Net;
using System.Threading.Tasks;
using System.Windows.Forms;
internal sealed partial class ProductWindow {
 void ManualProxyDialog(int side){
  bool saved=false;using(var dialog=NewDialog("手动代理",560,600)){
   var body=new Panel{AutoScroll=true,BackColor=Color.Transparent};dialog.Controls.Add(body);var nameLabel=TextAt(body,"代理名称",0,0,124,28);var name=new TextBox{Font=F(12),AccessibleName="代理名称",Name="ManualName"};body.Controls.Add(name);
   TextAt(body,"协议",0,44,124,28);var protocol=new DuoCombo{Font=F(12),DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="协议",Name="ManualProtocol"};protocol.Items.AddRange(new object[]{"SOCKS5","HTTP"});protocol.SelectedIndex=0;body.Controls.Add(protocol);
   TextAt(body,"地址（IP / 域名）",0,88,124,28);var host=new TextBox{Font=F(12),AccessibleName="地址（IP / 域名）",Name="ManualHost"};body.Controls.Add(host);
   TextAt(body,"端口",0,132,124,28);var portInput=new TextBox{Font=F(12),AccessibleName="端口",Name="ManualPort"};body.Controls.Add(portInput);
   TextAt(body,"用户名（可选）",0,176,124,28);var user=new TextBox{Font=F(12),AccessibleName="用户名（可选）",Name="ManualUsername"};body.Controls.Add(user);
   TextAt(body,"密码（可选）",0,220,124,28);var password=new TextBox{Font=F(12),UseSystemPasswordChar=true,AccessibleName="密码（可选）",Name="ManualPassword"};body.Controls.Add(password);
   var reveal=new DuoCheckBox{Text="显示密码",Font=F(12)};body.Controls.Add(reveal);reveal.CheckedChanged+=(s,e)=>password.UseSystemPasswordChar=!reveal.Checked;
   var note=TextAt(body,"必填地址和端口；无认证请用户名、密码都留空。",0,302,480,48,11);note.ForeColor=Secondary;
   var roles=new DuoCombo{Font=F(12),DropDownStyle=ComboBoxStyle.DropDownList,Visible=Chain};roles.Items.AddRange(new object[]{T("加速订阅"),T("落地订阅")});roles.SelectedIndex=side;body.Controls.Add(roles);
   var errorLabel=TextAt(dialog,"",24,500,500,42,11);errorLabel.ForeColor=Color.FromArgb(155,61,66);var back=ButtonAt(dialog,"返回粘贴",300,552,100,32,()=>{dialog.Close();BeginInvoke((Action)(()=>AddSubscription(side)));});var save=ButtonAt(dialog,"保存代理",414,552,120,32);save.Name="ManualSave";errorLabel.Name="ManualError";dialog.CancelButton=back;
   Action layout=()=>{int w=(int)(dialog.ClientSize.Width/scale),h=(int)(dialog.ClientSize.Height/scale);Bounds(body,24,56,w-48,h-156);Control[] inputs={name,protocol,host,portInput,user,password};for(int i=0;i<inputs.Length;i++)Bounds(inputs[i],132,i*44+2,Math.Max(120,w-204),28);Bounds(reveal,132,264,Math.Max(120,w-204),28);Bounds(note,0,302,w-66,48);Bounds(roles,132,354,Math.Max(120,w-204),28);body.AutoScrollMinSize=new Size(0,P(Chain?398:354));Bounds(errorLabel,24,h-92,w-48,42);Bounds(back,w-252,h-44,110,32);Bounds(save,w-132,h-44,108,32);};dialog.Resize+=(s,e)=>layout();layout();
   save.Click+=async(s,e)=>{int portValue;IPAddress address;string hostname=host.Text.Trim();string normalized=hostname.Trim('[',']');if((!IPAddress.TryParse(normalized,out address)&&Uri.CheckHostName(hostname)!=UriHostNameType.Dns)||hostname.Contains("/")||hostname.Contains("@")){errorLabel.Text=T("请输入有效代理 IP 或域名，不包含协议或路径。");return;}if(!int.TryParse(portInput.Text,out portValue)||portValue<1||portValue>65535){errorLabel.Text=T("端口必须为 1–65535。");return;}if(password.Text!=""&&user.Text==""){errorLabel.Text=T("填写密码时必须同时填写用户名；无认证请两项留空。");return;}save.Enabled=false;back.Enabled=false;bool submitting=true;FormClosingEventHandler preventClose=(sender,args)=>{if(submitting)args.Cancel=true;};dialog.FormClosing+=preventClose;try{await Api("/item/manual",new{role=Chain&&roles.SelectedIndex==1?"back":"front",name=name.Text,protocol=protocol.SelectedIndex==1?"http":"socks5",host=hostname,port=portValue,username=user.Text,password=password.Text});saved=true;submitting=false;dialog.DialogResult=DialogResult.OK;dialog.Close();}catch(Exception error){errorLabel.Text=T(error.Message);SetTip(errorLabel,T(error.Message));}finally{submitting=false;dialog.FormClosing-=preventClose;if(!save.IsDisposed)save.Enabled=true;if(!back.IsDisposed)back.Enabled=true;}};
   ApplyLanguage(dialog);ShowGlassDialog(dialog);
  }if(saved)Run(async()=>{await Refresh();QueueRender();});
 }
 string ExpectedIpScope(){return !B(state,"connected")?"local":S(state,"mode")=="direct"?"software-direct":"proxy";}
 long ipEpoch;bool ipRefreshQueued;string ipBusyFamily="";
 string IpIdentity(object value){return S(value,"connectionGeneration")+"|"+S(value,"sessionId")+"|"+B(value,"connected")+"|"+S(value,"mode")+"|"+S(value,"selectedFrontId")+"|"+S(value,"selectedBackId")+"|"+S(value,"frontName")+"|"+S(value,"backName");}
 async Task RefreshIp(){await RefreshIpFamily("");}
 async Task RefreshIpFamily(string family){
  if(ipBusy){
   if(ipBusyFamily!=""&&ipBusyFamily!=family)ipRefreshQueued=true;
   return;
  }
  ipBusy=true;ipBusyFamily=family;
  long epoch=ipEpoch;
  string scope=ExpectedIpScope();
  if(ip!=null&&S(ip,"scope")==scope)retainedIp=ip;
  if(retainedIp!=null&&S(retainedIp,"scope")!=scope)retainedIp=null;
  ip=null;ipError="检测中…";
  UpdateIp();PushDesign();
  bool stale=false;
  try{
   var result=await Api("/ip",new{family});
   stale=epoch!=ipEpoch||S(result,"scope")!=ExpectedIpScope()||
    S(result,"connectionGeneration")!=S(state,"connectionGeneration");
   if(!stale){
    var families=M(Get(result,"families"));
    if(families==null)throw new InvalidOperationException("出口查询返回的数据不完整。");
    var previous=M(Get(retainedIp,"families"));
    if(previous!=null){
     var combined=new System.Collections.Generic.Dictionary<string,object>();
     if(family!="")foreach(var pair in previous)combined[pair.Key]=pair.Value;
     foreach(var pair in families){
      var last=M(Get(previous,pair.Key));
      string status=S(pair.Value,"status");
      DateTimeOffset checkedAt;
      bool intermittent=status=="timeout"||status=="error"||S(pair.Value,"reason")=="other-family";
      if(intermittent&&S(last,"status")=="success"&&S(last,"ip")!=""&&
       DateTimeOffset.TryParse(S(last,"checkedAt"),out checkedAt)&&checkedAt>=DateTimeOffset.UtcNow.AddMinutes(-10)){
       var cached=new System.Collections.Generic.Dictionary<string,object>(last);
       cached["stale"]=true;
       combined[pair.Key]=cached;
      }else combined[pair.Key]=pair.Value;
     }
     result["families"]=combined;
    }
    ip=result;retainedIp=ip;ipError="";
   }
  }catch(DuoApiException error){stale=error.Code=="EXIT_STATE_CHANGED";ipError=error.Message;}
  catch(Exception error){ipError=error.Message;}
  if(stale){
   try{await Refresh();}catch{}
   ip=null;retainedIp=null;ipError="待刷新";ipRefreshQueued=true;
  }
  ipBusy=false;nextIp=DateTime.Now.AddMinutes(3);
  if(!IsDisposed&&!closing){
   UpdateIp();PushDesign();UpdateTrayMenuState();
   if(ipRefreshQueued){
    ipRefreshQueued=false;
    BeginInvoke((Action)(async()=>{if(!closing&&!IsDisposed)await RefreshIp();}));
   }
  }
 }

 Label[] exitAddresses=new Label[2],exitLocations=new Label[2],exitFamilies=new Label[2];
 DuoButton exitRefresh,exitDetails;DuoButton[] exitRetry=new DuoButton[2];
 DuoCard BuildExitCard(){
  var card=Card("出口 IP");
  card.BackColor=Color.FromArgb(240,249,248);
  exitRefresh=ButtonAt(card,"刷新",0,4,55,26,()=>Run(RefreshIp));
  exitDetails=ButtonAt(card,"归属详情",0,0,78,25,ShowExitDetails);exitDetails.Quiet=true;
  ipEye=new DuoEye(root,scale);card.Controls.Add(ipEye);
  ipEye.Click+=(s,e)=>{showIp=!showIp;UpdateIp();};
  ipScope=TextAt(card,"",0,0,120,24,10);ipScope.ForeColor=Secondary;UiText.Preserve(ipScope);
  for(int i=0;i<2;i++){
   int family=i;
   exitFamilies[i]=TextAt(card,i==0?"IPv4":"IPv6",0,0,44,25,11);exitFamilies[i].ForeColor=Secondary;
   exitAddresses[i]=TextAt(card,"—",0,0,120,25,14,true);UiText.Preserve(exitAddresses[i]);
   exitLocations[i]=TextAt(card,"—",0,0,70,25,10);exitLocations[i].TextAlign=ContentAlignment.MiddleRight;UiText.Preserve(exitLocations[i]);
   exitRetry[i]=ButtonAt(card,"↻",0,0,23,23,()=>Run(()=>RefreshIpFamily(family==0?"ipv4":"ipv6")));
   exitRetry[i].WindowGlyph="refresh";exitRetry[i].AccessibleName=(i==0?"IPv4":"IPv6")+" retry";
  }
  return card;
 }
 void LayoutExitCard(DuoCard card,int width){
  Bounds(exitRefresh,width-66,4,55,26);Bounds(ipEye,width-98,4,26,26);
  Bounds(exitDetails,width-88,104,78,24);Bounds(ipScope,12,103,width-102,26);
  for(int i=0;i<2;i++){
   int y=42+i*28,locationWidth=width>=250?74:55;
   Bounds(exitFamilies[i],12,y,38,24);
   bool retry=exitRetry[i].Visible;
   int addressWidth=width-64-(retry?24:locationWidth);
   if(showIp&&i==1)addressWidth=width-64-(retry?24:0);
   Bounds(exitAddresses[i],51,y,addressWidth,24);
   Bounds(exitLocations[i],width-12-locationWidth,y,locationWidth,24);
   Bounds(exitRetry[i],width-35,y,23,23);
  }
 }
 string ExitStatus(object family){
  if(B(family,"stale"))return T("上次结果");
  if(S(family,"reason")=="no-ipv6-address")return T("无 IPv6 地址");
  string result=S(family,"status");
  return T(result=="success"?"成功":result=="timeout"?"超时":result=="no-ipv6"?"无 IPv6 路由":result=="not-observed"?"出口暂未确认":result=="error"?"检测失败，请重试":"尚未检测");
 }
 void UpdateIp(){
  if(exitAddresses[0]==null||exitAddresses[0].IsDisposed)return;
  string expected=ExpectedIpScope();
  if(ip!=null&&S(ip,"scope")!=expected){ip=null;nextIp=DateTime.MinValue;ipError="待刷新";}
  if(retainedIp!=null&&S(retainedIp,"scope")!=expected)retainedIp=null;
  var display=ip??retainedIp;
  string updated="";
  for(int i=0;i<2;i++){
   string key=i==0?"ipv4":"ipv6";
   var family=Get(Get(display,"families"),key);
   bool success=S(family,"status")=="success",testing=ipBusy&&(ipBusyFamily==""||ipBusyFamily==key);
   string address=S(family,"ip"),country=S(family,"country"),city=S(family,"city");
   string checkedAt=S(family,"checkedAt");if(string.CompareOrdinal(checkedAt,updated)>0)updated=checkedAt;
   string masked=i==0&&address.LastIndexOf('.')>0?address.Substring(0,address.LastIndexOf('.')+1)+"••":"•••• : ••••";
   string value=success?(showIp?address:masked):testing?T("检测中…"):ExitStatus(family);
   SetText(exitAddresses[i],value);SetTip(exitAddresses[i],B(family,"stale")?T("上次结果")+" · "+DateText(checkedAt):
    success&&!showIp?T("IP 已隐藏"):value+"\n"+T(S(family,"message")));
   string location=string.Join(" · ",new[]{country,city}.Where(part=>part!=""));
   SetText(exitLocations[i],location==""?"—":location);SetTip(exitLocations[i],location);
   exitLocations[i].Visible=success&&!(i==1&&showIp);
   exitRetry[i].Visible=family!=null&&!success&&!testing;
   exitRetry[i].Enabled=!ipBusy;
  }
  ipEye.Visible=display!=null;
  string source=expected=="local"?"本地网络":expected=="software-direct"?"软件直连出口":"当前代理路径";
  DateTime checkedTime;
  string caption=T(source)+(DateTime.TryParse(updated,out checkedTime)?" · "+checkedTime.ToLocalTime().ToString("HH:mm"):"");
  SetText(ipScope,caption);SetTip(ipScope,T(source)+" · "+DateText(updated)+(ipError==""?"":"\n"+T(ipError)));
  var card=(DuoCard)ipScope.Parent;LayoutExitCard(card,(int)Math.Round(card.Width/scale));
 }
 void ShowExitDetails(){
  using(var dialog=NewDialog("归属详情",480,435)){
   var detail=new TextBox{Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,Font=F(12)};
   dialog.Controls.Add(detail);
   Action layout=()=>detail.SetBounds(P(18),P(55),dialog.ClientSize.Width-P(36),dialog.ClientSize.Height-P(72));
   dialog.Resize+=(s,e)=>layout();layout();
   var display=ip??retainedIp;
   var lines=new System.Collections.Generic.List<string>();
   foreach(string key in new[]{"ipv4","ipv6"}){
    var value=Get(Get(display,"families"),key);
    lines.Add(key.ToUpperInvariant()+" · "+ExitStatus(value));
    if(value!=null){
     var fields=M(Get(value,"providerDetails"));
     if(fields!=null)foreach(var field in fields){
      string name=field.Key.Replace("-","").Replace("_","");
      if(name.Equals("userAgent",StringComparison.OrdinalIgnoreCase))continue;
      lines.Add(field.Key+"  "+(field.Value is string?(string)field.Value:json.Serialize(field.Value)));
     }
     lines.Add(T("检测时间 ")+DateText(S(value,"checkedAt")));
     if(S(value,"message")!="")lines.Add(T(S(value,"message")));
    }
    lines.Add("");
   }
   detail.Lines=lines.ToArray();ShowGlassDialog(dialog);
  }
 }

}
