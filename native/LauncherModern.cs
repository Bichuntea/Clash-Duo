using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

internal sealed class ToggleSwitch : CheckBox {
  public ToggleSwitch(string accessibleName) {
    Appearance = Appearance.Normal; AutoCheck = false; AutoSize = false;
    Size = new Size(78, 38); MinimumSize = Size;
    AccessibleRole = AccessibleRole.CheckButton; AccessibleName = accessibleName;
    TabStop = true; Cursor = Cursors.Hand; Margin = new Padding(0, 5, 12, 5);
  }
  protected override void OnCheckedChanged(EventArgs e) { base.OnCheckedChanged(e); Invalidate(); }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    e.Graphics.Clear(Parent == null ? SystemColors.Control : Parent.BackColor);
    using (var track = new SolidBrush(Checked ? Color.FromArgb(35, 96, 180) : Color.FromArgb(166, 180, 195)))
      e.Graphics.FillRoundedRectangle(track, new Rectangle(2, 3, Width - 4, Height - 6), (Height - 6) / 2);
    int thumb = Height - 12;
    int x = Checked ? Width - thumb - 7 : 7;
    using (var brush = new SolidBrush(Color.White)) e.Graphics.FillEllipse(brush, x, 6, thumb, thumb);
    if (Focused) ControlPaint.DrawFocusRectangle(e.Graphics, new Rectangle(0, 0, Width - 1, Height - 1));
  }
}

internal static class RoundedDrawing {
  public static void FillRoundedRectangle(this Graphics graphics, Brush brush, Rectangle bounds, int radius) {
    using (var path = new GraphicsPath()) {
      int diameter = radius * 2;
      path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 90, 180);
      path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 180);
      path.CloseFigure(); graphics.FillPath(brush, path);
    }
  }
}

internal sealed partial class Launcher {
  readonly FlowLayoutPanel[] nodeLists = new FlowLayoutPanel[2];
  readonly Label[] nodeSummaries = new Label[2];
  readonly ToolTip hints = new ToolTip();
  ToggleSwitch settingsSwitch;

