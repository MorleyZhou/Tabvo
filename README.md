# Tabvo

侧边栏宿主 + 新标签页工作台。一个全新、无账号、本地优先的浏览器扩展项目。

本次交付 **P0**，不自动进入 P1。实现依据是本目录的 `Tabvo.fig` 和 `assets/`，没有使用其他项目代码，也没有桌面应用或完整浏览器。

## 运行与安装

需要 Node.js 22.12 或更新版本（Vite 8 的实际最低要求）。

```sh
npm ci
npm run build:all
```

| 浏览器       | 加载目录              | 本地安装                                                                        |
| ------------ | --------------------- | ------------------------------------------------------------------------------- |
| Chrome 116+  | `.output/chrome-mv3`  | `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序                       |
| Edge         | `.output/edge-mv3`    | `edge://extensions` → 开发人员模式 → 加载解压缩的扩展                           |
| Firefox 121+ | `.output/firefox-mv3` | `about:debugging#/runtime/this-firefox` → 临时载入附加组件 → 选择 manifest.json |

Firefox 临时加载在浏览器退出后移除，正式分发需要签名；本项目没有上架商店。Edge 的具体版本组合与 Firefox 原生 UI 仍需实机人工验收，见 [P0 验收记录](docs/P0-ACCEPTANCE.md)。Chrome 116 是主动打开侧栏所需 `sidePanel.open()` 的最低版本，不把 114 的基础侧栏支持等同于 `open()` 支持。[Chrome 官方文档](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)

开发与打包：

```sh
npm run dev                 # Chrome 开发
npm run dev:firefox         # Firefox 开发
npm run build:edge
npm run zip                 # Chrome 包
npm run zip:firefox          # Firefox 包
npm run zip:edge             # Edge 包
```

打开新标签页即可进入整屏组件网格。首页没有固定页眉、页脚、命令卡片或会话卡片。右键空白处可添加/编辑组件、打开侧栏、设置、快速命令和本机会话；Cmd/Ctrl+K 也可打开命令。搜索框左侧选择 DuckDuckGo、Google 或 Bing，Enter 搜索或打开完整 HTTP(S) 网址。点击便笺卡片在工作台阅读正文，再点“编辑便笺”编辑；“工作台”返回网格首页。侧栏只有收藏与组件列表，便笺列表不展示正文或摘要。工具栏按钮提供快速收藏和速记便笺。

## P0 已实现

- 单一侧栏宿主，默认收藏视图；组件菜单切换收藏、便笺列表等已注册入口，另有空组件验收入口。支持懒加载、激活、失活、卸载与返回栈，侧栏不挂载正文或编辑器。
- Space 创建、切换、名称、颜色、图标、删除。默认迁移收藏；不能删除最后一个 Space。
- 收藏与单层文件夹的增删改查、查找、调整排序。删除文件夹把网址移到根目录；点击网址默认新标签打开。
- 工作台提供全局便笺的阅读、编辑与有界版本历史，按 noteId 打开正文，恢复前保留当前版本。编辑立即交给后台提交，收到确认才显示已保存。
- 首页整屏 7×5 网格：日期时间、可切换引擎的搜索、便笺。编辑态吸附拖放、移除/添加、便笺规格选择，完成后保存全局本机布局；全部移除后保留空白背景，可从右键重新添加。没有收藏列表或额外功能卡片。
- 本机会话从右键菜单或命令面板进入：按需读取当前窗口，或保存当前 Space 收藏快照；只读预览、确认后每批最多 10 个后台标签恢复。拒绝超限，不静默丢旧会话。
- AES-256-GCM 加密 IndexedDB，非导出 CryptoKey、独立 IV/AAD、原子提交及跨页 revision CAS。
- 工具栏快速添加、设置、实时权限自查、中英界面与窄屏布局。

没有实时活动标签列表，不替换浏览器顶部标签栏；Space 只区分收藏，便笺和会话都是全局。会话是用户主动保存的本地快照，不参与未来同步或完整备份。

## 验证

