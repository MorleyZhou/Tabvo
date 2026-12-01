# Tabvo

侧边栏宿主 + 新标签页工作台。一个全新、无账号、本地优先的浏览器扩展项目。

本次交付 **P0**，不自动进入 P1。实现依据是本目录的 `Tabvo.fig` 和 `assets/`，没有使用其他项目代码，也没有桌面应用或完整浏览器。

## 运行与安装

需要 Node.js 22.12 或更新版本（Vite 8 的实际最低要求）。

```sh
npm ci
npm run build              # Chrome
```

| 浏览器       | 加载目录              | 本地安装                                                                        |
| ------------ | --------------------- | ------------------------------------------------------------------------------- |
| Chrome 116+  | `.output/chrome-mv3`  | `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序                       |
| Edge         | `.output/edge-mv3`    | `edge://extensions` → 开发人员模式 → 加载解压缩的扩展                           |
| Firefox 128+ | `.output/firefox-mv3` | `about:debugging#/runtime/this-firefox` → 临时载入附加组件 → 选择 manifest.json |

Firefox 临时加载在浏览器退出后移除，正式分发需要签名；本项目没有上架商店。Edge 的具体版本组合与 Firefox 原生 UI 仍需实机人工验收，见 [P0 验收记录](docs/P0-ACCEPTANCE.md)。Chrome 116 是主动打开侧栏所需 `sidePanel.open()` 的最低版本，不把 114 的基础侧栏支持等同于 `open()` 支持。[Chrome 官方文档](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)

