using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class ProductWindow {
 const int LogHistoryLimit=500;
 readonly List<Dictionary<string,object>> logHistory=new List<Dictionary<string,object>>();
 readonly int[] auditScroll=new int[2];
 readonly string[] auditQuery={"",""};
 Dictionary<string,object>[] logSnapshot;
 DuoGrid rules,logs;
 long logCursor;
 int auditTab,logLevel,logEpoch;
 bool updatingAudit,logStream,logConnected,readingLogs;
 string rulesIdentity="";
 Dictionary<string,object> designRuleEditor;
 string ruleStatus="未连接 · 订阅快照";
 Panel[] auditViews;
 DuoButton[] auditTabs;
 DuoButton followLogs;
 Label auditCount,auditStatus;
 Dictionary<string,object>[] visibleLogs=new Dictionary<string,object>[0];
 int[] visibleRules=new int[0];

 void BuildRules(){
  var card=Card("");card.Header=false;
  auditTabs=new[]{ButtonAt(card,"实际规则",14,14,78,31,()=>ShowAuditTab(0)),
                  ButtonAt(card,"实时日志",94,14,78,31,()=>ShowAuditTab(1))};
  auditStatus=TextAt(card,"",178,14,154,31,11);auditStatus.ForeColor=Secondary;auditStatus.TextAlign=ContentAlignment.MiddleRight;
  auditCount=TextAt(card,"",14,0,240,20,11);auditCount.ForeColor=Secondary;
  auditViews=new[]{new Panel{BackColor=Color.Transparent},new Panel{BackColor=Color.Transparent}};
  foreach(var view in auditViews)card.Controls.Add(view);
  var ruleSearch=AuditSearch(0,"搜索类型、匹配内容或目标");
  var logSearch=AuditSearch(1,"搜索日志消息");
  var refresh=ButtonAt(auditViews[0],"刷新规则",0,0,84,29,()=>Run(RefreshRules));
  var levels=new DuoCombo{DropDownStyle=ComboBoxStyle.DropDownList,Font=F(11),AccessibleName=T("日志级别")};
  levels.Items.AddRange(new object[]{T("全部级别"),"INFO","WARN","ERROR","DEBUG"});
  levels.SelectedIndex=logLevel;auditViews[1].Controls.Add(levels);
  levels.SelectedIndexChanged+=(s,e)=>{logLevel=levels.SelectedIndex;auditScroll[1]=0;UpdateAuditGrid(1);};
  followLogs=ButtonAt(auditViews[1],"暂停跟随",0,0,86,29,ToggleLogFollow);
  var clear=ButtonAt(auditViews[1],"清空",0,0,54,29,()=>Run(ClearLogs));
  rules=AuditGrid(0,new[]{"顺序","规则类型","匹配内容","目标"},new[]{10F,25F,45F,20F});
  logs=AuditGrid(1,new[]{"时间","级别","消息"},new[]{16F,14F,70F});
  rules.CellValueNeeded+=(s,e)=>{
   if(e.RowIndex>=visibleRules.Length)return;
   int index=visibleRules[e.RowIndex];var data=ruleRows[index];
   e.Value=e.ColumnIndex==0?(index+1).ToString(CultureInfo.InvariantCulture):S(data,new[]{"","type","payload","target"}[e.ColumnIndex]);
  };
  logs.CellValueNeeded+=(s,e)=>{
   if(e.RowIndex>=visibleLogs.Length)return;
   var data=visibleLogs[e.RowIndex];
   e.Value=e.ColumnIndex==0?S(data,"time"):e.ColumnIndex==1?S(data,"level").Replace("warning","warn").ToUpperInvariant():S(data,"message");
  };
  ShowAuditTab(auditTab,false);
  layoutPage=()=>{
   int margin=TwoColumns?20:14,w=(int)Math.Round(surface.Width/scale)-2*margin;
   int height=Math.Max(185,(int)Math.Round(viewport.Height/scale)-12);
   bool inline=w>=573;
   int viewHeight=height-88, gridY=inline?40:74, inner=w-28;
   Bounds(card,margin,4,w,height);
   Bounds(auditStatus,178,14,w-192,31);
   foreach(var view in auditViews)Bounds(view,14,54,inner,viewHeight);
   Bounds(ruleSearch,0,1,inner-94,28);Bounds(refresh,inner-84,0,84,29);
   Bounds(logSearch,0,1,inline?inner-250:inner,28);
   int toolbar=inline?inner-242:0, y=inline?0:35;
   Bounds(levels,toolbar,y+1,88,28);Bounds(followLogs,toolbar+94,y,86,29);Bounds(clear,toolbar+186,y,54,29);
   Bounds(rules,0,40,inner,viewHeight-40);Bounds(logs,0,gridY,inner,viewHeight-gridY);
   Bounds(auditCount,14,height-27,w-28,20);
   surface.Height=P(height+10);
  };
 }

 TextBox AuditSearch(int tab,string hint){
  var input=new TextBox{Text=auditQuery[tab],Font=F(12),BorderStyle=BorderStyle.FixedSingle,
   AccessibleName=T(hint),BackColor=Color.FromArgb(249,253,254)};
  auditViews[tab].Controls.Add(input);SendMessage(input.Handle,0x1501,(IntPtr)1,T(hint));
  input.TextChanged+=(s,e)=>{auditQuery[tab]=input.Text;auditScroll[tab]=0;UpdateAuditGrid(tab);};
  return input;
 }
 DuoGrid AuditGrid(int tab,string[] names,float[] weights){
  var grid=new DuoGrid{ReadOnly=true,VirtualMode=true,AllowUserToAddRows=false,AllowUserToDeleteRows=false,
   AllowUserToResizeRows=false,RowHeadersVisible=false,MultiSelect=false,BackgroundColor=Color.FromArgb(244,249,251),
   BorderStyle=BorderStyle.None,AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill,Font=F(11),
   ColumnHeadersHeight=P(32),ColumnHeadersHeightSizeMode=DataGridViewColumnHeadersHeightSizeMode.DisableResizing,
   CellBorderStyle=DataGridViewCellBorderStyle.SingleHorizontal,GridColor=DuoPalette.Line,
   SelectionMode=DataGridViewSelectionMode.FullRowSelect,EnableHeadersVisualStyles=false};
  grid.AccessibleName=T(tab==0?"实际规则":"实时日志");
  grid.ColumnHeadersDefaultCellStyle.BackColor=Color.FromArgb(231,241,246);
  grid.ColumnHeadersDefaultCellStyle.ForeColor=Ink;
  grid.DefaultCellStyle.BackColor=Color.FromArgb(244,249,251);
  grid.AlternatingRowsDefaultCellStyle.BackColor=Color.FromArgb(239,247,249);
  grid.DefaultCellStyle.ForeColor=Ink;
  grid.DefaultCellStyle.SelectionBackColor=DuoPalette.Blue;grid.DefaultCellStyle.SelectionForeColor=Ink;
  grid.DefaultCellStyle.Padding=new Padding(P(5),0,0,0);
  grid.RowTemplate.Height=P(34);
  for(int i=0;i<names.Length;i++){
   var column=new DataGridViewTextBoxColumn{HeaderText=names[i],FillWeight=weights[i],SortMode=DataGridViewColumnSortMode.NotSortable};
   grid.Columns.Add(column);
  }
  grid.Scroll+=(s,e)=>{
   if(updatingAudit||tab!=auditTab||e.ScrollOrientation!=ScrollOrientation.VerticalScroll)return;
   auditScroll[tab]=Math.Max(0,grid.FirstDisplayedScrollingRowIndex);
   if(tab==1&&auditScroll[1]>0&&logSnapshot==null)FreezeLogs();
  };
  grid.CellDoubleClick+=(s,e)=>{if(e.RowIndex>=0)ShowAuditDetails(tab,e.RowIndex);};
  grid.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Enter&&grid.CurrentCell!=null){ShowAuditDetails(tab,grid.CurrentCell.RowIndex);e.Handled=true;}};
  auditViews[tab].Controls.Add(grid);return grid;
 }

 void ShowAuditTab(int tab,bool save=true){
  if(save&&auditTab==tab)return;
  CaptureAuditScroll();
  auditTab=tab;
  updatingAudit=true;
  try{
   for(int i=0;i<auditViews.Length;i++){auditViews[i].Visible=i==tab;auditTabs[i].Selected=i==tab;}
  }finally{updatingAudit=false;}
  UpdateAuditGrid(tab);
 }
 void CaptureAuditScroll(){
  var grid=auditTab==0?rules:logs;
  if(grid!=null&&!grid.IsDisposed&&grid.Visible&&grid.RowCount>0)
   auditScroll[auditTab]=Math.Max(0,grid.FirstDisplayedScrollingRowIndex);
 }

 static bool ContainsAudit(string value,string query){return value.IndexOf(query,StringComparison.OrdinalIgnoreCase)>=0;}
 void UpdateAuditGrid(int tab){
  var grid=tab==0?rules:logs;
  if(grid==null||grid.IsDisposed||tab!=auditTab)return;
  string query=auditQuery[tab].Trim();
  if(tab==0)visibleRules=Enumerable.Range(0,ruleRows.Count).Where(i=>{
   var rule=ruleRows[i];return ContainsAudit(S(rule,"type"),query)||ContainsAudit(S(rule,"payload"),query)||ContainsAudit(S(rule,"target"),query);
  }).ToArray();
  else{
   string[] levels={"","info","warning","error","debug"};
   IEnumerable<Dictionary<string,object>> source=logSnapshot;
   if(source==null)source=logHistory;
   visibleLogs=source.Reverse().Where(row=>(logLevel==0||S(row,"level")==levels[logLevel])&&ContainsAudit(S(row,"message"),query)).ToArray();
  }
  updatingAudit=true;
  try{
   int count=tab==0?visibleRules.Length:visibleLogs.Length;
   grid.CurrentCell=null;
   grid.RowCount=count;
   if(count>0)grid.FirstDisplayedScrollingRowIndex=Math.Min(count-1,auditScroll[tab]);
   grid.Invalidate();
  }finally{updatingAudit=false;}
  UpdateAuditStatus();
 }
 void UpdateAuditStatus(){
  if(auditStatus==null||auditStatus.IsDisposed)return;
  bool frozen=logSnapshot!=null;
  string logStatus=frozen?"已固定 · 可查看历史":logStream?"接收中 · 最新在前":logConnected?"日志流暂不可用":"未连接 · 等待内核日志";
  SetText(auditStatus,T(auditTab==0?ruleStatus:logStatus));
  SetText(followLogs,T(frozen?"回到最新":"暂停跟随"));
  int count=auditTab==0?visibleRules.Length:visibleLogs.Length;
  SetText(auditCount,English?count.ToString("N0")+(auditTab==0?" rules":" log entries"):"共 "+count.ToString("N0")+" 条"+(auditTab==0?"规则":"日志"));
 }
 void FreezeLogs(){logSnapshot=logHistory.ToArray();UpdateAuditStatus();}
 void ToggleLogFollow(){
  if(logSnapshot==null){FreezeLogs();return;}
  logSnapshot=null;auditScroll[1]=0;UpdateAuditGrid(1);
 }
 async Task ClearLogs(){
  var result=await Api("/logs/clear",new{});
  logEpoch++;
  long.TryParse(S(result,"latest"),out logCursor);
  logHistory.Clear();logSnapshot=null;auditScroll[1]=0;UpdateAuditGrid(1);
 }
 async Task PollLogs(){
  if(readingLogs)return;
  readingLogs=true;
  int observed=logEpoch;
  try{
   var feed=await Api("/logs?since="+logCursor.ToString(CultureInfo.InvariantCulture));
   if(observed==logEpoch&&!closing)AppendLogBatch(feed);
  }finally{readingLogs=false;}
 }
 void AppendLogBatch(object feed){
  logStream=B(feed,"streamActive");logConnected=B(feed,"connected");
  var entries=List(Get(feed,"entries")).Select(M).Where(row=>row!=null).ToArray();
  logHistory.AddRange(entries);
  if(logHistory.Count>LogHistoryLimit)logHistory.RemoveRange(0,logHistory.Count-LogHistoryLimit);
  long latest;if(long.TryParse(S(feed,"latest"),out latest))logCursor=latest;
  if(entries.Length>0&&logSnapshot==null)UpdateAuditGrid(1);
  else UpdateAuditStatus();
 }
 string CurrentRulesIdentity(){return IpIdentity(state)+"|"+UiCatalogSignature(state);}
 async Task RefreshRules(){
  string identity=CurrentRulesIdentity();
  var data=await Api("/rules",new{});
  if(closing||identity!=CurrentRulesIdentity())return;
  rulesIdentity=identity;
  designRuleEditor=M(Get(data,"editor"));
  ruleStatus=B(data,"connected")?"内核规则快照":"未连接 · 订阅快照";
  ruleRows.Clear();ruleRows.AddRange(List(Get(data,"entries")).Select(M));
  CaptureAuditScroll();UpdateAuditGrid(0);UpdateAuditStatus();
 }
 void ShowAuditDetails(int tab,int index){
  var row=tab==0?ruleRows[visibleRules[index]]:visibleLogs[index];
  string[] keys=tab==0?new[]{"type","payload","target"}:new[]{"time","level","message"};
  using(var dialog=NewDialog(tab==0?"规则详情":"日志详情",500,340)){
   var text=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Font=F(12),Lines=keys.Select(key=>S(row,key)).ToArray()};
   dialog.Controls.Add(text);
   Action resize=()=>text.SetBounds(P(16),P(52),dialog.ClientSize.Width-P(32),dialog.ClientSize.Height-P(68));
   dialog.Resize+=(s,e)=>resize();resize();ShowGlassDialog(dialog);
  }
 }
}
