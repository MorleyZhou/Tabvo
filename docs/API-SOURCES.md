# Tabvo P0：API 依据与兼容性

首次核对：2026-11-30；搜索导航与工作台路由补核对：2026-12-01。下列链接是官方文档；产品自身的容量上限来自本项目需求，不冒称浏览器平台上限。本文只描述 P0，不承诺已实现 P1/P2。

## 浏览器构建

| 项目       | Chrome / Edge 构建                  | Firefox 构建                         | 依据                                                                                                                                                                                                                                                                                                                      |
| ---------- | ----------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 扩展模型   | Manifest V3                         | Manifest V3                          | [Chrome MV3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)、[MDN manifest](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json)                                                                                                                              |
| 后台入口   | `background.service_worker`         | `background.scripts` 事件页面        | [MDN background](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background)                                                                                                                                                                                                         |
| 侧边栏声明 | `side_panel`，需要 `sidePanel` 权限 | `sidebar_action`，不增加侧边栏权限   | [Chrome Side Panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)、[MDN sidebar_action](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/sidebar_action)、[Edge sidebar](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/sidebar) |
| 打开侧边栏 | `sidePanel.open({windowId})`        | `sidebarAction.open()`               | [Chrome API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)、[MDN open](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sidebarAction/open)                                                                                                                             |
| 扩展 ID    | 不包含 Gecko 设置                   | `browser_specific_settings.gecko.id` | [MDN browser_specific_settings](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings)                                                                                                                                                                           |

Firefox 构建继续使用 `background.scripts` 事件页面。MDN 当前标注 Firefox 不支持扩展 `background.service_worker`；提高最低 Firefox 版本不会改变这一后台模型。Tabvo 分构建输出，不同时放两种后台声明。[MDN background](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background)