```sh
npm run typecheck
npm test
npm run build:all
npm run verify:builds
npx playwright install chromium  # 首次运行浏览器测试时需要
npm run test:e2e
npm run test:notes
```

自动化范围、真实浏览器测试结果、逐步人工验收与限制列在 [P0-ACCEPTANCE.md](docs/P0-ACCEPTANCE.md)。浏览器测试使用临时独立配置，不接触日常浏览器配置。

## 工程位置

| 路径                 | 用途                                                     |
| -------------------- | -------------------------------------------------------- |
| `entrypoints/`       | 后台、侧栏、新标签页、工具栏弹窗、设置入口               |
| `src/host/`          | 固定组件契约、懒加载注册表、生命周期与返回栈             |
| `src/modules/`       | 收藏、便笺侧栏列表、工作台便笺阅读/编辑/历史、空组件     |
| `src/data/`          | 本地模型、AES-GCM、加密数据库与业务约束                  |
| `src/platform/`      | 跨浏览器 manifest、侧栏/工作台路由、权限与会话、后台提交 |
| `src/components/`    | 会话对话框、设置与隐私、内部命令入口                     |
| `src/workspace/`     | 工作台 hash 路由、网格布局模型与订阅                     |
| `src/ui/`            | 数据订阅、基础组件与设计样式                             |
| `public/`            | 本地品牌/扩展图标与设计稿导出的引擎矢量                  |
| `tests/`、`scripts/` | 自动化单元测试和真实 Chromium 流程测试                   |

侧栏组件负责列表/入口，工作台布局负责正文阅读和编辑。新增侧栏组件：实现 [固定契约](src/host/types.ts)，在 [注册表](src/host/registry.ts) 添加一个懒加载注册，不需要修改壳。每个组件有 `id`、`title`、`icon`、`mount(container, ctx)`、`unmount()`、`onActivate(params)`、`onDeactivate()`；ctx 仅有 `currentSpaceId`、`openView`、`goBack`。业务组件的 `meta.ts` 提供菜单标题和图标，由注册表的 `sidebarEntries` 组合；业务实现仍按需动态加载。新标签卡片可以独立提供，不向侧栏契约塞入特定业务方法。`empty` 是没有任何业务代码的挂载验收组件。

日期时间与搜索只使用宽型 W（3×1），便笺可选 S（1×1）/M（2×1）/L（2×2）；它们都可在整屏网格中移动。未设置布局时使用三组件默认值，已保存空布局 `[]` 会保持空白。原稿右键四项与本轮工程补充的区别见 [设计依据](docs/DESIGN.md)。

工作台路由独立于侧栏视图：`#/` 为卡片首页，`#notes/new` 新建便笺，`#notes/<noteId>` 打开指定便笺阅读，`#settings` 为设置。`openWorkspaceNote(noteId)` 把正文交给工作台；无 noteId 时进入新建。它不向侧栏契约增加编辑方法，也不在侧栏挂载编辑器。

## 边界和后续

P1 的稍后读/自研阅读器、完整命令搜索、RSS、自备存储同步与冲突合并/撤销、定时备份没有启用。P2/P3 也没有作为已实现功能展示。隐藏模式过滤规则尚未确定，本阶段没有写死过滤行为。Firefox 和 Chromium 后台、侧栏分别构建，不依赖未经核实的 Firefox service worker 支持。

- [设计依据与页面职责](docs/DESIGN.md)
- [数据结构、限额、密钥与恢复限制](docs/STORAGE.md)
- [隐私声明](docs/PRIVACY.md)
- [官方 API 来源、兼容性与未核实项](docs/API-SOURCES.md)
- [工作台路由与同窗口复用依据](docs/WORKSPACE-API-SOURCES.md)
- [P0 验收与已知限制](docs/P0-ACCEPTANCE.md)

本地不可导出密钥不是硬件密钥或用户密码。清除浏览器配置、删除设备密钥或卸载扩展后，现有数据可能无法恢复；P0 尚未提供备份。不要把开发包当成已有跨设备恢复能力的同步产品。
