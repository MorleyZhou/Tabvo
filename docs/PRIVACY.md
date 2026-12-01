# Tabvo 隐私声明 · P0

适用版本：Tabvo 0.1.0 / P0。更新日期：2026-12-01。

Tabvo 是浏览器扩展，以侧边栏管理收藏网页，并在新标签页提供本机工作台。当前版本无需账号，不含广告、遥测、使用情况统计、厂商服务器或云同步。

## 处理哪些数据

| 用户操作 / 数据                 | 用途                                                                    | 保存位置与保留                                                            |
| ------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 创建 Space、收藏及文件夹        | 组织和打开用户主动收藏的网页                                            | 本浏览器配置文件的加密 IndexedDB，直到用户删除                            |
| 编辑已保存的便笺                | 保存标题、纯文本正文及可恢复历史                                        | 同一加密库；历史最多 20 版，超出移除最旧版本；删除便笺时一并删除历史      |
| 选择语言、Space、引擎或网格布局 | 重建本机界面状态                                                        | 同一加密库；仅在当前浏览器配置文件中使用                                  |
| 点击扩展工具栏按钮              | 仅打开或隐藏侧边栏                                                      | 不写入收藏或便笺                                                          |
| 点击侧栏收藏按钮                | 按需申请可选 `tabs`，读取当前标签的 URL 和标题，自动填入收藏表单        | 表单在内存中；只有确认保存后才写入加密库                                  |
| 显示收藏网站图标                | Chrome / Edge 从浏览器本地 favicon 端点读取图标；Firefox 使用包内占位图 | 不另存图标数据库；未取到时使用包内 PNG 占位图                             |
| 打开侧栏组件列表                | 将视图 ID 等少量路由参数交给当前窗口侧栏                                | 浏览器内存 `storage.session`；消费后清理，过期请求不再使用                |
| 从侧栏打开工作台便笺            | 定位 Tabvo 自有工作台页面；正文在工作台阅读和编辑                       | `storage.session` 临时登记自有页面 ID/窗口/token；不含外部网页 URL 或正文 |
| 提交搜索词                      | 打开所选搜索引擎的搜索网址                                              | Tabvo 不建立搜索词数据库；搜索服务及浏览器可能按自己的政策处理            |

新便笺首页仅保留当前页面中的未保存草稿，打开、输入和失焦都不创建便笺记录；首次显式保存后才写入加密库。

Tabvo 不读取浏览历史，不建立实时标签列表，也不被动记录浏览路径。收藏自动填入在每次点击星标时重新读取当前标签，不维护活动标签缓存。原生浏览器 tab ID 不进入业务数据库、同步或备份；仅 Tabvo 自有工作台页面的 tab ID 可在内存型 `storage.session` 中临时登记，以便复用该页面，不持续扫描或缓存其他实时标签。

业务库名为 `tabvo-vault`，采用 Web Crypto AES-256-GCM 加密后写入 IndexedDB。每条记录使用独立随机 IV 与认证附加数据；设备密钥为不可导出的 `CryptoKey`，保存在同一浏览器配置文件内。信封的类型、随机 ID、Space 关联、数量和长度等元数据不加密。具体结构及限额见 [本地存储说明](STORAGE.md)。Web Crypto 的密钥导出限制与 AES-GCM 参数分别见 [MDN CryptoKey.extractable](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey/extractable)、[MDN AesGcmParams](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams)。

## 当前权限与用途

以下以 P0 构建 manifest 为准，设置中的“隐私自查”可实时查看当前已授予权限和站点访问范围。

| 权限        | Chrome / Edge | Firefox | 用途                                                         |
| ----------- | ------------- | ------- | ------------------------------------------------------------ |
| `storage`   | 必需          | 必需    | 侧栏/自有工作台临时路由；业务主副本使用IndexedDB             |
| `activeTab` | 必需          | 必需    | 工具栏动作临时授权后，侧栏收藏按钮按需读取当前页标题和 URL   |
| `search`    | 必需          | 必需    | 跟随浏览器默认搜索；明确选择其他引擎时使用正常网页导航       |
| `sidePanel` | 必需          | 不声明  | 提供浏览器原生侧边栏；Firefox 通过 `sidebar_action` 提供侧栏 |
| `favicon`   | 必需          | 不声明  | 从 Chromium 的扩展来源端点读取收藏网站图标                   |
| `tabs`      | 可选          | 可选    | 收藏自动填入时按需申请，用于读取当前标签 URL 和标题          |