Firefox manifest 最低版本为 128，与 Tailwind CSS 4 的浏览器支持范围一致；该样式层使用 `@property`、`color-mix()` 等现代 CSS 能力。Chromium 的样式基线要求低于本项目所需的 Chrome 116，不需要继续提高 Chromium manifest 的最低版本。[Tailwind 浏览器要求](https://tailwindcss.com/docs/upgrade-guide#browser-requirements)

Chrome Side Panel API 本身始于 114，但页面内“打开侧栏”入口所需的 `open()` 始于 116。因此 P0 的 Chromium manifest 设置最低版本 116。`close()` 始于 141，`onOpened` 始于 141，`onClosed` 始于 142。P0 只检测并使用可用的 `onClosed`；不使用不存在的 `toggle()` / `isOpen()`，也不以 `getOptions()` 推断是否已打开。[Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)

Firefox 的 `sidebarAction` 支持 `open` / `close` / `toggle` / `isOpen`，但没有与 Chromium 相同的打开、关闭事件。侧边栏文档在关闭时卸载，再次打开重新加载；宿主不保存当前组件路由，重新挂载始终从收藏开始。`open_at_install` 默认 `true`，本项目也显式声明为 `true`。[MDN sidebarAction](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sidebarAction)、[MDN sidebars](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/user_interface/Sidebars)、[MDN sidebar_action](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/sidebar_action)

Edge 官方支持 `chrome.sidePanel`。版本及具体系统上的侧边栏 UI 可能不同，Tabvo 运行时检测 `open()`；缺少 API 时显示错误，不把普通扩展页面伪装成原生侧边栏。当前环境中的实机支持情况见验收记录。[Microsoft Learn](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/sidebar)

WXT 用同一入口生成各浏览器 manifest，并支持 `manifest({browser})`、MV3 配置以及 `build:manifestGenerated` hook。本项目锁定 MV3，检查构建产物以确认后台与侧边栏字段分离。[WXT Entrypoints](https://wxt.dev/guide/essentials/entrypoints)、[WXT Manifest](https://wxt.dev/guide/essentials/config/manifest)、[WXT Hooks](https://wxt.dev/guide/essentials/config/hooks)

## 用户手势与权限

- `sidePanel.open`、Firefox `sidebarAction.open`、`permissions.request` 必须由用户动作触发。Firefox 明确说明：在处理器里等待 Promise 后，会丢失用户动作资格。因此 UI 挂载时预读窗口 ID；点击时先同步调用打开 API，再异步写入路由请求。收藏星标在点击的同步调用栈发起权限申请，不缓存授权状态。[Chrome permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions)、[MDN User actions](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/User_actions)
- 创建、导航标签不要求 `tabs` 权限；读取非当前授权页的 URL、标题等敏感字段需要 `tabs` 或对应主机授权。工具栏点击只切换侧栏；侧栏星标调用 `getActivePage({requestAccess:true})`，先按需申请已声明的可选 `tabs`，再读取当前标签的标题和 URL 填入收藏表单。已授权时不会重复提示；拒绝后仍尝试已有的 `activeTab` 临时授权，无法读取时可手动填写。每次点击重新读取，不缓存活动标签信息。[Chrome tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs)、[Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)、[Chrome permissions.request](https://developer.chrome.com/docs/extensions/reference/api/permissions#method-request)、[MDN permissions.request](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/permissions/request)
- Chromium 使用 `sidePanel.setPanelBehavior({openPanelOnActionClick:true})` 的原生工具栏开关；Firefox 在 `action.onClicked` 用户动作处理器中同步调用 `sidebarAction.toggle()`。扩展 action 不设置 popup，点击本身不写入收藏或便笺。[Chrome PanelBehavior](https://developer.chrome.com/docs/extensions/reference/api/sidePanel#type-PanelBehavior)、[Firefox toggle](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sidebarAction/toggle)
- 首页搜索未设置偏好时跟随浏览器默认引擎；显式选择 DuckDuckGo、Google 或 Bing 时由本地白名单构造搜索导航 URL 后通过 `location.assign` 在当前工作台标签导航；不会抓取搜索结果，也不改变浏览器全局默认引擎。完整 HTTP(S) 地址在本页直接导航；含账号/密码或无效的此类地址明确拒绝，不降级成搜索查询。其他 scheme 只作为编码查询文本进入 HTTPS 搜索引擎，不直接执行。导航使用 `Location.assign`，查询值通过 `URLSearchParams.set` 放入参数；`URL.username` 等字段用于检查URL内嵌凭据。此拒绝策略属于Tabvo产品约束，不声称浏览器默认拒绝这些URL。[MDN Location.assign](https://developer.mozilla.org/en-US/docs/Web/API/Location/assign)、[MDN URLSearchParams.set](https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams/set)、[MDN URL.username](https://developer.mozilla.org/en-US/docs/Web/API/URL/username) 选择“浏览器默认”或未传显式引擎时，普通查询使用 Chromium `search.query({text,disposition:"CURRENT_TAB"})` 或 Firefox `search.search({query,disposition:"CURRENT_TAB"})`，由浏览器在搜索时解析当前默认服务；完整 HTTP(S) 地址仍在本页直接导航。不抢占地址栏或 Ctrl/Cmd+T。[Chrome search](https://developer.chrome.com/docs/extensions/reference/api/search)、[MDN search.search](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/search/search)

必需权限为 `storage`、`activeTab`、`search`，以及 Chromium 专用 `sidePanel`、`favicon`。收藏网站图标通过 `runtime.getURL('/_favicon/')` 加上 `pageUrl`、`size` 参数读取，不直接请求网站或第三方图标服务；Firefox 和加载失败使用包内 PNG 占位图。[Chrome favicon](https://developer.chrome.com/docs/extensions/how-to/ui/favicons)。P0 没有定时任务，因此不声明 `alarms`；没有注入脚本，不声明 `scripting`；没有主机访问授权、实时标签列表、历史与书签来源。P1 有实际调用点时再声明其可选权限与端点范围。

## 工作台与侧栏的职责

正文在工作台阅读和编辑；侧栏只显示收藏网页、组件入口或组件条目列表。便笺侧栏只有标题与更新时间，不含正文预览或编辑器。工作台便笺卡片统一进入空白草稿首页，并自动切到便笺侧栏；已有便笺从侧栏条目选择。按 2026-12-03 的产品调整，移除卡片新建、侧栏联动工作台与详情返回按钮；侧栏返回收藏时，同窗口且联动标识匹配的工作台正文或草稿一起返回网格。该返回消息不创建或激活其他标签；失效、跨窗或迟到的联动请求不改变其他正文。返回工作台网格时侧栏也恢复收藏。此为产品交互约定，不是浏览器 API 限制；原设计证据及最新调整见 [DESIGN.md](DESIGN.md)。工作台固定路由、同窗口复用、临时登记验证和对应官方 API 依据见 [工作台路由与复用](WORKSPACE-API-SOURCES.md)。

## 本地加密与后台生命周期

本地主副本为 `tabvo-vault` IndexedDB。Web Crypto 生成 AES-256-GCM `extractable:false` 设备密钥，以 CryptoKey 结构存入本机独立 store；每条业务记录在打开写事务前完成加密，独立 12 字节随机 IV，128 位标签，AAD 包含库名、版本、Space 与记录标识。AAD 不匹配或密文被篡改会导致解密失败。设备密钥仍依赖浏览器配置文件及设备安全；不可导出不等于能抵御已经控制本机或扩展上下文的攻击者。[MDN generateKey](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey)、[MDN AesGcmParams](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams)

IndexedDB 事务没有待处理请求时可自动提交，所以加密不能放在一个已打开但空闲的写事务里等待。Tabvo 先加密，再在单个写事务内对 revision 做 CAS 校验并原子提交记录。[MDN IndexedDB terminology](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Basic_Terminology)

Chrome 后台可能在约 30 秒空闲、单次事件处理超 5 分钟等条件下终止。P0 后台同步注册事件监听器，不缓存长期业务副本，也不用后台计时器承载持久任务或轮询保活。工作台 broker 内的 400ms 握手超时和短暂启动等待只是当前事件内的有界请求期限，不是周期任务、`alarms` 调度或后台持续存活保证。UI 直接读加密库；新便笺首页只在显式保存时创建记录，打开、输入和失焦不写库；已有便笺编辑事件立即发送有界的保存消息，由后台事件串行提交，以免关闭工作台标签页时页面内的延时保存被取消。跨页面侧边栏请求在 `storage.session` 中保留少量路由标识，带窗口 ID 与 15 秒逻辑有效期；工作台另登记自身页面 ID、窗口与随机 token，检索有效期为 30 分钟。两类都是本机临时路由元数据，按事件与检索清理，不是业务数据副本或实时标签列表。[Chrome service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

便笺保存的后台消息监听器采用显式 `return true` 与提交后的 `sendResponse`，不用较新 Chrome 才逐步支持的 Promise 返回形式。请求带独立 ID，错误不会被当成成功；发送页面关闭不取消已经接受的数据库写入。后台只序列化正在处理的消息，不把明文写入 `chrome.storage`。浏览器崩溃、强制终止整个进程或设备断电仍不能保证未提交输入持久化；UI 只有收到提交确认才显示“已加密保存”。[Chrome Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)

便笺及其历史的各项大小、数量上限，都是用户给定的 Tabvo 产品约束；不宣称为 IndexedDB、Chrome 或 Firefox 的平台配额。P0 不实现云端信封、密码派生、同步、备份，因此不会提前启用其网络权限。

## 商店声明与未核实项

Firefox 新扩展提交 AMO 自 2025-11-03 起需要数据收集声明，故 Firefox 包包含 `gecko.data_collection_permissions.required: ['none']`。此声明对应 P0 无厂商数据收集；用户主动打开收藏、搜索属于用户请求的浏览器网络操作。未来新增同步、RSS 等须重新核对商店披露。[MDN browser_specific_settings](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings)

P0 没有完成 Chrome Web Store、Edge Add-ons、AMO 上架审核；`tabvo@tabvo.local` 是本项目确定的开发 ID，未核实商店名称/ID占用。当前日期为 2026-11-30，提示词中“Arc 已于 2026-12-22 停运”属于未来日期陈述，未作已发生事实使用，也与本项目实现无关。P1/P2 所列未来版本 API、网盘授权、同步端点、备份目录能力尚不属于本阶段核实与承诺范围。

Arc 官网公告已核实：计划于 2026-12-22 停运；截至本次客户端日期 2026-11-30 仍属于未来计划，不能写作已停运。本项目只借组织方式，沿用 Tabvo 自有品牌。[Arc 官网公告](https://arc.net/)

依赖已锁在 package-lock.json。安装的 Vite 8.4.0 在其 package.json 声明 Node `^20.19.0 || >=22.12.0`，结合项目 Node 22 基线，将本项目实际 engines 收紧为 `>=22.12.0`，避免误报支持 Node 22.0。[Vite 官方入门要求](https://vite.dev/guide/)
