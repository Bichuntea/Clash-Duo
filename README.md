<p align="center">
  <img src="native/assets/logo/clash-duo-brand.png" width="90" alt="Clash Duo 猫猫标志">
</p>

<h1 align="center">Clash Duo</h1>

<p align="center"><strong>一个同时支持普通代理与链式代理的 Windows 便携客户端。</strong></p>

<p align="center">
  <a href="https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-win-x64.zip"><strong>下载 1.0.0 · Windows x64</strong></a>
  · <a href="https://github.com/Bichuntea/Clash-Duo/releases">查看发行版</a>
  · <a href="#三步开始">快速开始</a>
</p>

<p align="center">
  <img src="docs/images/首页链式.png" width="800" alt="Clash Duo 首页，展示已连接状态、出口 IP、加速节点与落地节点">
</p>

> 界面截图使用演示数据。便携包提供客户端与运行组件，连接时请导入自己的订阅或节点。

## 项目简介

Clash Duo 将订阅、节点选择、连接路径、测速、出口 IP、规则和日志集中在一个窗口内。普通模式适合直接使用一组节点。需要分别管理加速入口与落地出口时，可切换到链式模式，在首页查看两个节点及其延迟。

| 你想做什么 | 对应功能 |
| --- | --- |
| 快速使用现有订阅 | 导入订阅，选择普通模式和一个节点即可连接 |
| 分别管理入口与出口 | 加速订阅、落地订阅独立管理，首页显示完整路径 |
| 对比候选节点 | 节点列表支持单测和一键全测，结果可保留 |
| 确认实际出口 | 查看 IPv4、IPv6 与归属详情，支持隐藏 IP 和自动刷新 |
| 排查连接问题 | 在同一页切换实际规则和实时日志，查看匹配目标和运行消息 |

## 三步开始

1. 下载 [Windows x64 便携包](https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-win-x64.zip)，**完整解压**后运行 `ClashDuo.exe`。第一次启动时，程序会从包内准备运行组件。
2. 打开「订阅」，点击「添加」。支持订阅链接、节点链接、粘贴 YAML、导入 YAML 文件，也可手动录入 HTTP 或 SOCKS5 节点。
3. 返回首页。普通模式选择一个加速节点或分组。链式模式分别选择加速节点和落地节点。初次使用可选「系统代理」，然后点击「连接」。

**系统要求**为 Windows 10 或 11 x64、.NET Framework 4.6.2 或更高版本。玻璃界面使用 Microsoft Edge WebView2 Runtime。运行时不可用时，客户端会进入兼容界面。

## 普通模式与链式模式

| 模式 | 连接路径 | 使用场景 |
| --- | --- | --- |
| 普通模式 | 本机 → 加速节点 → 目标网站 | 日常使用一份订阅，快速在节点和分组之间切换 |
| 链式模式 | 本机 → 加速节点 → 落地节点 → 目标网站 | 分别选择入口和出口，并独立维护两组订阅 |

「普通 / 链式」决定**连接经过几个节点**，「系统代理 / 虚拟网卡」决定**本机流量怎样进入客户端**。连接后还可以按用途选择「规则」「全局」或「直连」。

| 接管方式 | 使用说明 |
| --- | --- |
| 系统代理 | 适用于遵循 Windows 系统代理设置的应用，便于首次配置 |
| 虚拟网卡（TUN） | 用于需要虚拟网卡接管的场景，首次安装组件时由 Windows 管理员确认 |

## 界面预览

### 两组订阅，分别管理

链式模式分别列出加速订阅和落地订阅。可以添加、刷新、移除，或设为当前订阅。窗口较窄时，页面自动重新排列。

<p align="center"><img src="docs/images/订阅管理.png" width="900" alt="链式订阅管理页面，分栏显示加速订阅与落地订阅"></p>

### 节点和链路延迟

节点选择窗口可单测或一键全测。独立节点测速使用对应节点。完整链路检测在已建立的连接上测量响应延迟。延迟测试默认一次，可在设置中调整并保留结果。

<p align="center"><img src="docs/images/节点测速.png" width="800" alt="节点选择窗口显示分组、节点和延迟结果"></p>

### 规则、日志和设置

规则与日志共享同一个页面。可以搜索规则或日志，浏览旧日志时可暂停跟随，随后回到最新。设置页集中管理接管与启动、DNS、IPv6、测速、TUN 组件与更新。

| 实时日志 | 设置 |
| --- | --- |
| <img src="docs/images/规则与日志.png" width="560" alt="规则与日志页面的实时日志列表"> | <img src="docs/images/设置.png" width="560" alt="宽屏设置页的双栏卡片布局"> |

## 安装 TUN 与日常更新

- **安装 TUN**　在首页选择「虚拟网卡」，按提示确认安装。以后可以直接选择已安装的虚拟网卡，也可以从「设置 → TUN 组件」卸载。
- **更新客户端**　在「设置 → 版本与更新」点击「检查软件」。发现新版后可下载经 SHA-256 校验的便携包，解压后启动新版。
- **更新 Mihomo**　点击「检查内核」。系统代理使用的 Mihomo 可以在断开连接后手动更新。TUN 服务使用随包校验的固定 Mihomo v1.19.33。
- **迁移数据**　退出旧版，再按[便携版使用说明](docs/PORTABLE_GUIDE.md)迁移订阅、偏好和模式。使用后的 `data` 目录可能包含订阅链接和代理凭据，请仅在本机保管。

## 项目方案

```mermaid
flowchart LR
    A["Windows 桌面窗口<br/>WebView2 界面"] --> B["本地 Node.js 服务<br/>管理订阅、测速与状态"]
    B --> C["系统代理<br/>Mihomo 核心"]
    B --> D["受限本机通道<br/>TUN 服务与固定 Mihomo 核心"]
    C --> E["选定的节点或链路"]
    D --> E
```

Windows 桌面外壳负责窗口、托盘与原生交互。WebView2 加载随包页面，本地服务维护订阅与状态，Mihomo 执行代理连接。TUN 组件通过受限的本机服务接管流量。订阅和偏好保存在便携目录，客户端界面无需从远端网页加载。

| 目录 | 内容 |
| --- | --- |
| `native/` | Windows 窗口、托盘、TUN 组件与 WebView2 页面 |
| `src/` | 本机服务、订阅处理、路由生成、测速和更新 |
| `test/` | 订阅、规则、测速、更新与 TUN 测试 |
| `scripts/` | Windows 便携版构建脚本 |

对应版本源码可从[源码附件](https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-source.zip)下载。正式便携构建依赖已校验的基础包、WebView2 SDK 和地理规则文件，路径与校验值见[构建脚本](scripts/build-glass-client.mjs)。第三方组件、源码及许可文件见随包说明。

## 反馈问题

欢迎在 [问题反馈区](https://github.com/Bichuntea/Clash-Duo/issues) 提交复现步骤。请注明客户端版本、Windows 版本、普通或链式模式，以及系统代理或 TUN。附截图或错误信息时，请遮盖订阅链接、代理密码和完整出口 IP。
