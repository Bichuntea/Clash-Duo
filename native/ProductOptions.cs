using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Security.Principal;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
internal sealed class DuoApiException:Exception{public readonly string Code;public DuoApiException(string message,string code):base(message){Code=code;}}
internal sealed partial class ProductWindow {
 bool rendering,renderQueued;
 void QueueRender(){if(renderQueued||IsDisposed||closing)return;renderQueued=true;BeginInvoke((Action)(()=>{renderQueued=false;if(!IsDisposed&&!closing)Render();}));}
 bool English{get{return S(Get(state,"preferences"),"language")=="en";}}
 System.Collections.Generic.IEnumerable<Control> WalkControls(Control parent){foreach(Control c in parent.Controls){yield return c;foreach(Control child in WalkControls(c))yield return child;}}
 string T(string value){return UiText.T(value,English);}
 void ApplyLanguage(Control parent=null){string language=English?"en":"zh-CN";if(parent==null&&!languageDirty&&appliedLanguage==language)return;if(parent==null){appliedLanguage=language;languageDirty=false;}DuoScrollTheme.Install(parent??this);UiText.Apply(parent??this,English);if(tray!=null)UiText.ApplyMenu(tray.ContextMenuStrip,English);}
 DuoButton noticeClose,noticeDetails;string lastNotice="",activeOperation="";bool cancelMeasurement,exitRequested,sessionEnding;FormWindowState lastVisibleState=FormWindowState.Normal;
 Label ipScope;Dictionary<string,object> retainedIp;
 readonly Dictionary<Control,string> delayDetails=new Dictionary<Control,string>();
 bool IsAdministrator(){return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);}
 async Task SavePreferences(object payload){var result=await Api("/preferences",payload);await Refresh();QueueRender();if(B(result,"reconnectRequired"))Notify("网络设置已变更，请重新连接",true);}
 bool tunComponentInstalled;Label tunComponentStatus;DuoButton tunInstallButton;
 async Task LoadTunComponent(Label label,DuoButton button){try{var component=await Api("/tun/status",new{});if(label.IsDisposed)return;tunComponentInstalled=B(component,"installed");label.Text=T(B(component,"installed")?"TUN 组件已安装":"TUN 组件未安装");button.Text=T(tunComponentInstalled?"卸载 TUN 组件":"安装 TUN 组件");button.Enabled=true;}catch{if(!label.IsDisposed)label.Text=T("无法读取组件状态");}}
 async Task<bool> EnsureTunInstalled(){var installed=await Api("/tun/status",new{});if(B(installed,"installed"))return true;using(var dialog=NewDialog("安装 TUN 组件",540,310)){TextAt(dialog,"首次安装受限 TUN 服务需要 Windows UAC。主界面始终保持普通权限；取消不改变连接或设置。安装完成后开关无需再次提权。",24,60,492,148,12);var cancel=ButtonAt(dialog,"取消",290,254,90,32,()=>dialog.Close());var install=ButtonAt(dialog,"安装 TUN 组件",390,254,126,32,()=>{dialog.DialogResult=DialogResult.OK;dialog.Close();});dialog.CancelButton=cancel;ApplyLanguage(dialog);if(ShowGlassDialog(dialog)!=DialogResult.OK)return false;}if(tunComponentStatus!=null&&!tunComponentStatus.IsDisposed)tunComponentStatus.Text=T("正在安装 TUN 组件…");try{await Api("/tun/install",new{});tunComponentInstalled=true;if(tunComponentStatus!=null&&!tunComponentStatus.IsDisposed){tunComponentStatus.Text=T("TUN 组件已安装");tunInstallButton.Text=T("卸载 TUN 组件");}return true;}catch{if(tunComponentStatus!=null&&!tunComponentStatus.IsDisposed)tunComponentStatus.Text=T("安装未完成，原设置与连接不变");throw;}}
 async Task RemoveTunComponent(){
  if(B(state,"connected")&&S(Get(state,"preferences"),"network")=="tun")
   throw new InvalidOperationException("请先断开虚拟网卡连接，再卸载 TUN 组件。");
  using(var dialog=NewDialog("卸载 TUN 组件",460,250)){
   TextAt(dialog,"卸载后接管方式切回系统代理，订阅和节点设置会保留。Windows 会要求管理员确认。",24,57,410,64,12);
   var cancel=ButtonAt(dialog,"取消",238,196,80,30,()=>dialog.Close());
   ButtonAt(dialog,"卸载",330,196,100,30,()=>{dialog.DialogResult=DialogResult.OK;dialog.Close();});
   dialog.CancelButton=cancel;
   if(ShowGlassDialog(dialog)!=DialogResult.OK)return;
  }
  var removed=await Api("/tun/uninstall",new{});
  tunComponentInstalled=false;
  await Refresh();
  QueueRender();
  if(B(removed,"filesRemaining"))Notify("TUN 服务已卸载，部分组件文件未能清理。",true);
 }
 void SelectNetwork(string network){Run(async()=>{if(network=="tun"&&!await EnsureTunInstalled())return;await SavePreferences(new{network});});}
 DuoWindow NewDialog(string title,int width,int height){var dialog=new DuoWindow{Text=T(title),Font=F(12),AutoScaleMode=AutoScaleMode.None,SupportsResize=true,ShowInTaskbar=false,StartPosition=FormStartPosition.CenterParent,Size=new Size(P(width),P(height)),MinimumSize=new Size(P(Math.Min(width,440)),P(Math.Min(height,250)))};var headingLabel=TextAt(dialog,title,24,14,width-70,30,16);headingLabel.MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left)dialog.DragWindow();};var closeDialog=ButtonAt(dialog,"",width-40,12,28,28,()=>dialog.Close());closeDialog.WindowGlyph="close";closeDialog.AccessibleName="关闭";dialog.Resize+=(s,e)=>closeDialog.Left=dialog.ClientSize.Width-closeDialog.Width-P(12);return dialog;}
 DialogResult ShowGlassDialog(DuoWindow dialog){ApplyLanguage(dialog);using(var frost=new DuoModalFrost(this,dialog))return dialog.ShowDialog(this);}
 void EditTextSetting(string title,string initial,Func<string,Task> save,bool multiline,string note=""){
   using(var dialog=NewDialog(title,580,multiline?510:300)){var info=TextAt(dialog,note,24,50,532,multiline?68:52,11);info.ForeColor=Secondary;var input=new TextBox{Name="SettingText",Text=initial,Font=F(12),Multiline=multiline,ScrollBars=multiline?ScrollBars.Vertical:ScrollBars.None,BorderStyle=BorderStyle.FixedSingle};dialog.Controls.Add(input);var errorLabel=TextAt(dialog,"",24,0,532,42,11);errorLabel.ForeColor=Color.FromArgb(160,55,60);var cancel=ButtonAt(dialog,"取消",336,0,90,32,()=>dialog.Close());var commit=ButtonAt(dialog,"保存",438,0,112,32);commit.Name="SettingSave";errorLabel.Name="SettingError";dialog.CancelButton=cancel;
    Action layout=()=>{int w=(int)(dialog.ClientSize.Width/scale),h=(int)(dialog.ClientSize.Height/scale);Bounds(info,24,50,w-48,multiline?68:52);Bounds(input,24,multiline?126:112,w-48,multiline?h-220:28);Bounds(errorLabel,24,h-86,w-48,42);Bounds(cancel,w-240,h-42,90,32);Bounds(commit,w-138,h-42,112,32);};dialog.Resize+=(s,e)=>layout();layout();commit.Click+=async(s,e)=>{commit.Enabled=false;try{await save(input.Text);dialog.DialogResult=DialogResult.OK;dialog.Close();}catch(Exception error){errorLabel.Text=T(error.Message);}finally{if(!commit.IsDisposed)commit.Enabled=true;}};ShowGlassDialog(dialog);
   }
 }
 void EditDns(bool enable){EditTextSetting("DNS 覆写配置",S(Get(state,"preferences"),"dnsYaml"),async text=>await SavePreferences(new{dnsYaml=text,dnsOverride=enable}),true,"关闭沿用订阅 DNS；开启按 DNS 键合并，列表替换。IPv6 由独立开关控制，不允许监听/控制端口。");}
 void EditUpdateSource(){EditTextSetting("软件更新源",S(Get(state,"preferences"),"updateManifestUrl"),async text=>await SavePreferences(new{updateManifestUrl=text.Trim()}),false,"可信 HTTPS manifest URL");}
 async Task CheckVersion(string kind,Label label,DuoButton button,Action changed=null){label.Text=T("检查中…");button.Enabled=false;try{var result=await Api("/updates/check",new{kind});label.Text=UpdateSummary(result);tips.SetToolTip(label,label.Text);await Refresh();if(changed!=null)changed();}catch(Exception error){if(!label.IsDisposed)label.Text=T("检查失败")+" · "+T(error.Message)+"\n"+DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");throw;}finally{if(!button.IsDisposed)button.Enabled=true;}}
 string UpdateSummary(object value,string kind=""){if(value==null)return "v"+(kind=="core"?"1.19.33":Version)+" · "+T("未检查");string current=S(value,"currentVersion"),remote=S(value,"remoteVersion"),result=S(value,"result");string statusText=result=="update-available"?T("发现新版本"):result=="installed"?T("更新完成"):result=="up-to-date"?T("已是最新"):result=="source-not-configured"?T("尚未配置更新源"):T("检查失败");return "v"+current+" → "+(remote==""?"—":"v"+remote.TrimStart('v','V'))+" · "+statusText+"\n"+T(S(value,"message"))+"\n"+DateText(S(value,"checkedAt"));}
 void BuildSettings(){
  var system=Card("接管与启动");var proxyLabel=TextAt(system,"启用系统代理",14,48,230,22,14);SetTip(proxyLabel,T("让遵循系统代理的应用使用当前连接"));proxy=new DuoSwitch("系统代理开关");system.Controls.Add(proxy);proxy.Click+=(s,e)=>Run(async()=>{await Api("/proxy",new{enabled=!proxy.Checked,overrideProxy=true});await Refresh();});
  var bootLabel=TextAt(system,"随 Windows 登录启动",14,48,260,22,12);var boot=new DuoSwitch("开机自启开关");system.Controls.Add(boot);using(var key=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))boot.Checked=key!=null&&Convert.ToString(key.GetValue("Clash Duo",""))=="\""+Application.ExecutablePath+"\"";boot.Click+=(s,e)=>{try{using(var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")){if(boot.Checked)key.DeleteValue("Clash Duo",false);else key.SetValue("Clash Duo","\""+Application.ExecutablePath+"\"");}boot.Checked=!boot.Checked;}catch{Notify("开机自启设置失败，请检查当前用户权限。",true);}};
  var interfaceCard=Card("界面与检测");var prefs=Card("网络偏好");var languageLabel=TextAt(interfaceCard,"界面语言",14,46,200,26);var languages=new DuoCombo{DropDownStyle=ComboBoxStyle.DropDownList,Font=F(12),AccessibleName="语言",Name="Language"};languages.Items.AddRange(new object[]{"简体中文","English"});languages.SelectedIndex=English?1:0;interfaceCard.Controls.Add(languages);languages.SelectedIndexChanged+=(s,e)=>{string value=languages.SelectedIndex==1?"en":"zh-CN";if(!busy&&value!=S(Get(state,"preferences"),"language"))Run(async()=>await SavePreferences(new{language=value}));};
  var dnsLabel=TextAt(prefs,"DNS 覆写",14,86,180,26);var dns=new DuoSwitch("DNS 覆写"){Name="DnsOverride",Checked=B(Get(state,"preferences"),"dnsOverride")};prefs.Controls.Add(dns);dns.Click+=(s,e)=>{if(!dns.Checked)EditDns(true);else Run(async()=>await SavePreferences(new{dnsOverride=false}));};var editDns=ButtonAt(prefs,"编辑 DNS",200,86,112,28,()=>EditDns(dns.Checked));
  var ipv6Label=TextAt(prefs,"IPv6",14,126,160,26);var ipv6=new DuoSwitch("IPv6"){Name="Ipv6",Checked=B(Get(state,"preferences"),"ipv6")};prefs.Controls.Add(ipv6);ipv6.Click+=(s,e)=>Run(async()=>await SavePreferences(new{ipv6=!ipv6.Checked}));
  var roundsLabel=TextAt(interfaceCard,"延迟测试次数",14,166,220,26);var rounds=new DuoCombo{DropDownStyle=ComboBoxStyle.DropDownList,Font=F(12),AccessibleName="延迟检测轮次",Name="DelayRounds"};for(int count=1;count<=10;count++)rounds.Items.Add(count.ToString());int savedCount;if(!int.TryParse(S(Get(state,"preferences"),"delayRounds"),out savedCount)||savedCount<1||savedCount>10)savedCount=1;rounds.SelectedItem=savedCount.ToString();interfaceCard.Controls.Add(rounds);rounds.SelectedIndexChanged+=(s,e)=>{string value=Convert.ToString(rounds.SelectedItem);if(!busy&&value!=""&&value!=S(Get(state,"preferences"),"delayRounds"))Run(async()=>await SavePreferences(new{delayRounds=int.Parse(value)}));};
  var autoLabel=TextAt(prefs,"自动刷新出口 IP",14,206,220,26);var auto=new DuoSwitch("自动刷新出口 IP"){Checked=B(Get(state,"preferences"),"autoRefreshIp")};prefs.Controls.Add(auto);auto.Click+=(s,e)=>Run(async()=>await SavePreferences(new{autoRefreshIp=!auto.Checked}));var applied=TextAt(prefs,"测速次数下次检测生效；DNS/IPv6 下次连接生效。",14,246,600,24,11);applied.ForeColor=Secondary;
  var tunComponents=Card("TUN 组件");tunComponentStatus=TextAt(tunComponents,"检测组件状态…",14,44,400,30,11);tunComponentStatus.Name="TunComponentStatus";tunInstallButton=ButtonAt(tunComponents,"安装 TUN 组件",430,42,150,30,()=>Run(async()=>{if(tunComponentInstalled)await RemoveTunComponent();else await EnsureTunInstalled();}));tunInstallButton.Name="TunInstall";var componentLabel=tunComponentStatus;var componentButton=tunInstallButton;BeginInvoke((Action)(async()=>await LoadTunComponent(componentLabel,componentButton)));
  var versions=Card("版本与更新");
  bool isTun=S(Get(state,"preferences"),"network")=="tun";
  string installedVersion=S(state,"coreVersion");
  var kernel=TextAt(versions,"Mihomo v"+(installedVersion==""?"1.19.33":installedVersion),14,44,200,24,14);
  var kv=TextAt(versions,UpdateSummary(Get(Get(state,"updates"),"core"),"core"),14,78,600,70,11);
  var software=TextAt(versions,"Clash Duo v"+Version,14,162,200,24,14);
  var sv=TextAt(versions,UpdateSummary(Get(Get(state,"updates"),"software"),"software"),14,196,600,70,11);
  DuoButton check=null,update=null,install=null;
  Action refreshInstall=()=>{
   var latest=Get(Get(state,"updates"),"core");
   install.Visible=!isTun&&S(latest,"network")=="system"&&S(latest,"result")=="update-available";
  };
  check=ButtonAt(versions,"检查内核更新",430,42,132,30,()=>Run(async()=>await CheckVersion("core",kv,check,refreshInstall)));
  update=ButtonAt(versions,"检查软件更新",430,160,132,30,()=>Run(async()=>await CheckVersion("software",sv,update)));
  install=ButtonAt(versions,"下载并更新",430,162,132,30,()=>Run(async()=>{
   if(B(state,"connected"))throw new InvalidOperationException("请在断开连接后更新内核。");
   var result=await Api("/updates/install-core",new{version=S(Get(Get(state,"updates"),"core"),"remoteVersion")});
   await Refresh();
   SetText(kernel,"Mihomo v"+S(result,"currentVersion"));
   SetText(kv,UpdateSummary(result,"core"));
   refreshInstall();
  }),true);
  refreshInstall();
  UiText.Preserve(kv);UiText.Preserve(sv);
  check.Name="CoreUpdateCheck";update.Name="AppUpdateCheck";kv.Name="CoreUpdateResult";sv.Name="AppUpdateResult";
  var source=ButtonAt(versions,"更新源",14,280,140,30,EditUpdateSource);
  var sourceState=TextAt(versions,S(Get(state,"preferences"),"updateManifestUrl")==""?"尚未配置更新源":"已配置更新源",14,126,145,29,11);
  sourceState.ForeColor=Secondary;
  layoutPage=()=>{
   int margin=TwoColumns?20:14,w=(int)Math.Round(surface.Width/scale)-2*margin;
   bool two=TwoColumns;int cw=two?(w-12)/2:w;
   Bounds(system,margin,4,cw,113);
   Bounds(interfaceCard,two?margin+cw+12:margin,two?4:129,cw,113);
   Bounds(proxyLabel,14,40,cw-82,26);Bounds(proxy,cw-58,40,44,26);
   Bounds(bootLabel,14,74,cw-82,26);Bounds(boot,cw-58,74,44,26);
   Bounds(languageLabel,14,40,cw-152,26);Bounds(languages,cw-132,40,118,28);
   Bounds(roundsLabel,14,74,cw-120,26);Bounds(rounds,cw-89,74,75,28);
   int y=two?129:254;
   Bounds(prefs,margin,y,w,172);
   Bounds(dnsLabel,14,40,w-210,26);Bounds(editDns,w-172,40,101,26);Bounds(dns,w-58,40,44,26);
   Bounds(ipv6Label,14,72,w-100,26);Bounds(ipv6,w-58,72,44,26);
   Bounds(autoLabel,14,104,w-100,26);Bounds(auto,w-58,104,44,26);
   Bounds(applied,14,136,w-28,28);
   y+=184;
   Bounds(tunComponents,margin,y,cw,two?172:109);
   Bounds(componentLabel,14,40,cw-28,25);Bounds(componentButton,14,69,144,28);
   if(!two)y+=121;
   Bounds(versions,two?margin+cw+12:margin,y,cw,208);
   Bounds(kernel,14,39,cw-135,20);Bounds(check,cw-110,41,96,29);Bounds(kv,14,58,cw-131,22);
   Bounds(software,14,81,cw-135,20);Bounds(update,cw-110,83,96,29);Bounds(sv,14,100,cw-131,22);
   Bounds(source,cw-110,128,96,29);Bounds(sourceState,14,128,cw-131,29);
   Bounds(install,cw-110,166,96,29);
   surface.Height=P(y+220);
  };

 }
 string DelaySummary(object result){return B(result,"cancelled")?T("检测已取消"):B(result,"available")?T("延迟 ")+S(result,"delay")+" ms":T("检测失败");}
 string DelayReport(object result){return DelaySummary(result)+"\n"+S(result,"successfulRounds")+"/"+S(result,"requestedRounds")+" "+T("成功")+"\n"+T("仅成功样本计入算术平均；失败样本不计入。")+"\n\n"+string.Join("\n",List(Get(result,"rounds")).Select(r=>"#"+S(r,"round")+"  "+(B(r,"available")?S(r,"delay")+" ms":T(S(r,"message")))));}
 void AttachDelayReport(Control control,object result){string text=DelayReport(result);delayDetails[control]=text;tips.SetToolTip(control,text);control.Cursor=Cursors.Hand;}
 void ShowDelayDetails(Control control){string value;if(!delayDetails.TryGetValue(control,out value))return;using(var dialog=NewDialog("检测详情",500,400)){var text=new TextBox{Text=value,ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Font=F(12),BorderStyle=BorderStyle.FixedSingle};dialog.Controls.Add(text);text.SetBounds(P(24),P(56),dialog.ClientSize.Width-P(48),dialog.ClientSize.Height-P(80));dialog.Resize+=(s,e)=>text.SetBounds(P(24),P(56),dialog.ClientSize.Width-P(48),dialog.ClientSize.Height-P(80));ShowGlassDialog(dialog);}}
 void BeginMeasurement(){activeOperation=Guid.NewGuid().ToString("N");cancelMeasurement=false;}
 void EndMeasurement(){activeOperation="";}
 async void CancelMeasurement(){cancelMeasurement=true;try{if(activeOperation!="")await Api("/checks/cancel",new{operationId=activeOperation});}catch(Exception error){Notify(error.Message,true);}}
 async Task<Dictionary<string,object>> Measure(object args){return await Api("/check",args);}
 async Task<Dictionary<string,object>[]> MeasureNodes(string kind,string item,string job,string[] names,string group){
  int rounds;
  if(!int.TryParse(S(Get(state,"preferences"),"delayRounds"),out rounds))rounds=1;
  rounds=Math.Max(1,Math.Min(10,rounds));
  // TUN batches run at most 16 probes at once, with up to 10 seconds per round.
  int deadline=Math.Max(165000,15000+((names.Length+15)/16)*rounds*10000);
  var reply=await Api("/check",new{kind,id=item,group,operationId=job,batchNames=names,allAtOnce=true},deadlineMs:deadline);
  return List(Get(reply,"results")).Select(M).ToArray();
 }
 async Task ToggleConnection(){
  if(B(state,"connected")){
   ApplyClientState(await Api("/disconnect",new{includeState=true}));connectionFailed=false;UpdateState();
  }else{
   if(!CanConnect()){Notify("请先选择加速节点，链式模式还需选择落地节点。",true);return;}
   connectionPending=true;connectionFailed=false;UpdateState();
   try{ApplyClientState(await Api("/connect",new{catalog=true,includeState=true}));}
   catch{connectionFailed=true;throw;}
   finally{connectionPending=false;UpdateState();}
  }
  if(!closing&&!IsDisposed){
   if(ipBusy)ipRefreshQueued=true;
   else BeginInvoke((Action)(async()=>{if(!closing&&!IsDisposed)await RefreshIp();}));
  }
 }
 bool CanConnect(){return Selected("front")!=null&&S(Selected("front"),"selectedName")!=""&&(!Chain||(Selected("back")!=null&&S(Selected("back"),"selectedName")!=""));}
}