Firefox 最低版本为 128，与 Tailwind CSS 4 的现代 CSS 支持要求一致。[Tailwind 浏览器要求](https://tailwindcss.com/docs/upgrade-guide#browser-requirements)

开发与打包：

日常调整先修改代码并运行类型检查和必要测试，得到确认后再构建、加载测试浏览器。默认只生成 `.output/chrome-mv3`，新构建覆盖该目录，不另存历史副本；不需要的旧目标包和历史压缩包及时清理。浏览器配置目录包含测试数据，不随构建产物删除。只有明确需要多浏览器验收时才运行 `npm run build:all`。

```sh
npm run dev                 # Chrome 开发
npm run dev:firefox         # Firefox 开发
npm run build:edge
npm run zip                 # Chrome 包
npm run zip:firefox          # Firefox 包
npm run zip:edge             # Edge 包
```

打开新标签页即可进入整屏组件网格。右键空白处可添加/编辑组件、打开收藏侧栏或设置。搜索框左侧选择浏览器默认、DuckDuckGo、Google 或 Bing，选择保存在搜索组件实例中；初始跟随浏览器默认引擎，Enter 搜索或打开完整 HTTP(S) 网址。

点击便笺卡片的标题、空白、条目或文本“新建”，统一进入便笺组件的空白草稿首页，并自动联动侧栏的便笺列表。打开页面、输入或失焦都不会创建数据，首次显式点击“保存”才写入便笺；已有便笺从侧栏列表选择，在工作台阅读和编辑。侧栏列表也提供进入便笺工作台的入口。返回工作台网格会让侧栏回到收藏；侧栏自己的返回只改变侧栏，不反向切换工作台。布局编辑时卡片不导航。

侧栏便笺列表不展示正文或摘要。扩展工具栏按钮仅打开或隐藏侧边栏；点击侧栏底部星标会在收藏表单中自动填入当前标签的标题和 URL，首次可能请求可选 `tabs` 权限，拒绝后仍可手动填写。当前版本不包含本机会话或快速命令功能。

## P0 已实现

- 单一侧栏宿主，默认收藏视图；支持已注册的收藏、便笺列表及其懒加载、激活、失活、卸载与返回栈，侧栏不挂载正文或编辑器。
- Space 创建、切换、名称、颜色、删除。默认迁移收藏；不能删除最后一个 Space。
- 收藏与单层文件夹的增删改查、查找、调整排序。拖到网页上下边缘排序，叠放网页新建文件夹，拖到文件夹标题移入，拖到底部投放区移回根目录；搜索时禁用拖拽。删除文件夹把网址移到根目录；点击网址默认新标签打开。
- 工作台提供全局便笺的草稿新建、阅读、编辑与有界版本历史；新草稿显式保存才创建记录。已有便笺按 noteId 打开正文，编辑提交给后台、收到确认才显示已保存，恢复历史前保留当前版本。
- 首页整屏 7×5 网格：日期时间、可切换引擎的搜索、便笺。日期时间支持多个独立时区实例、两种宽型规格和实例设置；搜索与便笺各限一个实例，便笺可选择规格及所含便笺。编辑态整卡拖动并吸附、移除/添加、切换规格；底部组件库按注册信息生成分类、预览与规格选择，支持加号或拖入添加，完成后原子保存实例及全局本机布局；全部移除后保留空白背景，可从右键重新添加。没有收藏列表或额外功能卡片。
- AES-256-GCM 加密 IndexedDB，非导出 CryptoKey、独立 IV/AAD、原子提交及跨页 revision CAS。
- 工具栏侧栏开关、侧栏收藏按钮、设置、实时权限自查、中英界面与窄屏布局。

没有实时活动标签列表，不替换浏览器顶部标签栏；Space 只区分收藏，便笺属于全局数据，组件实例可过滤其列表范围。

## 验证

```sh
npm run typecheck
npm test
npm run build                    # 确认后只构建 Chrome
npm run verify:builds -- chrome
```

自动化范围、历史浏览器结果与限制列在 [P0-ACCEPTANCE.md](docs/P0-ACCEPTANCE.md)。本轮没有构建或执行浏览器流程。`test:e2e` 与 `test:notes` 属于待适配、待重新验收的浏览器脚本；旧报告不代表当前便笺草稿与自动联动行为已经通过浏览器验收。浏览器测试使用独立配置，不接触日常浏览器配置。

## 技术栈与 UI 约定

扩展使用 React 19、TypeScript 和 WXT。基础控件由官方 shadcn CLI 4.23.1 按 `base-nova` 生成，采用 Base UI 1.9.0；样式使用 Tailwind CSS 4.3.5 的 Vite 插件，操作图标统一为 Lucide，表单使用 TanStack Form 1.33.6，提示使用 Sonner。`src/components/ui/` 的组件源码由本项目维护，业务从该目录或通用业务封装导入控件，不直接依赖 Radix 或 Phosphor。

Widget 自有样式和工作台自定义网格继续保留，主题通过语义颜色 token 统一。现有纯配置 parser 和业务验证可复用，当前未建立统一 Zod Schema；本轮也没有新增 TanStack Query、Store、DB 或 Router。详细规则见 [UI 开发标准](docs/UI-DEVELOPMENT.md)。

## 工程位置

| 路径                 | 用途                                                 |
| -------------------- | ---------------------------------------------------- |
| `entrypoints/`       | 后台、侧栏、新标签页、设置入口                       |
| `src/host/`          | 侧栏壳、列表视图生命周期、注册桥接与返回栈           |
| `src/widgets/`       | 独立业务模块：收藏、日期时间、搜索、便笺及其自有样式 |
| `src/widget-system/` | 通用组件契约、模块发现、注册表、加载缓存与侧栏请求   |
| `src/data/`          | 本地模型、AES-GCM、加密数据库与业务约束              |
| `src/platform/`      | 跨浏览器 manifest、侧栏/工作台路由、权限与后台提交   |
| `src/components/`    | 普通 UI；`dialogs/` 下为设置对话框                   |
| `src/components/ui/` | 本地持有的 shadcn / Base UI 基础控件与 Sonner 提示   |
| `src/styles/`        | Tailwind 入口、主题 token 与源码扫描范围             |
| `src/lib/utils.ts`   | `cn()`：条件类名及 Tailwind 类合并                   |
| `src/workspace/`     | 通用网格宿主、组件框架、设置、组件库、预览及正文宿主 |
| `src/ui/`            | 数据订阅、通用业务壳与既有页面样式                   |
| `public/`            | 本地品牌/扩展图标与设计稿导出的引擎矢量              |
| `tests/`、`scripts/` | 自动化单元测试和真实 Chromium 流程测试               |

独立业务组件放在 `src/widgets/<type>/`，由 `index.ts` 默认导出 [ComponentModule](src/widget-system/contract.ts)。[模块入口](src/widget-system/builtins.ts) 自动发现这些定义；模块按需提供网格 `widget`、侧栏 `sidebar`、列表 `projections`、正文 `document` 与命令 `commands`。元信息及配置解析保持纯函数，实际 View、Settings、Preview 和正文通过动态导入加载。普通 UI 与对话框留在 `src/components/`，不作为可拔插业务组件注册。

`src/widget-system/` 管理通用契约和注册，`src/workspace/` 只根据定义挂载组件、预览、设置和正文；侧栏 [注册桥](src/host/registry.ts) 将同一目录中的侧栏定义交给现有列表宿主。网格组件通过 `instance`、`preset`、`ctx` 接收自己的配置、规格和受控操作，多个同类型实例使用独立 ID、配置和版本号。注销模块会移除可用入口、卸载视图并清理注册表的加载缓存，已保存实例和网格占位保留，重新注册后恢复。公共开发规范见 [组件开发标准](docs/WIDGET-DEVELOPMENT.md) 与 [TypeScript 契约](src/widget-system/contract.ts)。本轮采用当前实例模型，不提供旧数据迁移或旧字段兼容层。

日期时间提供 `digital-3x1`（3×1）与 `detail-4x1`（4×1），配置包含 IANA 时区或本地时区、12/24 小时制和标签；搜索提供 `search-3x1`（3×1）；便笺提供 1×1、2×1、2×2 三种规格。规格与实例数量限制来自模块定义。加密设置中的 `workbench` 保存 `revision`、`instances` 与 `layout`，初次初始化使用三组件默认值，已保存的空实例/空布局保持空白。原稿右键四项与本轮工程补充的区别见 [设计依据](docs/DESIGN.md)。

工作台路由独立于侧栏视图：`#/` 为卡片首页，`#components/<componentType>/new` 新建业务文档，`#components/<componentType>/<itemId>` 打开指定文档，`#settings` 为设置。例如便笺使用 `#components/notes/<noteId>`，业务导航函数留在便笺模块中。正文由注册模块的 `document` 加载，侧栏不挂载编辑器。网格打开侧栏列表时只传来源实例 ID 和可选条目 ID；侧栏从最新实例配置生成列表范围，不传递正文或配置快照。

## 边界和后续

P1 的稍后读/自研阅读器、完整命令搜索、RSS、自备存储同步与冲突合并/撤销、定时备份没有启用。P2/P3 也没有作为已实现功能展示。隐藏模式过滤规则尚未确定，本阶段没有写死过滤行为。Firefox 和 Chromium 后台、侧栏分别构建，不依赖未经核实的 Firefox service worker 支持。

- [设计依据与页面职责](docs/DESIGN.md)
- [UI 依赖、基础组件与表单开发标准](docs/UI-DEVELOPMENT.md)
- [数据结构、限额、密钥与恢复限制](docs/STORAGE.md)
- [隐私声明](docs/PRIVACY.md)
- [官方 API 来源、兼容性与未核实项](docs/API-SOURCES.md)
- [工作台路由与同窗口复用依据](docs/WORKSPACE-API-SOURCES.md)
- [P0 验收与已知限制](docs/P0-ACCEPTANCE.md)

本地不可导出密钥不是硬件密钥或用户密码。清除浏览器配置、删除设备密钥或卸载扩展后，现有数据可能无法恢复；P0 尚未提供备份。不要把开发包当成已有跨设备恢复能力的同步产品。
