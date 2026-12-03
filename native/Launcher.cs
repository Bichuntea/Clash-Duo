using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed partial class Launcher : Form {
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);
  static readonly Color Navy = Color.FromArgb(27, 45, 69), Blue = Color.FromArgb(35, 96, 180), Muted = Color.FromArgb(80, 96, 115), Pale = Color.FromArgb(242, 246, 251);
  readonly string root = AppDomain.CurrentDomain.BaseDirectory;
  readonly Panel content = new Panel { Dock = DockStyle.Fill, BackColor = Pale };
  readonly Label footer = new Label { Dock = DockStyle.Bottom, Height = 42, Padding = new Padding(18, 9, 0, 0), BackColor = Color.White };
  readonly Panel[] pages = new Panel[4];
  readonly Button[] navigation = new Button[4];
  readonly FlowLayoutPanel[] connectionLists = new FlowLayoutPanel[2];
  readonly FlowLayoutPanel[] managementLists = new FlowLayoutPanel[2];
  readonly Label[] currentLabels = new Label[2];
  readonly Label[] currentSummaries = new Label[2];
  readonly Label[] delayLabels = new Label[2];
  Label statusLabel, proxyLabel, routeLabel, ruleSummary, ruleDetail, settingsProxy, chainDelayLabel, logStatusLabel;
  CheckBox connectSwitch, pauseLogs;
  ComboBox modeChooser, logFilter;
  TabControl ruleTabs;
  DataGridView ruleGrid;
  TextBox ruleSearch, logText;
  CheckBox overrideProxy, settingsOverride;
  Process child;
  int port;
  string token, lastError, catalogSignature;
  bool closing, busy, refreshing, loadingMode;
  readonly Timer stateTimer = new Timer { Interval = 3500 };
  readonly Timer logTimer = new Timer { Interval = 1300 };
  long logCursor;
  readonly List<Dictionary<string, object>> allRules = new List<Dictionary<string, object>>();
  Dictionary<string, object> state = new Dictionary<string, object>();
  readonly Font bodyFont = new Font("Microsoft YaHei UI", 12F, FontStyle.Regular);
  readonly Font titleFont = new Font("Microsoft YaHei UI", 19F, FontStyle.Bold);
  readonly Font cardFont = new Font("Microsoft YaHei UI", 12F, FontStyle.Bold);

  static Dictionary<string, object> Map(object value) { return value as Dictionary<string, object>; }
  static object Get(Dictionary<string, object> value, string key) { object result; return value != null && value.TryGetValue(key, out result) ? result : null; }
  static string Str(Dictionary<string, object> value, string key) { return Convert.ToString(Get(value, key)) ?? ""; }
  static bool Flag(Dictionary<string, object> value, string key) { return Get(value, key) is bool && (bool)Get(value, key); }
  static IEnumerable<object> Items(object value) { var sequence = value as IEnumerable; return sequence == null ? new object[0] : sequence.Cast<object>(); }
  static string RoleName(string role) { return role == "front" ? "加速节点" : "落地节点"; }
  static string SelectedKey(string role) { return role == "front" ? "selectedFrontId" : "selectedBackId"; }

  Label Label(string text, float size = 11F, bool bold = false) {
    return new Label { Text = text, AutoSize = true, MaximumSize = new Size(1000, 0), ForeColor = Navy,
      Font = new Font("Microsoft YaHei UI", size, bold ? FontStyle.Bold : FontStyle.Regular), Margin = new Padding(0, 4, 0, 4) };
  }
  Button Button(string text, bool primary = false) {
    var button = new Button { Text = text, AutoSize = true, MinimumSize = new Size(112, 40), Padding = new Padding(10, 3, 10, 3),
      FlatStyle = FlatStyle.Flat, BackColor = primary ? Blue : Color.White, ForeColor = primary ? Color.White : Navy,
      Font = bodyFont, Margin = new Padding(0, 5, 10, 5) };
    button.FlatAppearance.BorderColor = primary ? Blue : Color.FromArgb(202, 215, 230);
    return button;
  }
  FlowLayoutPanel Stack() { return new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, Padding = new Padding(18) }; }
  Panel Card() { return new Panel { BackColor = Color.White, Padding = new Padding(16), Margin = new Padding(0, 0, 0, 14), BorderStyle = BorderStyle.FixedSingle }; }
  static void FitCards(FlowLayoutPanel list) {
    foreach (Control control in list.Controls) control.Width = Math.Max(260, list.ClientSize.Width - list.Padding.Horizontal - SystemInformation.VerticalScrollBarWidth - 4);
  }
  void AddCard(FlowLayoutPanel list, Panel card, int height) { card.Height = height; list.Controls.Add(card); FitCards(list); }
  FlowLayoutPanel CardBody(Panel card) {
    var body = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = false };
    card.Controls.Add(body); return body;
  }
  void AddLine(FlowLayoutPanel list, Control control) { list.Controls.Add(control); }
  FlowLayoutPanel Row(params Control[] controls) {
    var row = new FlowLayoutPanel { FlowDirection = FlowDirection.LeftToRight, WrapContents = false, AutoSize = true, Margin = new Padding(0, 4, 0, 0) };
    row.Controls.AddRange(controls); return row;
  }

  public Launcher() {
    Text = "Clash Duo"; Icon = new Icon(Path.Combine(root, "source", "native", "ClashDuo.ico"));
    AutoScaleMode = AutoScaleMode.Dpi; Font = bodyFont;
    MinimumSize = new Size(1080, 730); Size = new Size(1280, 940); StartPosition = FormStartPosition.CenterScreen;
    BackColor = Pale;
    var header = new Panel { Dock = DockStyle.Top, Height = 74, BackColor = Navy, Padding = new Padding(24, 12, 0, 0) };
    var name = new Label { Text = "Clash Duo", Dock = DockStyle.Left, Width = 250, ForeColor = Color.White, Font = new Font("Microsoft YaHei UI", 18F, FontStyle.Bold), TextAlign = ContentAlignment.MiddleLeft };
    header.Controls.Add(name);
    var sidebar = new Panel { Dock = DockStyle.Left, Width = 206, BackColor = Color.White, Padding = new Padding(14, 22, 14, 14) };
    var nav = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 330, FlowDirection = FlowDirection.TopDown, WrapContents = false };
    string[] labels = { "首页", "订阅", "规则", "设置" };
    for (int i = 0; i < labels.Length; i++) {
      int index = i;
      navigation[i] = Button(labels[i]); navigation[i].Width = 166; navigation[i].Height = 52;
      navigation[i].Click += async (s, e) => { int pageIndex = new[] { 0, 2, 1, 3 }[index]; ShowPage(pageIndex); if (pageIndex == 1 && port > 0) await RunAction(RefreshRules, "正在读取规则…"); }; nav.Controls.Add(navigation[i]);
    }
    sidebar.Controls.Add(nav);
    var exit = Button("退出应用"); exit.Dock = DockStyle.Bottom; exit.Click += (s, e) => Close(); sidebar.Controls.Add(exit);
    footer.ForeColor = Muted; footer.Text = "正在启动本地服务…";
    Controls.Add(content); Controls.Add(sidebar); Controls.Add(footer); Controls.Add(header);
    BuildConnectionModern(); BuildRules(); BuildManagementModern(); BuildSettingsModern(); ShowPage(0);
    stateTimer.Tick += async (s, e) => { if (!closing && !busy && !refreshing && port > 0 && token != null) try { await RefreshState(); } catch { ShowError("本地服务状态暂不可用。"); } };
    logTimer.Tick += async (s, e) => { if (!closing && !busy && port > 0 && ruleTabs.SelectedIndex == 1 && !pauseLogs.Checked) try { await RefreshLogs(); } catch { logStatusLabel.Text = "日志流暂不可用。"; } };
    Shown += (s, e) => StartClient(); FormClosing += (s, e) => StopClient();
  }
  Panel Page(int index, string title, string subtitle) {
    var page = new Panel { Dock = DockStyle.Fill, BackColor = Pale, Visible = false, Padding = new Padding(24) };
    var head = new Panel { Dock = DockStyle.Top, Height = 112 };
    var titleLabel = Label(title, 20, true); titleLabel.Location = new Point(0, 0); head.Controls.Add(titleLabel);
    var caption = Label(subtitle, 11); caption.ForeColor = Muted; caption.Location = new Point(2, 60); head.Controls.Add(caption);
    page.Tag = head; content.Controls.Add(page); pages[index] = page; return page;
  }
  void ShowPage(int index) {
    for (int i = 0; i < pages.Length; i++) if (pages[i] != null) {
      pages[i].Visible = i == index;
      int navIndex = new[] { 0, 2, 1, 3 }[i];
      navigation[navIndex].BackColor = i == index ? Pale : Color.White;
      navigation[navIndex].ForeColor = i == index ? Blue : Navy;
    }
    pages[index].BringToFront();
  }
  TableLayoutPanel TwoColumns(Control parent) {
    var table = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1, BackColor = Pale };
    table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50)); table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
    table.RowStyles.Add(new RowStyle(SizeType.Percent, 100)); return table;
  }
  TableLayoutPanel PageGrid(Panel page, params int[] heights) {
    var grid = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = heights.Length, Margin = new Padding(0), Padding = new Padding(0) };
    grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
    foreach (int height in heights) grid.RowStyles.Add(height == 0 ? new RowStyle(SizeType.Percent, 100) : new RowStyle(SizeType.Absolute, height));
    page.Controls.Add(grid); grid.Controls.Add((Control)page.Tag, 0, 0); return grid;
  }
  void BuildConnection() {
    var page = Page(0, "首页", "选择两侧节点后开启链式代理；订阅在“订阅”页面管理。");
    page.AutoScroll = true;
    var grid = PageGrid(page, 92, 150, 240, 64, 78);
    grid.Dock = DockStyle.Top; grid.AutoSize = true; grid.AutoSizeMode = AutoSizeMode.GrowAndShrink;
    var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true, Padding = new Padding(4) };
    connectSwitch = new CheckBox { Appearance = Appearance.Button, Text = "○ 连接开关：关闭", AutoSize = true,
      MinimumSize = new Size(220, 48), TextAlign = ContentAlignment.MiddleCenter, FlatStyle = FlatStyle.Flat,
      BackColor = Color.White, ForeColor = Navy, Font = bodyFont, Margin = new Padding(0, 5, 14, 5) };
    connectSwitch.Click += async (s, e) => await RunAction(async () => {
      if (Flag(state, "connected")) await Api("/disconnect", new { });
      else await Api("/connect", new { catalog = true, overrideProxy = overrideProxy.Checked });
      await RefreshState();
    }, Flag(state, "connected") ? "正在断开…" : "正在连接…");
    overrideProxy = new CheckBox { Text = "确认替换其他程序的系统代理", AutoSize = true, Margin = new Padding(12, 18, 0, 0) };
    actions.Controls.Add(connectSwitch); actions.Controls.Add(overrideProxy);
    var modeRow = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true, Padding = new Padding(4, 12, 0, 0) };
    modeRow.Controls.Add(Label("代理模式", 12, true));
    modeChooser = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 185, Font = bodyFont, Margin = new Padding(12, 0, 15, 0) };
    modeChooser.Items.AddRange(new object[] { "规则", "全局", "直连" }); modeChooser.SelectedIndex = 0;
    modeChooser.SelectedIndexChanged += async (s, e) => {
      if (loadingMode || port <= 0) return;
      string mode = new[] { "rule", "global", "direct" }[modeChooser.SelectedIndex];
      await RunAction(async () => { await Api("/mode", new { mode }); await RefreshState();
        chainDelayLabel.Text = mode == "direct" ? "直连模式绕过链路" : "链路延迟：未检测";
        ShowInfo(mode == "direct" ? "直连模式绕过链式节点。" : "代理模式已切换。"); }, "正在切换代理模式…");
      await RefreshState();
    };
    modeRow.Controls.Add(modeChooser);
    chainDelayLabel = Label("链路延迟：未检测", 11); modeRow.Controls.Add(chainDelayLabel);
    var chainCheck = Button("检测链路延迟"); chainCheck.Click += async (s, e) => await Check("chain"); modeRow.Controls.Add(chainCheck);
    var ipCheck = Button("检测出口 IP"); ipCheck.Click += async (s, e) => await Check("ip"); modeRow.Controls.Add(ipCheck);
    var status = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, Padding = new Padding(16) };
    var statusBody = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false };
    statusLabel = Label("未连接", 14, true); statusBody.Controls.Add(statusLabel);
    routeLabel = Label("请选择加速节点和落地节点", 10); statusBody.Controls.Add(routeLabel);
    proxyLabel = Label("系统代理：检查中", 10); statusBody.Controls.Add(proxyLabel); status.Controls.Add(statusBody);
    var columns = TwoColumns(page);
    for (int i = 0; i < 2; i++) {
      string role = i == 0 ? "front" : "back";
      var column = Stack(); column.Resize += (s, e) => FitCards(column); connectionLists[i] = column;
      columns.Controls.Add(column, i, 0);
      var manage = Button("订阅管理"); manage.Click += (s, e) => ShowPage(2);
      AddLine(column, Row(Label(RoleName(role), 15, true), manage));
      var current = Card(); var body = CardBody(current); AddLine(body, Label("已选订阅 / 节点", 10, true));
      currentLabels[i] = Label("尚未选择", 13, true); AddLine(body, currentLabels[i]);
      currentSummaries[i] = Label("前往订阅页面添加并选择节点。", 10); currentSummaries[i].MaximumSize = new Size(460, 0); AddLine(body, currentSummaries[i]);
      delayLabels[i] = Label(RoleName(role) + "延迟：未检测", 11); AddLine(body, delayLabels[i]);
      var check = Button("测延迟"); string kind = role; check.Click += async (s, e) => await Check(kind); AddLine(body, check);
      AddCard(column, current, 240);
    }
    grid.Controls.Add(status, 0, 1); grid.Controls.Add(columns, 0, 2);
    grid.Controls.Add(modeRow, 0, 3); grid.Controls.Add(actions, 0, 4);
  }
  void BuildManagement() {
    var page = Page(2, "订阅", "分别管理加速与落地订阅；添加、刷新、移除并选择具体节点。");
    var grid = PageGrid(page, 112, 0);
    var columns = TwoColumns(page);
    for (int i = 0; i < 2; i++) {
      string role = i == 0 ? "front" : "back";
      var column = Stack(); column.Resize += (s, e) => FitCards(column); managementLists[i] = column;
      columns.Controls.Add(column, i, 0);
      var add = Button("添加订阅", true); add.Click += async (s, e) => await AddSubscription(role);
      AddLine(column, Row(Label(RoleName(role) + "订阅", 15, true), add));
    }
    grid.Controls.Add(columns, 0, 1);
  }
  void BuildRules() {
    var page = Page(1, "规则与日志", "查看实际分流规则及 Mihomo 实时日志；断线时保留当前规则快照。");
    var grid = PageGrid(page, 112, 0);
    ruleTabs = new TabControl { Dock = DockStyle.Fill, Font = bodyFont };
    var rulesPage = new TabPage("规则") { BackColor = Pale, Padding = new Padding(10) };
    var logsPage = new TabPage("日志") { BackColor = Pale, Padding = new Padding(10) };
    ruleTabs.TabPages.Add(rulesPage); ruleTabs.TabPages.Add(logsPage); grid.Controls.Add(ruleTabs, 0, 1);
    var rulesLayout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3 };
    rulesLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 96)); rulesLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 58));
    rulesLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100)); rulesPage.Controls.Add(rulesLayout);
    var explanation = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false };
    ruleSummary = Label("尚未选择加速节点", 14, true); explanation.Controls.Add(ruleSummary);
    ruleDetail = Label("选择加速订阅后查看规则；连接后显示 Mihomo 正在使用的规则。", 10);
    explanation.Controls.Add(ruleDetail); rulesLayout.Controls.Add(explanation, 0, 0);
    var searchRow = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
    searchRow.Controls.Add(Label("搜索类型 / 条件 / 目标", 10));
    ruleSearch = new TextBox { Width = 360, Font = bodyFont, Margin = new Padding(10, 3, 12, 0) };
    ruleSearch.TextChanged += (s, e) => ApplyRuleFilter(); searchRow.Controls.Add(ruleSearch);
    var refresh = Button("刷新规则"); refresh.Click += async (s, e) => await RunAction(RefreshRules, "正在读取规则…"); searchRow.Controls.Add(refresh);
    rulesLayout.Controls.Add(searchRow, 0, 1);
    ruleGrid = new DataGridView { Dock = DockStyle.Fill, ReadOnly = true, AllowUserToAddRows = false, AllowUserToDeleteRows = false,
      RowHeadersVisible = false, MultiSelect = false, SelectionMode = DataGridViewSelectionMode.FullRowSelect,
      AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill, BackgroundColor = Color.White, BorderStyle = BorderStyle.None,
      Font = bodyFont, ColumnHeadersHeight = 42, RowTemplate = { Height = 40 } };
    ruleGrid.Columns.Add("index", "序号"); ruleGrid.Columns.Add("type", "规则类型");
    ruleGrid.Columns.Add("payload", "匹配条件"); ruleGrid.Columns.Add("target", "目标");
    ruleGrid.Columns[0].FillWeight = 12; ruleGrid.Columns[1].FillWeight = 22;
    ruleGrid.Columns[2].FillWeight = 42; ruleGrid.Columns[3].FillWeight = 24;
    rulesLayout.Controls.Add(ruleGrid, 0, 2);
    var logsLayout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3 };
    logsLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 62)); logsLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42));
    logsLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100)); logsPage.Controls.Add(logsLayout);
    var logActions = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
    logFilter = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 130, Font = bodyFont, Margin = new Padding(0, 8, 12, 0) };
    logFilter.Items.AddRange(new object[] { "全部", "信息", "警告", "错误" }); logFilter.SelectedIndex = 0;
    logFilter.SelectedIndexChanged += async (s, e) => { logCursor = 0; logText.Clear(); if (!pauseLogs.Checked && port > 0) await RefreshLogs(); };
    pauseLogs = new CheckBox { Text = "暂停", AutoSize = true, Margin = new Padding(8, 16, 10, 0) };
    var clear = Button("清空"); clear.Click += async (s, e) => await RunAction(async () => {
      var result = await Api("/logs/clear", new { }); logCursor = Convert.ToInt64(Get(result, "latest")); logText.Clear(); ShowInfo("日志显示已清空。");
    }, "正在清空日志…");
    logActions.Controls.Add(logFilter); logActions.Controls.Add(pauseLogs); logActions.Controls.Add(clear);
    logsLayout.Controls.Add(logActions, 0, 0);
    logStatusLabel = Label("未连接；实时日志将在连接后显示。", 10); logsLayout.Controls.Add(logStatusLabel, 0, 1);
    logText = new TextBox { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Both,
      WordWrap = false, Font = bodyFont, BackColor = Color.White }; logsLayout.Controls.Add(logText, 0, 2);
    ruleTabs.SelectedIndexChanged += async (s, e) => { if (ruleTabs.SelectedIndex == 1 && port > 0 && !pauseLogs.Checked) await RefreshLogs(); };
  }
  void BuildSettings() {
    var page = Page(3, "设置", "管理 Windows 系统代理；断开或退出时恢复此前设置。");
    var grid = PageGrid(page, 112, 0);
    var stack = Stack(); stack.Resize += (s, e) => FitCards(stack); grid.Controls.Add(stack, 0, 1);
    var card = Card(); var body = CardBody(card);
    AddLine(body, Label("系统代理", 15, true)); settingsProxy = Label("检查中", 11); AddLine(body, settingsProxy);
    settingsOverride = new CheckBox { Text = "确认替换其他程序的系统代理", AutoSize = true }; AddLine(body, settingsOverride);
    var enable = Button("启用系统代理", true); enable.Click += async (s, e) => await RunAction(async () => { await Api("/proxy", new { enabled = true, overrideProxy = settingsOverride.Checked }); await RefreshState(); }, "正在启用代理…");
    var disable = Button("恢复此前代理"); disable.Click += async (s, e) => await RunAction(async () => { await Api("/proxy", new { enabled = false }); await RefreshState(); }, "正在恢复代理…");
    AddLine(body, Row(enable, disable));
    var note = Label("只接管当前用户的 WinINet 系统代理。异常退出后，下次启动会尝试恢复。", 10);
    note.MaximumSize = new Size(620, 0); AddLine(body, note);
    AddCard(stack, card, 340);
    AddLine(stack, Label("本地数据目录：" + Path.Combine(root, "data"), 10));
  }
  sealed class EntryDialog : Form {
    public readonly TextBox TitleInput = new TextBox { Dock = DockStyle.Top };
    public readonly TextBox SourceInput = new TextBox { Dock = DockStyle.Fill, Multiline = true, ScrollBars = ScrollBars.Vertical };
    public readonly CheckBox Snapshot = new CheckBox { Text = "仅使用当前订阅快照（不在连接前刷新）", AutoSize = true };
    public EntryDialog(string role, Font font) {
      Text = "添加" + RoleName(role) + "订阅"; Font = font; AutoScaleMode = AutoScaleMode.Dpi;
      MinimumSize = new Size(650, 610); Size = new Size(760, 660); StartPosition = FormStartPosition.CenterParent;
      var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(18), RowCount = 6, ColumnCount = 1 };
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 36));
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 60)); layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 42)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 54));
      layout.Controls.Add(new Label { Text = "名称（可选）", AutoSize = true }, 0, 0); layout.Controls.Add(TitleInput, 0, 1);
      layout.Controls.Add(new Label { Text = "粘贴订阅 URL、节点链接或 Clash/Mihomo YAML；也可选择本地 YAML 文件。", Dock = DockStyle.Fill }, 0, 2);
      layout.Controls.Add(SourceInput, 0, 3);
      var row = new FlowLayoutPanel { Dock = DockStyle.Fill };
      var file = new Button { Text = "选择 YAML 文件", AutoSize = true };
      file.Click += (s, e) => { using (var picker = new OpenFileDialog { Filter = "YAML 文件|*.yaml;*.yml|所有文件|*.*" }) if (picker.ShowDialog(this) == DialogResult.OK) {
        if (new FileInfo(picker.FileName).Length > 8 * 1024 * 1024) { MessageBox.Show(this, "文件超过 8 MiB 限制。"); return; }
        SourceInput.Text = File.ReadAllText(picker.FileName, Encoding.UTF8);
      } };
      row.Controls.Add(file); if (role == "back") row.Controls.Add(Snapshot); layout.Controls.Add(row, 0, 4);
      var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.RightToLeft };
      var add = new Button { Text = "添加并解析", AutoSize = true, DialogResult = DialogResult.OK };
      var cancel = new Button { Text = "取消", AutoSize = true, DialogResult = DialogResult.Cancel };
      actions.Controls.Add(add); actions.Controls.Add(cancel); layout.Controls.Add(actions, 0, 5);
      Controls.Add(layout); AcceptButton = add; CancelButton = cancel;
    }
  }
  async Task AddSubscription(string role) {
    string input, label; bool snapshot;
    using (var dialog = new SubscriptionDialog(role, bodyFont)) {
      if (dialog.ShowDialog(this) != DialogResult.OK) return;
      input = dialog.SourceInput.Text; label = dialog.TitleInput.Text; snapshot = dialog.Snapshot.Checked;
    }
    await RunAction(async () => { await Api("/item/add", new { role, input, label, snapshot }); await RefreshState(); ShowPage(0); ShowInfo(RoleName(role) + "订阅已添加，请在首页选择节点。"); }, "正在解析订阅…");
  }
  void RenderCatalog() {
    string signature = new JavaScriptSerializer().Serialize(Get(state, "items")) + Str(state, "selectedFrontId") + Str(state, "selectedBackId");
    if (signature == catalogSignature) return;
    catalogSignature = signature;
    var entries = Items(Get(state, "items")).Select(Map).Where(x => x != null).ToArray();
    for (int i = 0; i < 2; i++) {
      string role = i == 0 ? "front" : "back";
      var chosen = entries.FirstOrDefault(item => Str(item, "id") == Str(state, SelectedKey(role)));
      currentLabels[i].Text = chosen == null ? "尚未选择" : Str(chosen, "label") + "  ·  " + Str(chosen, "selectedName");
      currentSummaries[i].Text = chosen == null ? "前往订阅页面添加并选择节点。" :
        Str(chosen, "origin") + "  ·  " + Items(Get(chosen, "nodes")).Count() + " 个可选节点" +
        (String.IsNullOrEmpty(Str(chosen, "error")) ? "" : "  ·  " + Str(chosen, "error"));
      delayLabels[i].Text = RoleName(role) + "延迟：未检测";
      var list = managementLists[i];
      while (list.Controls.Count > 1) { Control old = list.Controls[list.Controls.Count - 1]; list.Controls.Remove(old); old.Dispose(); }
      foreach (var item in entries.Where(value => Str(value, "role") == role)) RenderEntry(list, item, true);
      FitCards(list); FitCards(connectionLists[i]);
    }
  }
  void RenderEntry(FlowLayoutPanel list, Dictionary<string, object> item, bool manage) {
    var card = Card(); var body = CardBody(card); string id = Str(item, "id");
    var title = Label(Str(item, "label") + (Flag(item, "selected") ? "  ✓ 已选" : ""), 12, true); AddLine(body, title);
    AddLine(body, Label(Str(item, "origin") + "  ·  " + Items(Get(item, "nodes")).Count() + " 个节点", 10));
    string error = Str(item, "error");
    if (!String.IsNullOrEmpty(error)) { var warning = Label(error, 10); warning.ForeColor = Color.FromArgb(166, 54, 54); AddLine(body, warning); }
    var choice = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 280, Font = bodyFont,
      Margin = new Padding(0, 8, 0, 16), Name = (manage ? "Manage" : "Connect") + Str(item, "role") + "Nodes" };
    foreach (var value in Items(Get(item, "nodes"))) { var node = Map(value); if (node != null) choice.Items.Add(Str(node, "name")); }
    string selected = Str(item, "selectedName");
    if (choice.Items.Contains(selected)) choice.SelectedItem = selected; else if (choice.Items.Count == 1) choice.SelectedIndex = 0;
    AddLine(body, choice);
    var select = Button("选择节点", true); select.Margin = new Padding(0, 12, 0, 6);
    select.Click += async (s, e) => await RunAction(async () => {
      if (choice.SelectedItem == null) throw new Exception("请从卡片中选择具体节点。");
      await Api("/item/select", new { id, name = Convert.ToString(choice.SelectedItem) }); await RefreshState();
      ShowInfo(RoleName(Str(item, "role")) + "已选择。连接前会检查订阅更新与节点名称。");
    }, "正在选择节点…");
    var controls = new List<Control> { select };
    if (manage) {
      var refresh = Button("刷新"); refresh.Click += async (s, e) => await RunAction(async () => {
        var result = await Api("/item/refresh", new { id }); await RefreshState();
        var updated = Map(Get(result, "item")); if (!String.IsNullOrEmpty(Str(updated, "error"))) ShowError(Str(updated, "error"));
        else ShowInfo("订阅已刷新。");
      }, "正在刷新订阅…");
      var remove = Button("移除"); remove.Click += async (s, e) => await RunAction(async () => {
        await Api("/item/remove", new { id }); await RefreshState(); ShowInfo("订阅已移除。");
      }, "正在移除订阅…");
      controls.Add(refresh); controls.Add(remove);
    }
    foreach (Control action in controls) AddLine(body, action);
    AddCard(list, card, manage ? (String.IsNullOrEmpty(error) ? 350 : 390) : (String.IsNullOrEmpty(error) ? 230 : 270));
  }
  async Task RefreshRules() {
    var rules = await Api("/rules", new { });
    ruleSummary.Text = Flag(rules, "connected") ? "Mihomo 正在使用的规则" : Flag(rules, "frontSelected") ? "已导入规则快照（当前断线）" : "尚未选择加速节点";
    ruleDetail.Text = "规则 " + Str(rules, "ruleCount") + " 条 · 提供者 " + Str(rules, "ruleProviderCount") + " 个 · " + Str(rules, "explanation");
    allRules.Clear(); foreach (object item in Items(Get(rules, "entries"))) { var map = Map(item); if (map != null) allRules.Add(map); }
    ApplyRuleFilter();
  }
  void ApplyRuleFilter() {
    if (ruleGrid == null) return;
    string query = ruleSearch.Text.Trim(); ruleGrid.Rows.Clear();
    foreach (var rule in allRules) {
      string type = Str(rule, "type"), payload = Str(rule, "payload"), target = Str(rule, "target");
      if (query.Length > 0 && (type + " " + payload + " " + target).IndexOf(query, StringComparison.OrdinalIgnoreCase) < 0) continue;
      ruleGrid.Rows.Add(Str(rule, "index"), type, payload, target);
    }
  }
  async Task RefreshLogs() {
    var result = await Api("/logs?since=" + logCursor);
    logStatusLabel.Text = !Flag(result, "connected") ? "当前断线；连接后显示实时日志。" :
      Flag(result, "streamActive") ? "正在接收 Mihomo 实时日志。" : "内核已连接，日志流暂未就绪。";
    string level = logFilter.SelectedIndex == 1 ? "info" : logFilter.SelectedIndex == 2 ? "warning" : logFilter.SelectedIndex == 3 ? "error" : "";
    foreach (object value in Items(Get(result, "entries"))) {
      var entry = Map(value); if (entry == null) continue;
      logCursor = Math.Max(logCursor, Convert.ToInt64(Get(entry, "seq")));
      if (level != "" && Str(entry, "level") != level) continue;
      logText.AppendText(Str(entry, "time") + "  " + Str(entry, "level").ToUpperInvariant() + "  " + Str(entry, "message") + Environment.NewLine);
    }
    if (logText.TextLength > 45000) logText.Text = logText.Text.Substring(logText.TextLength - 35000);
    logText.SelectionStart = logText.TextLength; logText.ScrollToCaret();
  }
  async Task Check(string kind) {
    Label metric = kind == "front" ? delayLabels[0] : kind == "back" ? delayLabels[1] : kind == "chain" ? chainDelayLabel : null;
    if (metric != null) metric.Text = "正在检测…";
    await RunAction(async () => {
      try {
        var result = await Api("/check", new { kind });
        if (metric != null) metric.Text = Str(result, "message");
        ShowInfo(Str(result, "message"));
      } catch (Exception error) {
        if (metric != null) metric.Text = error.Message;
        throw;
      }
    }, "正在检测链路…");
  }
  async Task RefreshState() {
    if (refreshing) return; refreshing = true;
    try {
      state = await Api("/state");
      bool connected = Flag(state, "connected");
      statusLabel.Text = connected ? "● 已连接" : "○ 未连接";
      statusLabel.ForeColor = connected ? Color.FromArgb(20, 132, 88) : Navy;
      connectSwitch.Checked = connected; connectSwitch.AccessibleDescription = connected ? "已连接，按空格断开" : "已断开，按空格连接";
      string mode = Str(state, "mode"); int modeIndex = mode == "global" ? 1 : mode == "direct" ? 2 : 0;
      loadingMode = true; if (modeChooser.SelectedIndex != modeIndex) modeChooser.SelectedIndex = modeIndex; loadingMode = false;
      routeLabel.Text = mode == "direct" ? "直连模式：本机 → 目标（绕过加速与落地节点）" :
        "本机  →  " + (Str(state, "frontName") == "" ? "未选择加速节点" : Str(state, "frontName")) + "  →  " +
        (Str(state, "backName") == "" ? "未选择落地节点" : Str(state, "backName")) + "  →  目标";
      string proxy = Str(state, "systemProxy");
      string proxyText = proxy == "OURS" ? "已启用" : proxy == "OFF" ? "已关闭" : proxy == "CONFLICT" ? "其他程序正在使用" : "状态未知";
      proxyLabel.Text = "Windows 系统代理：" + proxyText; settingsProxy.Text = "当前状态：" + proxyText;
      if (settingsSwitch != null) { settingsSwitch.Checked = proxy == "OURS"; settingsSwitch.AccessibleDescription = proxy == "OURS" ? "已启用，按空格关闭系统代理" : "已关闭，按空格启用系统代理"; }
      RenderCatalogModern();
      string error = Str(state, "lastError"); if (error != "" && error != lastError) ShowError(error); lastError = error;
    } finally { refreshing = false; }
  }
  async Task<Dictionary<string, object>> Api(string path, object payload = null) {
    if (port <= 0 || String.IsNullOrEmpty(token)) throw new Exception("本地服务尚未就绪。");
    return await Task.Run(() => {
      var serializer = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
      var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + path);
      request.Method = payload == null ? "GET" : "POST"; request.Headers["X-Lian-Token"] = token;
      request.Timeout = 35000; request.ReadWriteTimeout = 35000; request.Proxy = null;
      if (payload != null) { byte[] bytes = Encoding.UTF8.GetBytes(serializer.Serialize(payload)); request.ContentType = "application/json"; request.ContentLength = bytes.Length; using (var stream = request.GetRequestStream()) stream.Write(bytes, 0, bytes.Length); }
      try { using (var response = (HttpWebResponse)request.GetResponse()) using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) return serializer.Deserialize<Dictionary<string, object>>(reader.ReadToEnd()); }
      catch (WebException error) {
        if (error.Response != null) using (error.Response) using (var reader = new StreamReader(error.Response.GetResponseStream(), Encoding.UTF8)) {
          try { var data = serializer.Deserialize<Dictionary<string, object>>(reader.ReadToEnd()); throw new Exception(Str(data, "error")); } catch (ArgumentException) { }
        }
        throw new Exception("本地服务请求失败，请检查客户端是否仍在运行。");
      }
    });
  }
  async Task RunAction(Func<Task> action, string progress) {
    if (busy) return; busy = true; Cursor = Cursors.WaitCursor; footer.Text = progress;
    try { await action(); } catch (Exception error) { ShowError(error.Message); }
    finally { busy = false; Cursor = Cursors.Default; if (footer.Text == progress) ShowInfo("操作完成。"); }
  }
  void ShowInfo(string message) { footer.ForeColor = Muted; footer.Text = message; }
  void ShowError(string message) { footer.ForeColor = Color.FromArgb(166, 54, 54); footer.Text = message; }
  void OnUi(Action action) { try { if (!closing && IsHandleCreated && !IsDisposed) BeginInvoke(action); } catch { } }
  void StartClient() {
    try {
      MigrateLegacyData();
      string node = Path.Combine(root, "node.exe"), script = Path.Combine(root, "src", "native-service.js");
      if (!File.Exists(node) || !File.Exists(script)) throw new FileNotFoundException();
      var info = new ProcessStartInfo(node, "\"" + script + "\"") { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
        RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
      info.EnvironmentVariables["LIAN_LAUNCHER_PID"] = Process.GetCurrentProcess().Id.ToString();
      child = new Process { StartInfo = info, EnableRaisingEvents = true };
      child.OutputDataReceived += (s, e) => { if (e.Data == null) return;
        if (e.Data.StartsWith("IPC_PORT=")) int.TryParse(e.Data.Substring(9), out port);
        if (e.Data.StartsWith("IPC_TOKEN=")) token = e.Data.Substring(10);
        if (port > 0 && token != null) OnUi(() => BeginService()); };
      child.Exited += (s, e) => { if (!closing) RestoreProxy(); OnUi(() => { content.Enabled = false; ShowError("本地服务已退出。系统代理恢复已尝试，请重启客户端。"); }); };
      child.Start(); child.BeginOutputReadLine(); child.BeginErrorReadLine();
    } catch { ShowError("启动失败。请检查分发包文件是否完整。"); }
  }
  void MigrateLegacyData() {
    var current = new DirectoryInfo(root);
    if (!String.Equals(current.Name, "ClashDuo-Client", StringComparison.OrdinalIgnoreCase) || current.Parent == null) return;
    string previous = Path.Combine(current.Parent.FullName, "LianChain-Client", "data");
    if (!Directory.Exists(previous)) return;
    string destination = Path.Combine(root, "data");
    Directory.CreateDirectory(destination);
    foreach (string file in new[] { "subscriptions.json", "mode.txt", "source.yaml", "front-name.txt", "import-notice.txt" }) {
      string from = Path.Combine(previous, file), to = Path.Combine(destination, file);
      if (File.Exists(from) && !File.Exists(to)) try { File.Copy(from, to); }
        catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
  }
  async void BeginService() { try { await RefreshState(); stateTimer.Start(); logTimer.Start(); ShowInfo("已就绪。请选择两侧节点；订阅在左侧“订阅”页面管理。"); } catch { ShowError("本地服务未能启动，请退出后重试。"); } }
  void StopClient() {
    closing = true; stateTimer.Stop(); logTimer.Stop();
    try { if (child != null && !child.HasExited) { child.StandardInput.WriteLine("shutdown"); if (!child.WaitForExit(5000)) {
      var kill = Process.Start(new ProcessStartInfo("taskkill.exe", "/T /F /PID " + child.Id) { UseShellExecute = false, CreateNoWindow = true }); kill.WaitForExit(3000);
    } } } catch { }
    RestoreProxy();
  }
  void RestoreProxy() {
    try { string helper = Path.Combine(root, "ProxySettings.exe"), snapshot = Path.Combine(root, "data", "proxy-state.bin");
      if (File.Exists(helper) && File.Exists(snapshot)) { var restore = Process.Start(new ProcessStartInfo(helper, "restore 17890 \"" + snapshot + "\"") { UseShellExecute = false, CreateNoWindow = true }); restore.WaitForExit(3000); }
    } catch { }
  }
  [STAThread] static void Main() {
    bool created; byte[] hash;
    using (var sha = SHA256.Create()) hash = sha.ComputeHash(Encoding.UTF8.GetBytes(AppDomain.CurrentDomain.BaseDirectory.ToLowerInvariant()));
    string mutexName = "Local\\ClashDuoDesktop_" + BitConverter.ToString(hash, 0, 8).Replace("-", "");
    using (var mutex = new System.Threading.Mutex(true, mutexName, out created)) {
      if (!created) { foreach (Process process in Process.GetProcessesByName("ClashDuo")) try {
        if (String.Equals(process.MainModule.FileName, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase)) { ShowWindow(process.MainWindowHandle, 9); SetForegroundWindow(process.MainWindowHandle); break; }
      } catch { } return; }
      Application.EnableVisualStyles(); Application.Run(new Launcher());
    }
  }
}
