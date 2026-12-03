using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
internal sealed partial class ProductWindow {
 void OpenSelector(int side){
  ClosePopup();var entries=List(Get(state,"items")).Select(M).Where(x=>S(x,"role")== (side==0?"front":"back")).ToArray();if(entries.Length==0){Notify("请先在订阅页添加订阅。",true);return;}var item=Selected(side==0?"front":"back")??entries[0];
  var groups=List(Get(item,"groups")).Select(M).ToArray();
  var nodes=List(Get(item,"nodes")).Select(M).ToDictionary(n=>S(n,"name"));
  var host=new DuoCard{Header=false,Overlay=true,BackColor=Color.FromArgb(244,248,251),Font=F(12)};
  popup=host;surface.Controls.Add(host);host.BringToFront();
  var point=surface.PointToClient(selectors[side].PointToScreen(Point.Empty));
  int width=Math.Min(Math.Max(P(350),selectors[side].Width),surface.Width-P(16));
  int height=Math.Min(P(364),P(144+40*Math.Max(1,nodes.Count)));
  height=Math.Min(height,viewport.ClientSize.Height-P(12));
  int topEdge=-viewport.AutoScrollPosition.Y+P(6),bottom=topEdge+viewport.ClientSize.Height-P(12);
  int left=Math.Max(P(8),Math.Min(point.X,surface.Width-width-P(8)));
  int y=Math.Max(topEdge,Math.Min(point.Y-P(70),bottom-height));
  host.SetBounds(left,y,width,height);
  int hostWidth=(int)Math.Round(width/scale);
  var tabs=new FlowLayoutPanel{AutoScroll=true,WrapContents=false,BackColor=Color.Transparent};
  var list=new FlowLayoutPanel{AutoScroll=true,FlowDirection=FlowDirection.TopDown,WrapContents=false,BackColor=Color.Transparent};
  host.Controls.Add(tabs);host.Controls.Add(list);
  Bounds(tabs,10,62,hostWidth-153,41);Bounds(list,12,105,hostWidth-24,Math.Max(32,(int)(height/scale)-113));
  TextAt(host,side==0?"选择加速节点":"选择落地节点",12,8,hostWidth-56,32,19,true);
  UiText.Preserve(TextAt(host,S(item,"label")+" · "+nodes.Count+T(" 个节点"),12,39,hostWidth-24,18,11));
  var closeSelector=ButtonAt(host,"",hostWidth-39,10,27,27,ClosePopup);closeSelector.WindowGlyph="close";closeSelector.AccessibleName="关闭";
  var batch=ButtonAt(host,"检测全部延迟",hostWidth-137,64,123,29,null,true);

  string groupName="",operation="";
  var rows=new Dictionary<string,DuoNodeButton>();
  var probes=new List<DuoButton>();
  Func<string[],Task> runProbe=null;
  Func<string[]> visibleNames=()=>{var group=groups.FirstOrDefault(g=>S(g,"name")==groupName);return group==null?nodes.Keys.ToArray():List(Get(group,"nodes")).Select(Convert.ToString).ToArray();};
  int rowWidth=hostWidth-44;
  var choose=new DuoButton{Width=P(rowWidth),Height=P(34),Font=F(12),Visible=false};UiText.Preserve(choose);list.SuspendLayout();list.Controls.Add(choose);
  foreach(string name in nodes.Keys.Concat(groups.SelectMany(g=>List(Get(g,"nodes")).Select(Convert.ToString))).Distinct()){
   Dictionary<string,object> node;nodes.TryGetValue(name,out node);
   var container=new Panel{Width=P(rowWidth),Height=P(35),Margin=new Padding(0,0,0,P(4)),BackColor=Color.Transparent};list.Controls.Add(container);
   var row=new DuoNodeButton{Name="node:"+name,Protocol=node==null?"GROUP":Protocol(S(node,"type")),NodeName=name,Result=T("未检测"),ListRow=true,Scale=scale,Font=F(12),ForeColor=Ink};
   rows.Add(name,row);container.Controls.Add(row);Bounds(row,0,0,rowWidth-54,35);
   var probe=ButtonAt(container,"检测",rowWidth-50,3,50,29,async()=>await runProbe(new[]{name}));probes.Add(probe);
   SetTip(row,name);UiText.Preserve(row);
   row.Click+=(s,e)=>Run(async()=>{await Api("/item/select",new{id=S(item,"id"),name,group=groupName});ip=null;ipError="待刷新";await Refresh();Render();});
  }list.ResumeLayout(false);
  choose.Click+=(s,e)=>Run(async()=>{await Api("/item/select",new{id=S(item,"id"),name=groupName});ip=null;ipError="待刷新";await Refresh();Render();});
  Action<string> selectGroup=name=>{groupName=name;var group=groups.FirstOrDefault(g=>S(g,"name")==name);var visible=new HashSet<string>(visibleNames());list.SuspendLayout();try{choose.Visible=group!=null;if(group!=null){SetText(choose,T(S(group,"type")=="select"?"使用代理组 · ":"自动选择 · ")+name);choose.Selected=S(item,"selectedName")==name;tips.SetToolTip(choose,choose.Text);}foreach(var pair in rows){var row=pair.Value;row.Parent.Visible=visible.Contains(pair.Key);row.Enabled=group==null||(S(group,"type")=="select"&&List(Get(group,"manualNodes")).Select(Convert.ToString).Contains(pair.Key));row.Selected=S(item,"selectedMember")==pair.Key||S(item,"selectedName")==pair.Key;}foreach(DuoButton tab in tabs.Controls)tab.Selected=Convert.ToString(tab.Tag)==name;SetText(batch,T(name==""?"检测全部延迟":"检测本组延迟"));}finally{list.ResumeLayout(true);}};
  var all=new DuoButton{Tag="",Text=T("全部节点"),Width=P(84),Height=P(28),Font=F(11),Margin=new Padding(P(3),P(3),P(3),0)};tabs.Controls.Add(all);all.Click+=(s,e)=>selectGroup("");foreach(var group in groups){string name=S(group,"name");var tab=new DuoButton{Tag=name,Text=name,Width=P(Math.Min(180,Math.Max(84,name.Length*12+20))),Height=P(28),Font=F(11),Margin=new Padding(P(3),P(3),P(3),0)};UiText.Preserve(tab);tabs.Controls.Add(tab);tips.SetToolTip(tab,name);tab.Click+=(s,e)=>selectGroup(name);}
  host.Disposed+=(s,e)=>{if(operation!=""&&activeOperation==operation)CancelMeasurement();};
  runProbe=async names=>{
   if(busy||activeOperation!=""){Notify("正在进行延迟检测，请等待完成。",false);return;}
   names=names.Distinct().ToArray();if(names.Length==0)return;
   BeginMeasurement();operation=activeOperation;string job=operation;
   batch.Enabled=false;foreach(var probe in probes)probe.Enabled=false;
   try{
    if(!host.IsDisposed&&!cancelMeasurement&&activeOperation==job){

     foreach(string name in names)rows[name].Result=T("检测中…");
     var replies=await MeasureNodes(side==0?"front":"back",S(item,"id"),job,names,groupName);
     if(host.IsDisposed||activeOperation!=job)return;
     for(int i=0;i<names.Length;i++){
      string name=names[i];var row=rows[name];var result=i<replies.Length?replies[i]:null;
      row.Result=B(result,"cancelled")?T("检测已取消"):B(result,"available")?S(result,"delay")+" ms"+(S(result,"failedRounds")=="0"?"":" !"+S(result,"failedRounds")):T("失败");
      if(result!=null)SetTip(row,name+"\n"+DelayReport(result));
     }
    }
   }catch(Exception error){
    if(!host.IsDisposed){foreach(string name in names)rows[name].Result=T("检测失败");Notify(error.Message,true);}
   }finally{
    FinishProbe(job);if(activeOperation==job)EndMeasurement();operation="";
    if(!batch.IsDisposed){batch.Enabled=true;foreach(var probe in probes)probe.Enabled=true;}
   }
  };
  batch.Click+=async(s,e)=>await runProbe(visibleNames());
  selectGroup(groups.Any(g=>S(g,"name")==S(item,"selectedName"))?S(item,"selectedName"):"");host.StartFrost(this);ApplyLanguage(host);
 }
}