`activeTab` 是用户动作触发的临时授权；`tabs` 允许访问标签的敏感属性，不是读取历史数据库的 `history` 权限。收藏自动填入时按需申请可选 `tabs`；已授权时不会重复弹出授权提示。拒绝收藏读取授权后仍会尝试已有的 `activeTab` 临时授权，无法读取时可手动填写。每次操作以浏览器当前授权为准，不缓存授权结果或活动标签信息。授权可以在浏览器扩展管理界面撤销。[Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)、[Chrome tabs 权限说明](https://developer.chrome.com/docs/extensions/reference/api/tabs)、[Chrome permissions.request](https://developer.chrome.com/docs/extensions/reference/api/permissions#method-request)、[MDN permissions.request](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/permissions/request)

当前没有必需或可选的站点主机权限，没有 `<all_urls>` 授权，也没有网页内容脚本。P0 不申请 `history`、`bookmarks`、`identity`、`sessions`、`notifications`、`unlimitedStorage`、`scripting` 或 `alarms`。品牌图标和网站占位图随扩展打包；正文使用系统字体回退，不请求远程字体。

Chrome / Edge 的收藏网站图标只通过 `runtime.getURL('/_favicon/')` 构造扩展自身来源的地址，传入收藏网址和图标尺寸，不直接请求网站或第三方图标服务，也不申请浏览历史权限。Firefox 不使用此 Chromium 端点，直接显示包内统一 PNG 占位图；读取失败也回退到该占位图。端点与 `favicon` 权限依据：[Chrome 网站图标文档](https://developer.chrome.com/docs/extensions/how-to/ui/favicons)。

## 已知联网场景

当前版本的扩展 UI 和后台没有远程 `fetch()`，不抓取页面、RSS 或贡献数据。扩展页面脚本只从包内加载；当前生产 CSP 的 `connect-src` 限定自身来源。

以下操作会由浏览器发起正常网页导航：

- 提交网页搜索：将搜索词交给浏览器默认引擎，或用户在Tabvo中明确选择的DuckDuckGo、Google或Bing，不改变浏览器全局默认搜索设置；完整HTTP(S)地址会直接导航，带账号/密码的URL会拒绝。
- 打开收藏：访问用户选择的网址。

目标网站、用户所选搜索服务及浏览器可能因此接收 IP 地址、浏览器信息、相应查询词或 URL，并按浏览器的正常导航、Cookie 和登录状态处理。它们的网络处理和隐私政策独立于 Tabvo；这些导航不会把 Tabvo 的便笺或整库副本发送给网站。浏览器自身的更新、扩展商店、同步或操作系统备份行为由相应软件管理，不是 Tabvo 厂商遥测。

离线时 Space、收藏编辑、便笺及历史等本地能力可用；外部网页访问及搜索仍取决于网络。

## 数据保留、删除与恢复

Tabvo 没有按时间自动删除业务记录。便笺历史按每篇最多 20 版保留，并受 768 KiB 单版、4 MiB 单篇含历史、16 MiB 全部便笺含历史限制。字节额度不足时明确拒绝新写入，不截断正文。

可以在界面中删除收藏和便笺。删除便笺会删除其历史；删除文件夹会先移出其中收藏；删除 Space 时默认迁移收藏，也可明确选择删除其中收藏。清除整个扩展来源的数据或浏览器配置文件会失去本机数据和密钥；卸载扩展也可能移除其本机存储，应视为可能不可逆的数据丢失操作。

临时侧栏路由的接收有效期为 15 秒；自有工作台页面登记的检索有效期为 30 分钟。消费或页面、标签、窗口退出时按对应类型尝试清理。这些有效期不是定时安全擦除保证；过期元数据可能在浏览器会话内保留，但不会被当作有效路由。两类记录都不含便笺正文或收藏列表。[Chrome storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)

不可导出密钥不是操作系统硬件密钥。当前版本没有系统钥匙串绑定、恢复口令、备份导入或远程找回。清空配置文件、丢失密钥或丢失设备后，不能凭密文、账号或重装恢复数据。完整配置文件副本和已控制本机或扩展上下文的攻击者不在这一本地加密方案的防护承诺内。

应用删除不承诺擦除磁盘残留、浏览器内部日志、操作系统备份或用户自行复制的文件；Tabvo 没有服务器副本可代为恢复或远程删除。

## 尚未提供的功能

P0 不包含 WebDAV/Git/OSS/S3 或网盘同步、RSS、稍后读正文抽取/高亮、GitHub 贡献抓取、定时备份、书签/历史搜索或隐藏模式。路线图不能视为已启用的联网能力。

这些功能只有在后续阶段实现并验收后才会开放；届时必须更新权限、数据去向、保留策略和隐私自查。当前没有同步端点、云凭据或同步密码需要处理，也不会上传设备密钥。
