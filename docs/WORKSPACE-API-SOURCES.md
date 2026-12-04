# 工作台路由与复用：官方依据

核对日期：2026-12-01。侧栏承载收藏与组件条目列表；工作台提供通用网格、组件设置与业务正文宿主。独立业务模块位于 `src/widgets/`，在 `src/widget-system/contract.ts` 声明 `ComponentModule`，通过注册表提供可选的网格、侧栏列表、列表投影与正文能力；普通 UI 与对话框位于 `src/components/`。工作台和侧栏壳根据注册信息加载模块，不包含具体便笺页面分支。

## 工作台路由

| 路由类型        | Hash                                   | 作用                     |
| --------------- | -------------------------------------- | ------------------------ |
| `home`          | `#/`                                   | 组件工作台               |
| `component`     | `#components/<componentType>/<itemId>` | 加载指定模块的业务正文页 |
| `new-component` | `#components/<componentType>/new`      | 加载指定模块的新建正文页 |
| `settings`      | `#settings`                            | 工作台设置               |

Hash 由 [workspace.ts](../src/platform/workspace.ts) 的本地纯函数生成和解析。`componentType` 以小写英文字母开头，只允许小写字母、数字、点和连字符，最多 64 字符；`itemId` 只允许 1–100 个英文字母、数字、下划线或连字符，`new` 为保留字。不接受 URL、脚本、转义路径或任意跳转地址。异常 hash 回到工作台首页；格式有效但未注册正文能力的模块显示不可用状态。路由不包含业务正文或访问凭据，也不兼容旧便笺专用路由。

便笺模块自身的 [navigation.ts](../src/widgets/notes/navigation.ts) 将 `openWorkspaceNote(noteId)` 转成 `{ kind: 'component', componentType: 'notes', itemId: noteId }`；卡片入口 `openWorkspaceNoteFromWidget(instanceId)` 使用 `new-component`。例如 `#components/notes/<noteId>` 打开阅读页，由便笺模块提供编辑与历史能力。通用 [正文宿主](../src/workspace/ComponentDocumentHost.tsx) 通过注册表懒加载该模块的 `document`，卸载后不再挂载正文实现。侧栏继续只显示列表和入口。

`new-component` 对便笺代表空白草稿首页。卡片标题、空白和条目都进入这个首页，不从卡片直接打开已有详情。打开页面、输入或失焦均不调用创建接口；用户首次显式保存后才产生便笺记录并进入正文路由。已有便笺由侧栏列表选择。按 2026-12-03 调整，卡片不再展示单独的新建按钮，侧栏也不再提供联动工作台按钮；侧栏新增按钮调用 `openWorkspaceNoteDraft`，保留来源实例并生成新 token，打开空白草稿，草稿重置不产生业务数据。

进入便笺工作台时自动打开对应便笺列表，返回网格时侧栏恢复收藏。侧栏返回收藏时，也通知同窗口、同联动 token 与组件类型的已打开正文或草稿返回网格；异步浏览器查询后再次检查当前路由，不创建或激活标签，不影响不匹配的工作台。两端通过小型路由标识联动，不传整份数据或正文。

`openWorkspace(route)` 在页面内通过 `buildWorkspaceHash` 编码；跨 runtime 的 `tabvo:workspace-open` 消息只传 `requestId`、`windowId` 与规范 `hash`。后台使用同一个编解码器进行完整往返校验后重建路由，拒绝额外字段和不规范路径。侧栏返回使用独立 `tabvo:workspace-return` 消息，不走会创建标签的工作台打开接口。

## 网格实例与侧栏来源

工作台持久化 `WorkbenchState { revision, instances, layout }`。每个实例有独立的类型、`sizeId`、配置版本、配置和实例版本；通用网格、组件库、设置和预览均从注册表读取定义，不按日期时间、搜索或便笺类型写分支。组件允许的尺寸由自身的 `sizes` 声明，实例数量同样由自身定义决定；每个尺寸的业务内容由组件控制，工作台只处理摆放区域和布局。当前使用实例模型，不提供旧数据迁移。

组件的 `ctx.openSidebar()` 通过 [请求生成器](../src/widget-system/sidebar.ts) 同步核验当前来源实例与注册定义，只发送 `viewId` 和 `params.widget: { version: 1, sourceInstanceId, selectedItemId? }`。列表范围由侧栏读取最新实例配置后生成，参数不含正文、配置或条目快照。`sidebar.mode: 'none'` 的日期时间和搜索拒绝这一调用；来源不存在、模块失效或配置无法解析时同样拒绝。便笺列表投影仅返回条目 ID、标题和更新时间，阅读正文另走工作台路由。

