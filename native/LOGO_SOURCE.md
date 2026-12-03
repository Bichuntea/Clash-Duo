# 正式Logo来源

2026-11-04用户交付：Figma文件MpQhjhQuxs0EDIudEioe80，品牌149:13，运行时族224:1470。按design/logo/UI_HANDOFF.md与ui-handoff.json使用猫形、普通/链式主体和状态角标。

品牌使用交付的透明clash-duo-brand-preview.png，无状态角标，保留画布和比例。ICO包含16/20/24/32/40/48/64/128/256九种尺寸。

托盘使用route-normal-body.svg / route-chain-body.svg和badge-*.svg，均共享256×256画布，不裁切重定位。Error > Connecting > Connected > Disconnected；Degraded资产保留，没有真实分段信号时不显示。

assets/logo/ 含客户端使用的 SVG 与 PNG。构建脚本会移除 Figma 导出附带的全画布 #F5F5F5 底板，保留猫形路径并恢复透明背景。默认用交付的透明 PNG 生成品牌图像和 ICO。原始导出与修改方法见[品牌素材维护说明](../design/logo/README.md)。

小托盘使用Standard原图缩小，待独立QA核对16px观感，未冒称Small/Tray专用变体。品牌不随状态改变，托盘角标按真实运行状态。

0.3.1 验收时，18 个运行时 SVG 与原始导出相比仅移除了匹配的全画布底板。原始导出及其 SHA-256 见[资产校验清单](../design/logo/asset-checksums.json)。