  sealed class SubscriptionDialog : Form {
    public readonly TextBox TitleInput = new TextBox { Dock = DockStyle.Top, Height = 30, Margin = new Padding(0, 3, 0, 8) };
    public readonly TextBox SourceInput = new TextBox { Dock = DockStyle.Fill, Multiline = true, ScrollBars = ScrollBars.Vertical };
    public readonly CheckBox Snapshot = new CheckBox { Text = "使用当前订阅快照", AutoSize = true, Margin = new Padding(12, 9, 0, 0) };
    public SubscriptionDialog(string role, Font font) {
      Text = "添加" + RoleName(role) + "订阅"; Font = font; AutoScaleMode = AutoScaleMode.Dpi;
      MinimumSize = new Size(520, 440); Size = new Size(680, 560); StartPosition = FormStartPosition.CenterParent;
      var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(16), ColumnCount = 1, RowCount = 6, AutoScroll = true };
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 36)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 52));
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 68)); layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 44)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 52));
      layout.Controls.Add(new Label { Text = "订阅名称（可选）", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft }, 0, 0);
      layout.Controls.Add(TitleInput, 0, 1);
      layout.Controls.Add(new Label { Text = "粘贴订阅 URL、节点链接或 Clash/Mihomo YAML；也可从本地选择 YAML。", Dock = DockStyle.Fill, TextAlign = ContentAlignment.TopLeft, Padding = new Padding(0, 8, 0, 0) }, 0, 2);
      layout.Controls.Add(SourceInput, 0, 3);
      var inputActions = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true };
      var file = new Button { Text = "选择 YAML 文件", AutoSize = true };
      file.Click += (s, e) => { using (var picker = new OpenFileDialog { Filter = "YAML 文件|*.yaml;*.yml|所有文件|*.*" }) if (picker.ShowDialog(this) == DialogResult.OK) {
        if (new FileInfo(picker.FileName).Length > 8 * 1024 * 1024) { MessageBox.Show(this, "文件超过 8 MiB 限制。"); return; }
        SourceInput.Text = File.ReadAllText(picker.FileName, Encoding.UTF8);
      } };
      inputActions.Controls.Add(file); if (role == "back") inputActions.Controls.Add(Snapshot);
      layout.Controls.Add(inputActions, 0, 4);
      var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.RightToLeft, WrapContents = false };
      var add = new Button { Text = "添加订阅", AutoSize = true, DialogResult = DialogResult.OK };
      var cancel = new Button { Text = "取消", AutoSize = true, DialogResult = DialogResult.Cancel };
      actions.Controls.Add(add); actions.Controls.Add(cancel); layout.Controls.Add(actions, 0, 5);
      Controls.Add(layout); AcceptButton = add; CancelButton = cancel;
    }
  }

  Label FixedLabel(string value, int height, float fontSize = 10F, bool bold = false) {
    return new Label { Text = value, Dock = DockStyle.Fill, AutoSize = false, AutoEllipsis = true,
      TextAlign = ContentAlignment.MiddleLeft, Height = height, ForeColor = Navy,
      Font = new Font("Microsoft YaHei UI", fontSize, bold ? FontStyle.Bold : FontStyle.Regular) };
  }

  void BuildConnectionModern() {
    var page = Page(0, "首页", "在两栏中直接选择加速节点与落地节点；订阅内容在订阅页管理。");
    page.AutoScroll = true;
    var grid = PageGrid(page, 96, 150, 460, 150, 76);
    grid.Dock = DockStyle.None; grid.AutoSize = false;
    grid.Location = new Point(page.Padding.Left, page.Padding.Top);
    grid.Size = new Size(Math.Max(400, page.ClientSize.Width - page.Padding.Horizontal), 932);
    grid.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;

    var status = new TableLayoutPanel { Dock = DockStyle.Fill, BackColor = Color.White, Padding = new Padding(12), ColumnCount = 1, RowCount = 3 };
    status.RowStyles.Add(new RowStyle(SizeType.Absolute, 46)); status.RowStyles.Add(new RowStyle(SizeType.Absolute, 42)); status.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
    statusLabel = FixedLabel("未连接", 30, 13F, true); routeLabel = FixedLabel("请选择两侧节点", 24); proxyLabel = FixedLabel("系统代理：检查中", 24);
    status.Controls.Add(statusLabel, 0, 0); status.Controls.Add(routeLabel, 0, 1); status.Controls.Add(proxyLabel, 0, 2);
    grid.Controls.Add(status, 0, 1);

    var columns = TwoColumns(page); columns.Padding = new Padding(0, 12, 0, 0);
    for (int i = 0; i < 2; i++) {
      int side = i; string role = side == 0 ? "front" : "back";
      var outer = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, Padding = new Padding(12), Margin = new Padding(0, 0, 8, 0), BorderStyle = BorderStyle.FixedSingle };
      var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 4, Margin = new Padding(0) };
      layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 76)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 64));
      layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 78));
      var heading = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1 };
      heading.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); heading.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 108));
      heading.Controls.Add(FixedLabel(RoleName(role), 44, 14F, true), 0, 0);
      var manage = Button("管理"); manage.AccessibleName = "管理订阅"; manage.Font = new Font("Microsoft YaHei UI", 10F); manage.Dock = DockStyle.Fill; manage.MinimumSize = new Size(0, 38); manage.Margin = new Padding(2, 4, 0, 4);
      manage.Click += (s, e) => ShowPage(2); heading.Controls.Add(manage, 1, 0);
      layout.Controls.Add(heading, 0, 0);
      nodeSummaries[side] = FixedLabel("尚未选择节点", 48); nodeSummaries[side].ForeColor = Muted;
      layout.Controls.Add(nodeSummaries[side], 0, 1);
      var list = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false,
        AutoScroll = true, BackColor = Pale, Padding = new Padding(4) };
      list.Resize += (s, e) => FitNodeButtons(list); nodeLists[side] = list; layout.Controls.Add(list, 0, 2);
      var footerRow = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1 };
      footerRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100)); footerRow.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 130));
      delayLabels[side] = FixedLabel("尚未检测", 54, 10F); footerRow.Controls.Add(delayLabels[side], 0, 0);
      var check = Button("测速"); check.AccessibleName = "检测" + RoleName(role) + "延迟"; check.Font = new Font("Microsoft YaHei UI", 10F); check.Dock = DockStyle.Fill; check.MinimumSize = new Size(0, 42); check.Margin = new Padding(4, 7, 0, 7);
      string kind = role; check.Click += async (s, e) => await Check(kind); footerRow.Controls.Add(check, 1, 0);
      layout.Controls.Add(footerRow, 0, 3); outer.Controls.Add(layout); columns.Controls.Add(outer, side, 0);
    }
    grid.Controls.Add(columns, 0, 2);

    var modeRow = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true, Padding = new Padding(2, 12, 0, 0) };
    modeRow.Controls.Add(Label("路由模式", 11, true));
    modeChooser = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 125, Font = bodyFont, Margin = new Padding(8, 0, 14, 0) };
    modeChooser.Items.AddRange(new object[] { "规则", "全局", "直连" }); modeChooser.SelectedIndex = 0;
    modeChooser.SelectedIndexChanged += async (s, e) => {
      if (loadingMode || port <= 0) return;
      string mode = new[] { "rule", "global", "direct" }[modeChooser.SelectedIndex];
      await RunAction(async () => { await Api("/mode", new { mode }); await RefreshState(); ShowInfo(mode == "direct" ? "直连模式绕过链式出口；诊断仍可单独检测所选链路。" : "路由模式已切换。"); }, "正在切换路由模式…");
      await RefreshState();
    };
    modeRow.Controls.Add(modeChooser);
    chainDelayLabel = Label("完整链路：尚未检测", 10); chainDelayLabel.MaximumSize = new Size(200, 0); modeRow.Controls.Add(chainDelayLabel);
    var chainCheck = Button("检测完整链路"); chainCheck.Click += async (s, e) => await Check("chain"); modeRow.Controls.Add(chainCheck);
    var ipCheck = Button("检测出口 IP"); ipCheck.Click += async (s, e) => await Check("ip"); modeRow.Controls.Add(ipCheck);
    grid.Controls.Add(modeRow, 0, 3);

    var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = true, Padding = new Padding(2, 9, 0, 0) };
    connectSwitch = new ToggleSwitch("连接开关");
    connectSwitch.Click += async (s, e) => {
      await RunAction(async () => {
        if (Flag(state, "connected")) await Api("/disconnect", new { });
        else await Api("/connect", new { catalog = true, overrideProxy = overrideProxy.Checked });
        await RefreshState();
      }, Flag(state, "connected") ? "正在断开…" : "正在连接…");
      await RefreshState();
    };
    actions.Controls.Add(connectSwitch); actions.Controls.Add(Label("连接", 11, true));
    overrideProxy = new CheckBox { Text = "允许替换现有系统代理", AutoSize = true, Margin = new Padding(22, 12, 0, 0), Font = bodyFont };
    actions.Controls.Add(overrideProxy); grid.Controls.Add(actions, 0, 4);
  }

  void FitNodeButtons(FlowLayoutPanel list) {
    int width = Math.Max(180, list.ClientSize.Width - list.Padding.Horizontal - SystemInformation.VerticalScrollBarWidth - 6);
    foreach (Control control in list.Controls) control.Width = width;
  }

  void BuildManagementModern() {
    var page = Page(2, "订阅", "添加、刷新或移除订阅；在首页选择其中的节点。");
    var grid = PageGrid(page, 96, 0); var columns = TwoColumns(page);
    for (int i = 0; i < 2; i++) {
      string role = i == 0 ? "front" : "back";
      var column = Stack(); column.Resize += (s, e) => FitCards(column); managementLists[i] = column;
      columns.Controls.Add(column, i, 0);
      var add = Button("添加订阅", true); add.Click += async (s, e) => await AddSubscription(role);
      AddLine(column, Row(Label(RoleName(role) + "订阅", 14, true), add));
    }
    grid.Controls.Add(columns, 0, 1);
  }

  void BuildSettingsModern() {
    var page = Page(3, "设置", "管理 Windows 系统代理；退出应用时会恢复此前设置。");
    var grid = PageGrid(page, 96, 0);
    var stack = Stack(); stack.Resize += (s, e) => FitCards(stack); grid.Controls.Add(stack, 0, 1);
    var card = Card(); card.Height = 320;
    var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 5 };
    layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 60)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 50));
    layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 75)); layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 50));
    layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
    layout.Controls.Add(FixedLabel("系统代理", 42, 15F, true), 0, 0);
    settingsProxy = FixedLabel("状态检查中", 34, 11F); layout.Controls.Add(settingsProxy, 0, 1);
    var toggleRow = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
    settingsSwitch = new ToggleSwitch("系统代理开关");
    settingsSwitch.Click += async (s, e) => {
      bool desired = !settingsSwitch.Checked;
      await RunAction(async () => { await Api("/proxy", new { enabled = desired, overrideProxy = settingsOverride.Checked }); await RefreshState(); }, desired ? "正在启用系统代理…" : "正在恢复系统代理…");
      await RefreshState();
    };
    toggleRow.Controls.Add(settingsSwitch); toggleRow.Controls.Add(Label("启用系统代理", 11, true));
    layout.Controls.Add(toggleRow, 0, 2);
    settingsOverride = new CheckBox { Text = "允许替换现有系统代理", AutoSize = true, Font = bodyFont };
    layout.Controls.Add(settingsOverride, 0, 3);
    var note = FixedLabel("仅接管当前用户的 WinINet 代理；关闭或异常退出后会尝试恢复原设置。", 48);
    layout.Controls.Add(note, 0, 4); card.Controls.Add(layout); AddCard(stack, card, 320);
    AddLine(stack, Label("数据目录：" + Path.Combine(root, "data"), 10));
  }

  void RenderCatalogModern() {
    string signature = new JavaScriptSerializer().Serialize(Get(state, "items")) + Str(state, "selectedFrontId") + Str(state, "selectedBackId");
    if (signature == catalogSignature) return;
    catalogSignature = signature;
    var entries = Items(Get(state, "items")).Select(Map).Where(item => item != null).ToArray();
    for (int i = 0; i < 2; i++) {
      int side = i; string role = side == 0 ? "front" : "back";
      var selected = entries.FirstOrDefault(item => Str(item, "id") == Str(state, SelectedKey(role)));
      string summary = selected == null ? "尚未选择节点，请先添加订阅。" : Str(selected, "label") + " · " + Str(selected, "selectedName");
      nodeSummaries[side].Text = summary; hints.SetToolTip(nodeSummaries[side], summary);
      delayLabels[side].Text = "尚未检测";
      var nodes = nodeLists[side]; nodes.SuspendLayout();
      foreach (Control old in nodes.Controls.Cast<Control>().ToArray()) { nodes.Controls.Remove(old); old.Dispose(); }
      int count = 0;
      foreach (var item in entries.Where(value => Str(value, "role") == role)) {
        string id = Str(item, "id"), label = Str(item, "label"), error = Str(item, "error");
        var itemNodes = Items(Get(item, "nodes")).Select(Map).Where(value => value != null).ToArray();
        if (itemNodes.Length > 0) {
          var group = new Label { Text = label, AutoSize = false, Height = 28,
            TextAlign = ContentAlignment.MiddleLeft, ForeColor = Muted,
            Font = new Font("Microsoft YaHei UI", 9F), Margin = new Padding(0, 3, 0, 3) };
          hints.SetToolTip(group, label); nodes.Controls.Add(group);
        }
        foreach (var node in itemNodes) {
          string name = Str(node, "name"), title = label + "  ·  " + name;
          bool chosen = id == Str(state, SelectedKey(role)) && name == Str(item, "selectedName");
          var button = new Button { Text = (chosen ? "●  " : "○  ") + name, AccessibleName = title,
            AccessibleDescription = chosen ? "已选择" : "按回车选择", AutoSize = false, Height = 52,
            TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true, FlatStyle = FlatStyle.Flat,
            BackColor = chosen ? Color.FromArgb(222, 236, 253) : Color.White, ForeColor = chosen ? Blue : Navy,
            Font = bodyFont, Margin = new Padding(0, 0, 0, 5), Enabled = String.IsNullOrEmpty(error) };
          button.FlatAppearance.BorderColor = chosen ? Blue : Color.FromArgb(211, 221, 233);
          hints.SetToolTip(button, title + (error == "" ? "" : " · " + error));
          button.Click += async (s, e) => await RunAction(async () => {
            await Api("/item/select", new { id, name }); await RefreshState();
            ShowInfo(RoleName(role) + "已选择：" + name);
          }, "正在选择节点…");
          nodes.Controls.Add(button); count++;
        }
      }
      if (count == 0) nodes.Controls.Add(new Label { Text = "暂无可选节点。请前往订阅页添加或刷新。", AutoSize = false, Height = 76,
        TextAlign = ContentAlignment.MiddleCenter, ForeColor = Muted, Font = new Font("Microsoft YaHei UI", 10F), Margin = new Padding(4, 8, 4, 4) });
      nodes.ResumeLayout(); FitNodeButtons(nodes);
      var list = managementLists[side];
      while (list.Controls.Count > 1) { Control old = list.Controls[list.Controls.Count - 1]; list.Controls.Remove(old); old.Dispose(); }
      foreach (var item in entries.Where(value => Str(value, "role") == role)) RenderManagementEntry(list, item);
      FitCards(list);
    }
  }

  void RenderManagementEntry(FlowLayoutPanel list, Dictionary<string, object> item) {
    var card = Card(); card.Height = 205; string id = Str(item, "id");
    var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3 };
    layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 52)); layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
    layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 64));
    string title = Str(item, "label"), details = Str(item, "origin") + " · " + Items(Get(item, "nodes")).Count() + " 个节点";
    if (!String.IsNullOrEmpty(Str(item, "error"))) details += " · " + Str(item, "error");
    var heading = FixedLabel(title, 38, 12F, true); var description = FixedLabel(details, 60);
    hints.SetToolTip(heading, title); hints.SetToolTip(description, details);
    layout.Controls.Add(heading, 0, 0); layout.Controls.Add(description, 0, 1);
    var actions = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
    var refresh = Button("刷新"); refresh.MinimumSize = new Size(90, 38); refresh.Click += async (s, e) => await RunAction(async () => {
      var result = await Api("/item/refresh", new { id }); await RefreshState();
      var updated = Map(Get(result, "item")); if (!String.IsNullOrEmpty(Str(updated, "error"))) ShowError(Str(updated, "error"));
      else ShowInfo("订阅已刷新。");
    }, "正在刷新订阅…");
    var remove = Button("移除"); remove.MinimumSize = new Size(90, 38); remove.Click += async (s, e) => await RunAction(async () => {
      await Api("/item/remove", new { id }); await RefreshState(); ShowInfo("订阅已移除。");
    }, "正在移除订阅…");
    actions.Controls.Add(refresh); actions.Controls.Add(remove); layout.Controls.Add(actions, 0, 2);
    card.Controls.Add(layout); AddCard(list, card, 205);
  }
}