## 浏览器 API 与权限

- Chrome `runtime.getContexts()` 自 116 起可返回本扩展的活动上下文，可限定 `contextTypes: ['TAB']` 和 `windowIds`。Tabvo 只接受自身精确 `newtab.html` 文档及顶层 frame，避免把侧栏、弹窗或其他扩展页面当作工作台。它不是读取所有浏览记录或活动标签 URL 的替代入口。[Chrome runtime.getContexts](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-getContexts)
- Firefox `getContexts()` 自 127 开始支持，因此本项目最低 Firefox 128 已包含该能力。实现仍按运行时能力检测，接口不可用时走本扩展页面握手；不使用较晚才加入的 `documentId` 能力。Firefox 128 的项目基线来自 Tailwind CSS 4 的浏览器要求。[MDN getContexts](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/getContexts)、[MDN 官方兼容数据](https://github.com/mdn/browser-compat-data/blob/main/webextensions/api/runtime.json)、[Tailwind 浏览器要求](https://tailwindcss.com/docs/upgrade-guide#browser-requirements)
- 创建、更新和激活标签大多数操作不需要 `tabs` 权限；`tabs` 权限涉及的是 URL、标题、待定 URL 与 favicon 等敏感字段。工作台复用只读取自身页面的 ID、窗口 ID 与 `active`，不依赖 `tabs.query({url: ...})`，不申请 `tabs` 或主机权限。[Chrome Tabs permissions](https://developer.chrome.com/docs/extensions/reference/api/tabs#permissions)
- 新标签页通过 `tabs.getCurrent()` 获取它自己所属的 tab/window。该 API 在后台或弹窗中会返回 `undefined`，因此注册逻辑只在 `newtab.html` 挂载；后台不冒用 `getCurrent()` 推断发起页面。[MDN tabs.getCurrent](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/getCurrent)
- 缺少原生上下文查询时，后台用 `runtime.sendMessage` 向本扩展页面广播带 `targetTabId` 和随机 nonce 的探测。只有目标工作台页重新检查 `tabs.getCurrent()`、窗口和自身文档路径后才响应；非目标监听器不响应。异步监听器使用字面量 `return true` 与 `sendResponse`。不依赖 `tabs.sendMessage` 向扩展页面发送消息的跨浏览器差异。[Chrome Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)、[MDN runtime.sendMessage](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/sendMessage)

## 临时登记与失效处理

`storage.session` 仅保存本扩展工作台页面的 `tabId`、`windowId`、随机页面 token 和登记时间；它是当前浏览器运行期间的内存路由提示，绝不写入 IndexedDB、同步或备份，也不是长期浏览器标签引用。浏览器关闭后不会据此恢复页面。业务便笺仍只进入加密库。[Chrome storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)、[MDN storage.session](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/session)

登记提示超过 30 分钟即失效；页面聚焦、hash 改变或重新显示时刷新。关闭 tab/window 会清理，移动 tab 会更新所属窗口，页面离开时按页面 token 清理，避免旧页面的卸载误删新页面登记。所有登记都只是查找提示：使用之前必须通过原生本扩展上下文或新鲜握手确认，旧 ID 被复用时不会据此导航普通网页。

后台同步注册工作台打开事件，按接受顺序串行处理当前请求。优先复用当前窗口正在激活的工作台，其次选择最近登记的工作台；不会抢用另一个窗口的工作台。确认目标后更新到本地工作台路由、激活标签并聚焦该窗口。新建文档尚未就绪时设置短暂 pending 标记并尝试有界启动握手；仍未就绪的后续请求会明确提示“工作台正在打开，请稍后再试”，不连续创建重复页面。探测 timeout 只属于当前请求，不是周期性定时任务，也不用于保活 service worker。[Chrome service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

## 验证边界

单元测试覆盖通用正文路由、安全 ID、当前窗口复用、活动/最近页面优先、无 `getContexts` 回退、错误 nonce/路径拒绝、旧 tab ID 复用、过期登记、并发创建、后台重建、关闭/移动清理与页面握手。真实目录与数据层的集成测试另覆盖 ID-only 侧栏请求、来源配置更新后重新解析、来源移除或模块注销后的拒绝，以及工作台版本冲突；这些测试使用 `fake-indexeddb`，不等同于真实浏览器 UI 验收。浏览器集成脚本负责验证最终包；Firefox、Edge 未在当前环境中完成实机运行时，不宣称已经实机验证。浏览器进程崩溃发生在 `tabs.create()` 与页面登记之间时，不存在跨浏览器可用的原子事务；本实现通过原生上下文与活页重新登记恢复查找，不承诺进程崩溃时的绝对去重。
