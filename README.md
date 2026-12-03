<p align="center">
  <img src="native/assets/logo/clash-duo-brand.png" width="90" alt="Clash Duo 猫猫标志">
</p>

<h1 align="center">Clash Duo</h1>

<p align="center"><strong>为链式代理打造的 Windows 客户端，让加速入口和落地出口各自可选、路径可见。</strong></p>

<p align="center">
  <a href="https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-win-x64-setup.exe"><strong>下载 1.0.0 · Windows x64 安装版</strong></a>
  · <a href="https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-win-x64.zip">便携版</a>
  · <a href="https://github.com/Bichuntea/Clash-Duo/releases">查看发行版</a>
  · <a href="#三步开始">快速开始</a>
</p>

<p align="center">
  <img src="docs/images/首页链式.png" width="800" alt="Clash Duo 首页，展示已连接状态、出口 IP、加速节点与落地节点">
</p>

> 界面截图使用演示数据。安装包提供客户端与运行组件，连接时请导入自己的订阅或节点。

## 项目简介

Clash Duo 以链式模式为主要使用方式。加速入口与落地出口各自管理、各自选择，首页直接显示当前路径、独立延迟、完整链路延迟和出口 IP。只用一个节点时，也可以切换到普通模式。

| 你想做什么 | 对应功能 |
| --- | --- |
| 分别管理入口与出口 | 加速订阅、落地订阅独立管理，首页显示完整路径 |
| 对比候选节点 | 节点列表支持单测和一键全测，结果可保留 |
| 确认实际出口 | 查看 IPv4、IPv6 与归属详情，支持隐藏 IP 和自动刷新 |
| 排查连接问题 | 在同一页切换实际规则和实时日志，查看匹配目标和运行消息 |
| 使用单个节点 | 切换普通模式，选择一组订阅中的节点即可连接 |

## 三步开始

1. 下载并运行 [Windows x64 安装程序](https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-win-x64-setup.exe)，完成后从开始菜单打开 Clash Duo。使用便携版时，请完整解压后运行 `ClashDuo.exe`。
2. 在「订阅」里分别添加加速订阅和落地订阅。支持订阅链接、节点链接、粘贴 YAML、导入 YAML 文件，也可手动录入 HTTP 或 SOCKS5 节点。
3. 返回首页，选择「链式模式」，分别选定加速与落地节点，再点击「连接」。只准备了一组节点时，可选择普通模式。初次使用可以选择「系统代理」。

**系统要求**为 Windows 10 或 11 x64、.NET Framework 4.6.2 或更高版本。玻璃界面使用 Microsoft Edge WebView2 Runtime。运行时不可用时，客户端会进入兼容界面。

## 链式模式与普通模式

| 模式 | 连接路径 | 使用场景 |
| --- | --- | --- |
| 链式模式 | 本机 → 加速节点 → 落地节点 → 目标网站 | 分别选择入口和出口，并独立维护两组订阅 |
| 普通模式 | 本机 → 加速节点 → 目标网站 | 日常使用一份订阅，快速在节点和分组之间切换 |

「链式 / 普通」决定**连接经过几个节点**，「系统代理 / 虚拟网卡」决定**本机流量怎样进入客户端**。连接后还可以按用途选择「规则」「全局」或「直连」。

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

## 网络如何工作

应用流量通过系统代理或 TUN 进入本机 Mihomo。需要代理的流量在链式模式下先到加速节点，再由落地节点访问目标；普通模式经过一个节点。界面展示当前路径、测速和出口信息，订阅与偏好保存在本机。

[下载对应版本的源码](https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.0/ClashDuo-1.0.0-source.zip)

## 反馈问题

欢迎在 [问题反馈区](https://github.com/Bichuntea/Clash-Duo/issues) 提交复现步骤。请注明客户端版本、Windows 版本、链式或普通模式，以及系统代理或 TUN。附截图或错误信息时，请遮盖订阅链接、代理密码和完整出口 IP。
