# Logo → 全部 Figma UI 资产交接

核验日期：2026-11-04。仅核查和导出已有定稿，本次没有修改 Figma 节点或 Logo 设计。

## 默认替换占位 ∞

侧栏、标题区、启动页等**品牌展示位默认使用 `149:13`（Brand，无角标）**。同文件内优先创建其组件实例，保留关联；缩放保持 1:1，不拉伸、不裁掉透明安全区。

- SVG：`design/logo/assets/clash-duo-brand.svg`
- 透明 PNG 预览：`design/logo/assets/clash-duo-brand-preview.png`（512 × 512）
- 深色背景用 `149:21` / `clash-duo-reverse.svg`；单色用 `149:29` / `clash-duo-mono-dark.svg` 或 `149:37` / `clash-duo-mono-light.svg`。
- 品牌位不因连接状态改变，也不默认带“已连接”角标。运行状态展示位才用下列状态组件。
- 玻璃、模糊、透光等效果由 UI 容器承载；Logo 本身沿用现有纯色矢量。保留角标已有的 90% 底色不透明度，避免再次降低整枚图标透明度影响识别。

## 权威节点

文件：`MpQhjhQuxs0EDIudEioe80`，独立 Page：`124:2`（Logo · Clash Duo）。

| 内容 | Node ID | 组件属性 |
|---|---|---|
| [完整设计稿](https://www.figma.com/design/MpQhjhQuxs0EDIudEioe80/lian?node-id=156-690) | `156:690` | 1440 × 3329 展示 Frame |
| [图标切换区](https://www.figma.com/design/MpQhjhQuxs0EDIudEioe80/lian?node-id=225-1350) | `225:1350` | 1344 × 556，十组切换示例 |
| 主标族 | `149:45` | `Style=Brand / Reverse / MonoDark / MonoLight` |
| 普通／链式连接状态 | `149:145` | `Route=Normal / Chain`；`State=Disconnected / Connecting / Connected / Error`；Chain 另有 `Degraded` |
| 单色托盘 | `149:326` | 同上，另有 `Tone=Dark / Light`；主组件 32 × 32，可缩放为 16 / 24 |
| 系统代理等模式预览 | `149:384` | `Mode=System / TUN / Rule / Global / Direct` |
| 共享猫形 | `224:850` | `Route=Normal / Chain`；`Tone=Color / Dark / Light`；`Detail=Standard / Small` |
| 独立角标 | `224:1037` | `Symbol=Disconnected / Connecting / Connected / Degraded / Error / System / TUN / Rule / Global / Direct`；`Tone=Color / Dark / Light` |
| [可组合图标](https://www.figma.com/design/MpQhjhQuxs0EDIudEioe80/lian?node-id=224-1470) | `224:1470` | 见下方实际属性键 |

**Tone 的含义是图形颜色**：Dark 为深色图形，用于浅底；Light 为白色图形，用于深底。Small 为加粗、无嘴的托盘细节版本。

组合组件 `224:1470` 的真实属性键：

```js
{
  'Main mark#224:0': '<Runtime body 的组件 ID>',
  'Badge#224:1': '<Runtime badge 的组件 ID>',
  'Show badge#224:2': false // 品牌式展示时关闭
}
```

该组合组件的原始默认值为 Chain / Color / Standard 猫形 `224:775`、Connected / Color 角标 `224:863`、Show badge=true。**因此不要把它的原始默认实例直接作为品牌位；品牌位直接选 `149:13` 更合适。** 普通猫形 Standard / Color 为 `224:760`。

## 运行组件与角标 ID

| 状态 | 普通模式 | 链式模式 | 独立彩色角标 |
|---|---|---|---|
| 未连接 | `149:46` | `149:90` | `224:851` |
| 连接中 | `149:57` | `149:101` | `224:857` |
| 已连接 | `149:68` | `149:112` | `224:863` |
| 单段异常 | 无此普通模式变体 | `149:123` | `224:869` |
| 连接失败 | `149:79` | `149:134` | `224:875` |

| 模式 | 完整预览组件 | 独立彩色角标 |
|---|---|---|
| 系统代理 | `149:327` | `224:881` |
| TUN | `149:339` | `224:888` |
| 规则 | `149:350` | `224:894` |
| 全局 | `149:361` | `224:900` |
| 直连 | `149:373` | `224:907` |

无角标展示：品牌位用 `149:13`；需要保留普通／链式猫形差异的运行展示，可用共享猫形，或关闭组合组件的 Show badge。

角标优先级：**Error > Degraded > Connecting > Connected > Disconnected**。系统代理 / TUN 属于接管方式，Rule / Global / Direct 属于路由模式，均独立于连接状态。模式角标只在专门的模式预览中使用；小托盘只放一个状态角标，其他信息放提示与菜单。Direct 不等于断开。Degraded 必须有实际分段健康结果，不能仅因单次 IP 查询失败就显示。

## 可复用导出

`assets/` 下已从 Figma 原节点直接导出 18 个 SVG，均为透明 `viewBox="0 0 256 256"`，无文字、无位图嵌入：

- `clash-duo-brand.svg`、`clash-duo-reverse.svg`、`clash-duo-mono-dark.svg`、`clash-duo-mono-light.svg`
- `route-normal-body.svg`、`route-chain-body.svg`：无角标运行猫形，已含定稿缩放和留白。
- `normal-connected.svg`、`chain-connected.svg`：完整连接示例。
- `badge-{disconnected,connecting,connected,degraded,error,system,tun,rule,global,direct}.svg`：十种独立彩色角标。

组合 SVG 时，猫形和角标应在同一个 256 × 256 画布的 `(0,0)` 对齐叠放，**不要按可见内容裁切角标再重新定位**。角标圆心 `(196,196)`、直径 `112`，底色 90% 不透明，内部符号实色。小尺寸正式实现优先复用 Figma 的 Small / Tray 组件，避免把 Standard 版本直接缩小后当作像素校准完成品。

完整机器可读节点与资产路径：[ui-handoff.json](ui-handoff.json)。共享猫形、角标及组合属性映射：[switching-state.json](switching-state.json)。校验哈希：[asset-checksums.json](asset-checksums.json)。本次未接入客户端，也未修改其他 UI Page；后续由 UI 对话应用。
