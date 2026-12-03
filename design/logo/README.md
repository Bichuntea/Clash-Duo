# Clash Duo Logo design

## 从仓库修改品牌素材

| 素材 | 可编辑源 | 发布或运行文件 |
| --- | --- | --- |
| 原始猫形 Logo、反色及单色版本 | [18 份原始 SVG 与透明预览](assets/) | [Logo 与状态图标](../../native/assets/logo/) |
| 普通／链式状态与托盘角标 | [交接说明](UI_HANDOFF.md)与 [SVG 原始导出](assets/) | [Logo 与状态图标](../../native/assets/logo/) |
| Windows 程序与安装包图标 | 品牌 SVG 和透明 PNG | [ClashDuo.ico](../../native/ClashDuo.ico) |
| README 玻璃横幅 | [可编辑 HTML 和 CSS](readme-banner.html) | [横幅 PNG](../../docs/images/clash-duo-residential-banner.png) |

从仓库根目录执行以下命令即可由现有交付素材重新生成图标。品牌构建依赖单独安装在本目录。

```powershell
pnpm --dir design/logo install --frozen-lockfile
pnpm --dir design/logo run build
```

修改主标 SVG 后，用 `pnpm --dir design/logo run build --brand-from-svg` 同步更新透明交付预览、客户端 PNG 和 ICO。修改其他图标时直接运行普通构建命令。修改完成后，运行 `pnpm --dir design/logo run verify` 更新校验清单，并将源素材、校验清单及生成文件放在同一次提交中。

编辑横幅 HTML 后，用 Chromium 浏览器以 1200 × 380 CSS 像素打开，按 2 倍像素密度截图导出 2400 × 760 的 PNG，覆盖上表中的横幅文件。README 顶部独立的猫形 Logo 使用客户端品牌 PNG。

## Figma 设计记录

The human-selected direction is a split cat silhouette with enlarged, rounded chain-link eyes and narrowed inner connections. The icon itself contains no text.

- [Figma review sheet](https://www.figma.com/design/MpQhjhQuxs0EDIudEioe80/lian?node-id=156-690)
- Page: `Logo · Clash Duo` (`124:2`). Other UI pages were not modified.
- 4 base logo variants, 9 connection variants, 18 monochrome tray variants, 5 capture/routing previews.
- Review uses shared component instances and editable vectors, with ten additional switching examples; no bitmap fills.

## Color

| Role | Color |
|---|---|
| Graphite | `#20262D` |
| Brand sage | `#62966C` |
| Connecting | `#365674` |
| Connected | `#207B54` |
| Partial chain failure | `#A47727` |
| Error | `#A63E45` |
| Disconnected | `#606B75` |

`Clash Duo / Logo` variables alias compatible existing neutral UI tokens; sage and amber are logo-specific additions. Existing UI variables were not changed.

## State mapping

Switching refinement (2026-11-04): runtime components now compose a shared `Runtime body` instance and an independent `Runtime badge` instance. The body color and location stay fixed across connection states; only the badge changes. Standard and tray badges share center `(196,196)`, diameter `112/256`, 90% field opacity and fully opaque symbols. The global-route symbol uses a lighter internal stroke to preserve its details.

The `Clash Duo / Switchable icon` component exposes `Main mark` (instance swap), `Badge` (instance swap), and `Show badge` (boolean). Swap pickers prefer the matching part libraries. Existing `Connection`, `Tray` and `Mode preview` variants keep their IDs and their Route/State/Tone/Mode controls. Ten property-switch examples on the review sheet verify fixed canvas and layer alignment, including hiding the badge. See `switching-state.json` for exact current IDs and validation.

When integrating, use connection status as the primary badge. Capture and routing modes belong in the tooltip/menu or a dedicated larger preview; do not stack multiple badges or overwrite an error with a mode glyph. Honor the last mode selection and show the confirmed connection result. These interaction conventions are design guidance; application wiring is not part of this design task.

Normal route: separate eye loops. Chain route: linked eye loops.

- Disconnected: gray + minus.
- Connecting: blue-gray + open arc. This is a static design; runtime rotation is optional and should respect reduced motion.
- Connected: green + check.
- Chain degraded: amber + exclamation. Only use when actual per-hop health confirms partial failure.
- Error: dark red + cross.

System proxy / TUN capture and Rule / Global / Direct routing are independent settings, shown as separate mode previews. Direct routing does not mean disconnected. On small tray icons, show the highest-priority connection status; use tooltips and menus for full settings. Do not stack several tiny badges.

## Sizes and handoff

Refined on 2026-11-04: linked-eye upper contours use smooth Bezier ribbons with tapered necks and a clear central gap. Lower-right badges are independent vector components. Their unified diameter is 112 units on the 256-unit runtime mark, or 14 px on the 32 px tray master (7 px when rendered at 16 px). Badge glyphs are enlarged and heavier. Badge fields use 90% opacity; glyphs stay fully opaque. Runtime cat geometry uses a 94% body scale, or 90% in the tray variant, allowing a slight translucent badge overlap; the stable brand mark keeps its original scale.

Transparent 256-unit SVG geometry is in `figma-logo-source.js`. Small tray geometry uses heavier strokes and omits the mouth. The review includes 16, 24, 32, 48 and 256 logical-pixel specimens and light/dark comparisons.

The desktop shortcut remains the stable brand logo. Runtime variants belong to the window, taskbar and tray. Final production ICO/PNG exports still need pixel-grid calibration and verification at Windows scaling factors. This task does not integrate the logo with application code.

`figma-state.json` records exact component and variable IDs. The two `*.figma.js` scripts are Figma Plugin API source, not standalone Node programs. The build helpers were adapted from the Figma skill's component/variable patterns. Use `read-figma-source.cjs` when transporting their text through a terminal that cannot preserve Unicode.
