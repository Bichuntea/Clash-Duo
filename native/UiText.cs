using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Windows.Forms;
internal static class UiText {
 sealed class Entry {public bool UserData;public Dictionary<string,string> Source=new Dictionary<string,string>(),Output=new Dictionary<string,string>();}
 static readonly ConditionalWeakTable<object,Entry> Bindings=new ConditionalWeakTable<object,Entry>();
 static readonly Dictionary<string,string> English=new Dictionary<string,string>{
{"下载选项","Download options"},
{"下载选项 ▸","Download options ▸"},
{"下载方式","Download via"},
{"本软件代理（遵循当前路由）","This app proxy (current routing)"},
{"客户端标识 (User-Agent)","Client identity (User-Agent)"},
{"默认 (clash.meta)","Default (clash.meta)"},
{"自定义","Custom"},
{"仅此订阅保存；保存后手动刷新。未连接时无法使用本软件代理。","Saved per subscription. Refresh manually after saving. Connect before using this app proxy."},
{"请输入客户端标识。","Enter a client identity."},
{"本软件代理未连接。","This app proxy is not connected."},

{"TUN 组件","TUN component"},
{"检测超时","Test timed out"},{"测速请求超时。","The latency request timed out."},
{"测速地址响应异常或节点不可用。","The test endpoint or proxy was unavailable."},
{"卸载 TUN 组件","Uninstall TUN component"},{"卸载","Uninstall"},
{"请先断开虚拟网卡连接，再卸载 TUN 组件。","Disconnect the TUN adapter before uninstalling."},
{"卸载后接管方式切回系统代理，订阅和节点设置会保留。Windows 会要求管理员确认。","Uninstalling switches to system proxy and keeps subscriptions and node settings. Windows will ask for administrator approval."},
{"TUN 组件已安装","TUN component installed"},
{"TUN 组件未安装","TUN component not installed"},
{"已安装","Installed"},
{"无法读取组件状态","Component status unavailable"},
{"正在安装 TUN 组件…","Installing TUN component…"},
{"安装未完成，原设置与连接不变","Installation incomplete; settings and connection unchanged"},
{"检测组件状态…","Checking component…"},
{"网络归属","Network ownership"},
{"企业 / ISP","Company / ISP"},
{"测速次数下次检测生效；DNS/IPv6 下次连接生效。","Test count: next test. DNS/IPv6: reconnect to apply."},{"Mihomo 内存","Mihomo memory"},{"安装 TUN 组件","Install TUN component"},
{"首次安装受限 TUN 服务需要 Windows UAC。主界面始终保持普通权限；取消不改变连接或设置。安装完成后开关无需再次提权。","Installing the restricted TUN service needs Windows UAC once. The main window stays unelevated. Cancel keeps connection and settings. Installed switches need no UAC."},
{"延迟测试次数","Latency test count"},
{"延迟 ","Latency "},
{"成功","Success"},
{"连接模式","Connection mode"},
{"有新版本","Update available"},
{"下载并更新","Download and update"},
{"更新完成","Update complete"},
{"正在下载并更新…","Downloading and updating…"},
{"请在断开连接后更新内核。","Disconnect before updating the core."},
{"检查内核","Check core"},
{"请切换到系统代理后更新内核。","Switch to system proxy mode to update the core."},
{"请断开连接并切换到系统代理后更新内核。","Disconnect and switch to system proxy mode to update the core."},
{"TUN 服务使用固定内核。请切换到系统代理模式后更新。","TUN uses a fixed core. Switch to System Proxy mode to update."},
{"查询服务暂无可解析的 IPv6 地址。","The lookup service has no resolvable IPv6 address."},
{"本次只测得另一地址族，无法据此判断所选地址族是否连通。","The other address family was observed. Connectivity for the selected family is unknown."},
{"出口查询返回的数据不完整。","The exit lookup returned incomplete data."},
{"关闭自动刷新","Turn off auto refresh"},
{"仅成功样本计入算术平均；失败样本不计入。","Arithmetic mean of successful samples only; failed samples excluded."},
{"未知","Unknown"},
{"状态","Status"},
{"ASN 所有者","ASN owner"},
{"企业","Company"},
{"无 IPv6 路由","No IPv6 route"},
{"超时","Timeout"},
{"检测时间","Checked"},
{"来源","Sources"},
{"接管与启动","Proxy & startup"},{"随 Windows 登录启动","Start on sign-in"},{"界面语言","Language"},{"界面与检测","Interface & testing"},{"网络偏好","Network preferences"},{"更新源","Update source"},{"已配置更新源","Source configured"},{"选择加速节点","Select front node"},{"选择落地节点","Select exit node"},
{"出口 IP","Exit IP"},{"归属详情","Network details"},{"连接路径","Connection path"},{"本机  →","Device →"},{"→  目标网站","→ Website"},{"虚拟网卡（TUN）","TUN adapter"},{"待连接","Standby"},{"规则路由","Rule routing"},{"全局路由","Global routing"},{"直连路由","Direct routing"},{"网络","Network"},{"路由","Routing"},{"检测","Test"},{"完整链路延迟","Full route latency"},{"内核内存","Core memory"},{"上传","Upload"},{"下载","Download"},{"本地网络","Local network"},{"当前代理路径","Current proxy path"},{"订阅列表","Subscriptions"},{"＋ 添加","＋ Add"},{"设为当前","Set active"},{"移除此订阅？本地已选节点将同时取消。","Remove this subscription and clear its selected node?"},{"顺序","Order"},{"时间","Time"},{"级别","Level"},{"消息","Message"},{"日志级别","Log level"},{"搜索日志消息","Search log messages"},{"暂停跟随","Pause follow"},{"回到最新","Back to latest"},{"已固定 · 可查看历史","Paused · browsing history"},{"接收中 · 最新在前","Receiving · latest first"},{"内核规则快照","Core rules snapshot"},{"日志详情","Log details"},{"规则详情","Rule details"},
{"资料 ","Metadata "},
{"资料未知","Metadata unknown"},
{"IPv4 / IPv6 独立检测；失败不回退本机。","IPv4 / IPv6 checked separately; no local fallback."},
 {"显示主窗口","Show window"},{"退出 Clash Duo","Exit Clash Duo"},{"断开连接","Disconnect"},{"连接（需选择节点）","Connect (select nodes first)"},{"普通 / 链式","Normal / Chain"},{"刷新出口 IP","Refresh exit IP"},{"关闭提示","Dismiss notice"},{"查看提示详情","Notice details"},{"提示详情","Notice details"},{"连接失败","Connection failed"},{"上次结果","Previous result"},{"IP 已隐藏","IP hidden"},{"本地配置","Local profile"},{"本地导入","Local import"},{"远程订阅","Remote subscription"},{"节点链接","Node URI"},{" 个节点"," nodes"},{"○ 未连接","○ Offline"},{"● 已连接","● Online"},{"● 连接中","● Connecting"},{"DNS 配置必须是 DNS 字段对象，不包含顶层 dns:。","Enter the DNS fields only; omit the top-level dns: wrapper."},{"不支持的设置选项。","Unsupported setting."},{"开关设置必须是布尔值。","A switch value must be true or false."},{"DNS 开关字段必须为 true 或 false。","DNS switches must be true or false."},{"DNS 地址/过滤项必须为字符串列表。","DNS servers and filters must be lists of strings."},{"DNS nameserver 不能为空。","DNS nameserver cannot be empty."},{"DNS 配置超过大小限制。","DNS configuration is too large."},{"更新源返回的版本格式无效。","The source returned an invalid version."},{"管理员重启失败，请重试。","Administrator restart failed. Retry when ready."},{"出口状态已改变，请重新刷新。","The exit session changed. Refresh again."},{"请先选择加速节点，链式模式还需选择落地节点。","Select a front node; chain mode also requires an exit node."},{"首页","Home"},{"订阅","Subscriptions"},{"规则","Rules"},{"设置","Settings"},{"规则与日志","Rules & logs"},{"普通","Normal"},{"链式","Chain"},{"普通模式","Normal mode"},{"链式模式","Chain mode"},
 {"连接控制","Connection"},{"网络设置","Network"},{"系统代理","System proxy"},{"虚拟网卡","TUN"},{"路由模式","Routing"},{"全局","Global"},{"直连","Direct"},{"连接","Connect"},{"加速节点","Front node"},{"落地节点","Exit node"},{"管理订阅","Subscriptions"},{"当前订阅 · ","Subscription · "},{"选择节点","Select node"},{"当前线路延迟","Route latency"},{"独立节点延迟","Node latency"},{"检测当前节点","Test node"},{"检测当前线路","Test route"},{"连接状态与链路","Connection & route"},{"检测完整链路延迟","Test full route"},{"完整链路：","Full route: "},{"完整链路","Full route"},{"本机 → ","Device → "},{" → 目标网站"," → Destination"},{"当前节点","Current node"},
 {"连接统计","Statistics"},{"活跃连接","Connections"},{"累计上传","Uploaded"},{"累计下载","Downloaded"},{"出口 IP 信息","Exit IP"},{"本机出口 · 未连接","Local exit · offline"},{"所选链路出口","Selected route exit"},{"软件直连出口","Software direct exit"},{"检测来源待确认","Exit source pending"},{"国家","Country"},{"组织","Organization"},{"位置","Location"},{"坐标","Coordinates"},{"IANA 时区","Time zone"},{"刷新","Refresh"},{"尚未检测","Not checked"},{"待刷新","Refresh needed"},{"检测中…","Checking…"},{"处理中…","Working…"},{"自动刷新关闭","Auto refresh off"},{"自动刷新 ","Auto refresh "},{"检测时间 ","Checked "},{"实时流量","Live traffic"},
 {"订阅管理","Subscriptions"},{"加速订阅","Front subscriptions"},{"落地订阅","Exit subscriptions"},{"＋ 添加订阅","＋ Add"},{"添加订阅","Add subscription"},{"使用中","Active"},{"选择","Select"},{"移除","Remove"},{"流量用量：","Usage: "},{"到期：","Expires: "},{"更新：","Updated: "},{"暂无订阅。添加链接、节点或 YAML 文件。","No subscriptions. Add a URL, node or YAML file."},
 {"实际规则","Active rules"},{"实时日志","Live logs"},{"未连接 · 订阅快照","Offline · subscription snapshot"},{"未连接 · 等待内核日志","Offline · waiting for logs"},{"内核实时规则","Live core rules"},{"全部级别","All levels"},{"暂停","Pause"},{"清空","Clear"},{"刷新规则","Refresh"},{"搜索类型、匹配内容或目标","Search rule, match or target"},{"规则类型","Type"},{"匹配内容","Match"},{"目标","Target"},{"实时日志 · 接收中","Live logs · receiving"},{"日志流暂不可用","Log stream unavailable"},
 {"添加规则","Add rule"},{"删除规则","Delete rule"},{"查看运行中规则","View running rules"},{"编辑订阅规则","Edit subscription rules"},{"操作","Actions"},{"确认删除","Confirm deletion"},{"新规则排在列表顶部，下一次连接时应用。","New rules go to the top and apply on the next connection."},{"删除后在下一次连接时应用。","The deletion applies on the next connection."},
 {"启动","Startup"},{"启用系统代理","Use system proxy"},{"让遵循系统代理的应用使用当前连接","Proxy-aware applications use this connection"},{"随 Windows 登录启动 Clash Duo","Start Clash Duo when signing in"},{"开机自启","Start on sign-in"},{"版本与更新","Versions & updates"},{"Mihomo 内核","Mihomo core"},{"Clash Duo 软件","Clash Duo app"},{"检查内核更新","Check core"},{"检查软件更新","Check app"},{"检查中…","Checking…"},{"未检查","Not checked"},{"发现新版本","Update available"},{"已是最新","Up to date"},{"检查失败","Check failed"},{"尚未配置更新源","Update source not configured"},{"设置更新源","Set source"},{"可信 HTTPS manifest URL","Trusted HTTPS manifest URL"},{"软件更新源","App update source"},{"保存更新源","Save source"},
 {"偏好与网络","Preferences & network"},{"语言","Language"},{"简体中文","简体中文"},{"DNS 覆写","DNS override"},{"编辑 DNS","Edit DNS"},{"IPv6","IPv6"},{"延迟检测轮次","Latency rounds"},{"自动刷新出口 IP","Auto refresh exit IP"},{"已保存，下次连接生效","Saved; applies on next connection"},{"网络设置已变更，请重新连接","Network settings changed. Reconnect to apply."},{"配置已生效","Settings applied"},{"DNS 覆写配置","DNS override configuration"},{"保存并启用","Save & enable"},{"保存","Save"},{"关闭沿用订阅 DNS；开启按 DNS 键合并，列表替换。IPv6 由独立开关控制，不允许监听/控制端口。","Off keeps subscription DNS. On merges DNS keys and replaces lists. IPv6 is controlled separately. Listener/control ports are forbidden."},
 {"粘贴内容","Paste content"},{"自动识别内容类型","Content type is detected automatically"},{"名称（可选）","Name (optional)"},{"选择或拖放本地 YAML 文件","Choose or drop a local YAML file"},{"取消","Cancel"},{"关闭","Close"},{"粘贴 / 上传","Paste / upload"},{"手动代理","Manual proxy"},{"代理名称","Proxy name"},{"协议","Protocol"},{"地址（IP / 域名）","Host (IP / domain)"},{"端口","Port"},{"用户名（可选）","Username (optional)"},{"密码（可选）","Password (optional)"},{"显示密码","Show password"},{"保存代理","Save proxy"},{"返回粘贴","Back to paste"},{"手动填写 SOCKS5 / HTTP","Enter SOCKS5 / HTTP manually"},{"必填地址和端口；无认证请用户名、密码都留空。","Host and port are required. Leave both auth fields empty for no authentication."},
 {"需要管理员权限","Administrator permission required"},{"以管理员重新启动","Restart as administrator"},{"TUN 需要管理员权限；仅在你确认后请求 Windows UAC。取消将保持断开，不自动切换接管方式。","TUN requires administrator permission. Windows UAC is requested only after confirmation. Cancelling leaves the app disconnected and does not silently switch network modes."},{"已取消管理员重启，保留原网络设置","Administrator restart cancelled; previous network setting retained"},{"已选择 TUN，请点击连接启动","TUN selected. Connect when ready."},{"TUN 需要管理员权限","TUN requires administrator permission"},
 {"检测详情","Latency details"},{"取消检测","Cancel test"},{"正在取消…","Cancelling…"},{"检测已取消","Test cancelled"},{"中位数","Median"},{"失败","Failed"},{"未检测","Not tested"},{"超时或不可用","Timed out or unavailable"},{"全部节点","All nodes"},{"检测全部延迟","Test all"},{"检测本组延迟","Test group"},{"使用代理组 · ","Use group · "},{"自动选择 · ","Automatic · "},{"检测已完成","Test completed"},
 {"未连接","Offline"},{"已连接","Online"},{"连接中","Connecting"},{"检测失败","Test failed"},{"检测失败，请重试","Check failed; retry"},{"操作失败","Operation failed"},{"已就绪","Ready"},{"正在执行其他操作，请稍候。","Another operation is running. Please wait."},{"本地服务尚未就绪。","Local service is not ready."},{"本地服务暂时不可用。","Local service is unavailable."},{"本地服务启动失败，请检查解压文件是否完整。","Local service failed to start. Check that the ZIP was fully extracted."},{"本地服务已退出，请重新启动 Clash Duo。","Local service stopped. Restart Clash Duo."},
 {"本机出口查询失败：","Local exit lookup failed: "},{"。请检查本机联网后重试。",". Check your internet connection and retry."},{"更新检查失败：","Update check failed: "},{"尚未配置软件更新源。请设置可信 HTTPS manifest URL。","No app update source is configured. Set a trusted HTTPS manifest URL."},{"发现新版本；本次仅检查，不自动下载安装。","An update is available. This check does not download or install it."},{"当前版本已是最新或高于发布源。","The current version is up to date or newer than the source."},{"更新源必须是可信 HTTPS manifest 地址。","A trusted HTTPS manifest URL is required."},{"更新源只支持 HTTPS，不能含账号、密码或片段。","Use HTTPS without credentials or a fragment."},{"DNS YAML 无效，请检查缩进、重复键和配置内容。","Invalid DNS YAML. Check indentation and duplicate keys."},{"DNS 配置含不支持的字段；不能设置监听或控制端口。","Unsupported DNS field. Listener/control ports cannot be set."},{"请输入有效代理 IP 或域名，不包含协议或路径。","Enter a valid proxy IP/domain without a scheme or path."},{"端口必须为 1–65535。","Port must be 1–65535."},{"填写密码时必须同时填写用户名；无认证请两项留空。","A password requires a username. Leave both empty for no authentication."},{"代理认证字段无效。","Invalid authentication fields."},{"请先选择要检测的节点或分组。","Select a node or group first."},{"正在进行延迟检测，请等待完成。","A latency test is in progress. Please wait."}
 };
 public static IDictionary<string,string> Dictionary(){return new Dictionary<string,string>(English);}
 public static string T(string text,bool english){if(!english||string.IsNullOrEmpty(text))return text;string value;if(English.TryGetValue(text,out value))return value;if(text.StartsWith("\u5b9e\u65f6\u6d41\u91cf\n"))return "Live traffic"+text.Substring(4);foreach(string prefix in new[]{"本机出口查询失败：","更新检查失败：","当前订阅 · ","流量用量：","到期：","更新："})if(text.StartsWith(prefix)&&English.TryGetValue(prefix,out value))return value+text.Substring(prefix.Length);return text;}
 public static void Preserve(Control control){Bindings.GetValue(control,key=>new Entry()).UserData=true;}
 static void Bind(object target,string key,Func<string> read,Action<string> write,bool english){var entry=Bindings.GetValue(target,keyObject=>new Entry());string text=read()??"",output;if(!entry.Output.TryGetValue(key,out output)||text!=output)entry.Source[key]=text;string source;if(!entry.Source.TryGetValue(key,out source))source=text;output=T(source,english);entry.Output[key]=output;if(text!=output)write(output);}
 public static void Apply(Control control,bool english){var entry=Bindings.GetValue(control,key=>new Entry());var card=control as DuoCard;if(card!=null){Bind(card,"title",()=>card.Title,v=>card.Title=v,english);}if(!entry.UserData&&!(control is TextBox)&&!(control is ComboBox)&&!(control is DuoNodeButton))Bind(control,"text",()=>control.Text,v=>control.Text=v,english);if(!entry.UserData&&!(control is DuoNodeButton)&&control.AccessibleName!=null)Bind(control,"accessible",()=>control.AccessibleName,v=>control.AccessibleName=v,english);var grid=control as DataGridView;if(grid!=null)foreach(DataGridViewColumn column in grid.Columns)Bind(column,"header",()=>column.HeaderText,v=>column.HeaderText=v,english);foreach(Control child in control.Controls)Apply(child,english);}
 public static void ApplyMenu(ContextMenuStrip menu,bool english){if(menu==null)return;foreach(ToolStripItem item in menu.Items)Bind(item,"text",()=>item.Text,v=>item.Text=v,english);}
}
