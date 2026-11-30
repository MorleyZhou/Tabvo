# 工作台路由与复用：官方依据

核对日期：2026-12-01。此页记录用户明确调整后的 P0 布局：侧栏承载收藏、组件及条目列表；点击便笺条目在新标签页工作台显示阅读态，正文编辑和设置也由工作台承载。侧栏不再挂载便笺正文编辑器。通用组件宿主接口保持原约定。

## 固定路由

| 路由类型   | Hash              | 作用                                 |
| ---------- | ----------------- | ------------------------------------ |
| `home`     | `#/`              | 组件工作台                           |
| `note`     | `#notes/<noteId>` | 工作台便笺阅读页，由页面提供编辑入口 |
| `new-note` | `#notes/new`      | 新建便笺                             |
| `settings` | `#settings`       | 工作台设置                           |

Hash 由本地纯函数生成和解析。便笺 ID 仅允许 1–100 个英文字母、数字、下划线或连字符；`new` 为保留字。不接受 URL、脚本、转义路径或任意跳转地址。异常 hash 回到工作台首页。路由不包含便笺正文或访问凭据。

## 浏览器 API 与权限

- Chrome `runtime.getContexts()` 自 116 起可返回本扩展的活动上下文，可限定 `contextTypes: ['TAB']` 和 `windowIds`。Tabvo 只接受自身精确 `newtab.html` 文档及顶层 frame，避免把侧栏、弹窗或其他扩展页面当作工作台。它不是读取所有浏览记录或活动标签 URL 的替代入口。[Chrome runtime.getContexts](https://developer.chrome.com/docs/extensions/reference/api/runtime#method-getContexts)
- Firefox 不能一概视为没有 `getContexts()`：MDN 兼容数据标注从 Firefox 127 开始支持。本项目按运行时能力检测，Firefox 121–126 等缺少该方法时走本扩展页面握手；不使用较晚才加入的 `documentId` 能力。[MDN getContexts](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/getContexts)、[MDN 官方兼容数据](https://github.com/mdn/browser-compat-data/blob/main/webextensions/api/runtime.json)
- 创建、更新和激活标签大多数操作不需要 `tabs` 权限；`tabs` 权限涉及的是 URL、标题、待定 URL 与 favicon 等敏感字段。工作台复用只读取自身页面的 ID、窗口 ID 与 `active`，不依赖 `tabs.query({url: ...})`，不申请 `tabs` 或主机权限。[Chrome Tabs permissions](https://developer.chrome.com/docs/extensions/reference/api/tabs#permissions)
- 新标签页通过 `tabs.getCurrent()` 获取它自己所属的 tab/window。该 API 在后台或弹窗中会返回 `undefined`，因此注册逻辑只在 `newtab.html` 挂载；后台不冒用 `getCurrent()` 推断发起页面。[MDN tabs.getCurrent](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/getCurrent)
- 缺少原生上下文查询时，后台用 `runtime.sendMessage` 向本扩展页面广播带 `targetTabId` 和随机 nonce 的探测。只有目标工作台页重新检查 `tabs.getCurrent()`、窗口和自身文档路径后才响应；非目标监听器不响应。异步监听器使用字面量 `return true` 与 `sendResponse`。不依赖 `tabs.sendMessage` 向扩展页面发送消息的跨浏览器差异。[Chrome Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)、[MDN runtime.sendMessage](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/sendMessage)

## 临时登记与失效处理

`storage.session` 仅保存本扩展工作台页面的 `tabId`、`windowId`、随机页面 token 和登记时间；它是当前浏览器运行期间的内存路由提示，绝不写入 IndexedDB、同步或备份，也不是长期浏览器标签引用。浏览器关闭后不会据此恢复页面。业务便笺仍只进入加密库。[Chrome storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)、[MDN storage.session](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/session)

登记提示超过 30 分钟即失效；页面聚焦、hash 改变或重新显示时刷新。关闭 tab/window 会清理，移动 tab 会更新所属窗口，页面离开时按页面 token 清理，避免旧页面的卸载误删新页面登记。所有登记都只是查找提示：使用之前必须通过原生本扩展上下文或新鲜握手确认，旧 ID 被复用时不会据此导航普通网页。

后台同步注册工作台打开事件，按接受顺序串行处理当前请求。优先复用当前窗口正在激活的工作台，其次选择最近登记的工作台；不会抢用另一个窗口的工作台。确认目标后更新到本地工作台路由、激活标签并聚焦该窗口。新建文档尚未就绪时设置短暂 pending 标记并尝试有界启动握手；仍未就绪的后续请求会明确提示“工作台正在打开，请稍后再试”，不连续创建重复页面。探测 timeout 只属于当前请求，不是周期性定时任务，也不用于保活 service worker。[Chrome service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

## 验证边界

单元测试覆盖固定路由、安全 ID、当前窗口复用、活动/最近页面优先、无 `getContexts` 回退、错误 nonce/路径拒绝、旧 tab ID 复用、过期登记、并发创建、后台重建、关闭/移动清理与页面握手。浏览器集成脚本负责验证最终包；Firefox、Edge 未在当前环境中完成实机运行时，不宣称已经实机验证。浏览器进程崩溃发生在 `tabs.create()` 与页面登记之间时，不存在跨浏览器可用的原子事务；本实现通过原生上下文与活页重新登记恢复查找，不承诺进程崩溃时的绝对去重。
