# Tabvo P0 本地存储说明

对应版本：0.1.0 / P0。核对日期：2026-12-04。本文描述已经实现的本地数据层；云同步、备份及其他阶段不属于当前能力。

## 数据位置与结构

本地主副本是扩展自身来源下的 IndexedDB，库名 `tabvo-vault`，版本 `1`。不同浏览器、配置文件和扩展来源各有独立数据，Tabvo 不会把业务记录写入 `chrome.storage.sync`。实际类型见 [types.ts](../src/data/types.ts)，操作及约束见 [repository.ts](../src/data/repository.ts)。

| Object store | 键与内容                                      | 是否含明文业务正文            |
| ------------ | --------------------------------------------- | ----------------------------- |
| `records`    | `keyPath: 'key'`，每条记录一个加密信封        | 否；只有信封元数据、IV 与密文 |
| `keys`       | `device-key` → 不可导出的 AES-GCM `CryptoKey` | 不保存原始密钥字节或口令      |
| `meta`       | `revision` → 本机写入版本号                   | 仅版本号                      |

`records` 内的命名空间如下。Space 的收藏与文件夹通过 `navigation.spaceId` 关联，不在 Space 记录中再复制一份列表。

| 命名空间       | 记录字段                                                                             | 范围                                                                 |
| -------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `spaces`       | `id, name, color, icon, createdAt`                                                   | 收藏组织信息                                                         |
| `navigation`   | `id, type: site/folder, title, url?, icon?, folderId, spaceId, order`                | 按 Space 分隔；文件夹不可嵌套、不可含 URL                            |
| `notes`        | `id, title, body, updatedAt`                                                         | 所有 Space 共享；正文保存 Folio 富文本文档快照字符串                 |
| `note_history` | `id, noteId, title, body, createdAt`                                                 | 全局便笺的有界完整版本                                               |
| `todo_lists`   | `id, title, createdAt, updatedAt`                                                    | 全局待办清单，标题加密保存                                           |
| `todo_tasks`   | `id, listId, title, description, dueDate, completed, revision, createdAt, updatedAt` | 任务与清单分开保存；任务正文不进入 widget 配置或侧栏路由             |
| `settings`     | 固定 ID `settings`，含 `currentSpaceId, defaultSpaceId, language, workbench?`        | 当前浏览器配置文件；`workbench` 保存组件实例、实例配置与全局网格布局 |

组件定义与业务实现位于 `src/widgets/`，通用类型和注册表位于 `src/widget-system/`，`src/workspace/` 只作为通用宿主。`TabvoRepository` 通过注入的目录默认值及校验器初始化、校验组件数据，不导入具体组件实现。本轮采用当前实例模型，不提供旧数据迁移或旧字段兼容层。

便笺 `body` 使用 `tabvo:folio:1\n` 前缀与 Folio v1 JSON 快照，块结构、标记、表格、分栏和内嵌图片统一进入原有加密、容量限制及历史恢复路径，不另存明文 HTML。编解码及可读摘要由 `src/widgets/notes/content.ts` 持有；普通文本按原有换行读取为段落，只有实际编辑才保存富文本格式。未知版本、损坏文档或不安全链接明确拒绝解析，保留原字符串，不转换成空正文。已有便笺仍在输入事件内提交后台保存；新草稿在首次显式保存前只存在于页面内存。

待办复用相同的 AES-GCM 信封和 IndexedDB CAS 提交流程，不增加明文数据存储。首次使用没有示例清单或任务；创建和保存动作才写入。最多 128 个清单、10000 项任务，总量 4 MiB；任务标题最多 500 字符、备注最多 10000 字符。完整编辑需匹配任务 `revision`，冲突时拒绝覆盖；勾选完成只修改最新记录的完成字段，不回写旧标题或备注。删除清单同时删除其任务，删除工作台组件保留清单与任务。不存在的清单不会被自动重新创建。

专注计时器的时长、截止时间、暂停剩余时长和状态保存在各自实例配置；只在操作时写入，不逐秒保存。倒数日配置只含标题、目标日及其时区，不复制日历或任务数据。两者都不依赖常驻后台，也不提供关页通知。

待办交互重设计新增可选 `important`、`myDayDate`、`steps`：旧记录缺少时按 false、null、空步骤显示，新记录保存规范默认值。步骤最多 100 项，标题最多 500 字符且 ID 唯一。`myDayDate` 独立于 `dueDate`，跨日不删除或改写任务。重要、当天计划、完成及移动操作对最新记录作字段修改，移动同时触碰原/目标清单；完整步骤/正文编辑仍需 revision 匹配，额度检查及加密提交保持原子。

第二批日程新增 `calendars` 与 `calendar_events` 加密命名空间。日历记录为 `id/title/color/createdAt/updatedAt`；事件记录为 `id/calendarId/title/description/allDay/start/end/timeZone/revision/createdAt/updatedAt`。全天事件保存 `YYYY-MM-DD` 日期与不包含的结束日，定时事件保存 UTC ISO 时间；两种类型都要求结束晚于开始并验证时区。最多 128 个日历、10000 项事件，总量 8 MiB；事件标题最多 500 字符、备注最多 10000 字符。编辑需匹配 `revision`，删除日历只级联本日历事件，移除组件不删除事件。首次不创建示例日历。

计算器与文本工具不设长期业务数据命名空间，配置只保存模式、单位、默认工具等偏好。计算器完成的算式/结果与显式记录的换算，以单记录键暂存 `storage.session`，按来源实例和会话 token 隔离，每范围最多 30 条、全部范围最多 100 条，可在侧栏清空；临时记录不进入 IndexedDB 加密库、路由或日志，不逐键保存输入。文本工具的文本、结果与导入文件只在当前页面内存，不保存片段或历史。两者均不加载远程代码。

`settings.workbench` 属于全局本机设置，不按 Space 分隔，结构如下：

| 字段          | 保存内容                                                             |
| ------------- | -------------------------------------------------------------------- |
| `revision`    | 工作台整体版本号，用于完整编辑草稿的冲突检查                         |
| `instances[]` | `instanceId, componentType, sizeId, configVersion, revision, config` |
| `layout[]`    | `instanceId, x, y, width, height`，通过实例 ID 与实例一一对应        |

初次初始化时由已注册定义生成日期时间、搜索与便笺三个默认实例；已保存的 `instances: []`、`layout: []` 是真实空工作台，不自动回填。实例 ID 与组件类型分离，多个日期时间实例各自保存时区、小时制和标签；搜索实例的 `config.engine` 接受 `default`、`duckduckgo`、`google`、`bing`，初始 `default` 跟随浏览器默认搜索服务。便笺实例的 `config.noteIds` 保存选择范围，空数组表示全部便笺；正文仍只存在独立便笺记录中。

数据层最多接受 140 个实例，要求实例 ID 唯一、实例与占位一一对应、整数坐标、14×10 边界且互不重叠。所有工作台组件必须声明 1×1 基础尺寸，其他尺寸自行扩展；计算器和文本工具允许独立多实例。已注册组件还需通过配置解析、配置版本、声明尺寸与数量限制。配置必须是有限深度的有效 JSON；通用存储上限为每实例 64 KiB，当前目录校验进一步限制已注册配置为 32,768 字节。非法配置、尺寸、越界、重叠或重复单实例整次拒绝。未注册类型的配置与规范占位继续保留。

组件移除旧尺寸后，读取已存档实例时先匹配相同几何，否则缩小为该组件的 1×1；保留 ID、配置、坐标，实例与工作台 revision 各增一，经 CAS 一次提交，热插拔后读取同样落盘。未知模块和不支持配置版本不自动转换。归整只用于旧存档，新写入不调用归整，仍严格拒绝未声明的尺寸及不匹配的占位。

`workbench.gridVersion: 2` 标记细分网格。未带标记的 7×5 旧存档先验证，再将 x、y、width、height 同时乘二，保留 sizeId、配置、实例版本、空布局和未知模块。升级使 workbench revision 增一，经现有全库 CAS 和加密提交一次落盘；跨页重试读取已标记版本，不会二次缩放。损坏或越界的旧布局拒绝写入。

仅改变视口宽度时使用临时显示投影，不写数据库；用户在窄屏主动编辑并点“完成”后才保存当前摆放为全局布局，持久宽高仍以各组件声明的规范尺寸为准。组件的移除仅删除实例和占位，不删除其引用的便笺等业务记录。

## 加密信封与 AAD

密钥由以下调用生成，限定用途为加密和解密：

```ts
crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
```

`extractable: false` 禁止通过 `exportKey()` / `wrapKey()` 导出密钥。`CryptoKey` 是 structured clone 支持的类型，IndexedDB 使用这一机制存储对象，因此直接持久化 `CryptoKey`，无需先导出原始字节。[MDN generateKey](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey)、[MDN CryptoKey.extractable](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey/extractable)、[MDN structured clone](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm)

每条业务记录先将 `{ namespace, id, value }` JSON 编码为 UTF-8，再使用 AES-256-GCM 加密。每次加密生成新的 12 字节随机 IV，显式设置 `tagLength: 128`。AES-GCM 要求同一密钥下的 IV 不重复；96 位 IV 是 MDN 所引用规范的推荐长度。AAD 必须与加密时相同，否则解密失败。[MDN AesGcmParams](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams)

本地信封是 IndexedDB 结构化对象，而非云端传输格式：

```ts
{
  key: `${namespace}:${id}`,
  namespace,
  id,
  space,
  iv: Uint8Array,       // 12 bytes
  ciphertext: ArrayBuffer // Web Crypto 的密文及认证标签
}
```

AAD 精确格式为 UTF-8 编码的：

```text
tabvo-vault:1:<space>:<id>
```

| 记录           | AAD 的 `space`   |
| -------------- | ---------------- |
| Space 自身     | 该 Space 的 ID   |
| 收藏与文件夹   | 所属 Space 的 ID |
| 便笺与便笺历史 | `global`         |
| 设置           | `local`          |

解密后还会检查密文内部的 `namespace`、`id` 是否与外部信封一致，并校验 `key` 格式。篡改 IV、AAD 或密文会使认证失败，数据层不会以空数据覆盖失败的记录。信封的命名空间、ID、Space 关联、记录数量、大小及 `revision` 并未加密；业务名称、URL和正文位于密文中。实现见 [crypto.ts](../src/data/crypto.ts)。

## 并发与原子写入

每次操作按以下顺序执行：

1. 在同一个只读事务中读取全部加密记录和 `revision`，随后解密到本次操作的内存快照。
2. 为本次操作建立各记录的 JSON 值和 Space 元数据对照，在内存快照上执行业务变更及限额校验，再计算新增、修改、删除的记录集合。此对照只在单次操作内存活，不作为长期明文缓存。
3. 在打开写事务之前，只加密新增或变化的记录；未变化的记录保持原密文和 IV。IndexedDB 在没有待处理请求时可能自动提交，不能把已开启的写事务闲置在那里等待 Web Crypto。[MDN IndexedDB 术语](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Basic_Terminology)
4. 在同一个 `records + meta` 读写事务内比较最新 `revision`；相同才逐条 `delete()` 删除项、`put()` 新增或修改项，并递增版本，不清空整个 store。
5. 如果另一个页面已经提交，则放弃当前候选结果，从最新快照重试，最多 24 次。持续争用时返回明确错误。
6. 所有写请求成功且事务 `complete` 后才发出刷新通知。同步抛出的 `put()` 错误也会显式 `abort()`，防止已排队的其他写入或删除单独生效。

IndexedDB 的读写事务提供这一提交/回滚边界；浏览器配额不足或写入失败会导致事务中止。原子提交是 IndexedDB API 层面的保证，不等于对操作系统崩溃、断电或磁盘损坏提供额外持久性保证。[MDN IDBTransaction](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction)

首次密钥写入同样通过事务检查现有密钥，避免两个扩展页面首次打开时各自覆盖设备密钥。如果库内已有密文而密钥缺失，返回 `KEY_MISSING` 并保留密文，不生成替换密钥。

跨页面的 `BroadcastChannel` 只传递“数据已改变”通知，接收方重新读库，不通过频道传播业务正文。P0 的本机 CAS 防止不同页面对其他记录的更新互相覆盖；两页同时修改同一条便笺时，后成功提交的字段变更生效，不提供云端式冲突预览。每次提交只加密和写入变化记录；当前读取和操作仍会读取并解密整份快照，尚未完成大规模真实数据的首屏与编辑性能基准。初始化就绪状态只缓存完成标记，不长期保留初次加载的明文快照。

组件创建同时提交实例与占位；配置更新、尺寸切换和移除检查实例 `revision`，尺寸与其宽高在同一次提交中更新。布局编辑的“完成”通过 `saveWorkbench(draft, expectedWorkbenchRevision)` 检查工作台整体版本，若其他页面已更新任意组件配置或布局则拒绝旧草稿，避免覆盖新配置；实例版本由数据层根据有效变更递增，不信任调用方伪造的版本号。布局单独写入时在每次 CAS 重试中保留最新实例配置。

新便笺草稿只有首次显式保存才调用创建接口；打开页面、输入和失焦不写入业务库。已有便笺编辑的保存请求可通过扩展内部 runtime 消息交给后台事件处理，以减少编辑页面关闭打断已接收保存的情况。正文只在扩展内存和消息中短暂存在，进入 IndexedDB 前仍由上述数据层加密；P0 没有持久任务队列，不承诺浏览器进程强制终止后恢复尚未提交的输入。

## 业务约束与限额

以下是 Tabvo 的应用约束，并非浏览器配额。字节大小以 UTF-8 JSON 编码计算，含相应记录字段的编码开销；`1 KiB = 1024` 字节，`1 MiB = 1024²` 字节。

| 内容           | P0 约束                                    | 达到边界时               |
| -------------- | ------------------------------------------ | ------------------------ |
| 便笺完整版本   | 标题和正文 JSON 最多 768 KiB，包括当前版本 | 拒绝本次保存；不截断正文 |
| 每篇历史       | 最多 20 版                                 | 新增历史时移除最旧版本   |
| 单篇便笺及历史 | 当前记录 + 历史数组最多 4 MiB              | 拒绝本次保存             |
| 全部便笺及历史 | 最多 16 MiB                                | 拒绝本次保存             |

便笺每次**有效修改**会保存被替换的上一版本；内容没有变化时不新增历史。恢复历史前先保存当前正文，再替换成所选版本。删除便笺也删除其全部历史。当前没有单独清理历史的 UI；大便笺达到字节上限后会显示保存失败，而不是进一步自动清理历史。

首次创建的默认 Space 及未指定颜色的新 Space 使用 `#D9C7A8` 主题色；界面不再提供 Space 图标，历史 `icon` 元数据保留但不使用。已有 Space 不做隐式迁移。至少保留一个 Space。删除 Space 默认把收藏及文件夹移到默认 Space；显式选择删除才删除这些记录，便笺不随 Space 删除。删除文件夹时先把网址移到所选同 Space 文件夹或根目录，不连带删除网址。收藏只接受不含 URL 账号密码的 HTTP/HTTPS 地址。

## 临时状态、保留与恢复限制

业务设置同样存入加密库。`storage.session` 保存两类临时路由元数据及计算器的有界会话历史，不保存便笺正文、收藏列表、浏览标签快照或访问凭据：

| 临时记录                                           | 内容与用途                                                                                            | 有效性与清理                                                                               |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `tabvo:sidebar-request:<windowId>`                 | 随机请求 ID、视图 ID、少量参数、窗口 ID、时间戳；把组件列表请求交给同窗口侧栏                         | 接收有效期 15 秒；消费后删除；侧栏关闭或窗口移除时尝试清理                                 |
| `tabvo:workspace-page:<tabId>`                     | 仅 Tabvo 自己工作台的 tab ID、窗口 ID、随机页面 token、更新时间和启动标记；用于从侧栏返回同窗口工作台 | 检索有效期 30 分钟；页面显示、聚焦或路由变化时刷新；页面退出、标签关闭和窗口移除时尝试清理 |
| `tabvo.calculator.session-history.v1:<scope>:<id>` | 来源实例、会话 token、计算或换算记录；供详情与侧栏历史共享                                            | 每范围 30 条、总计 100 条；主动清空或浏览器会话结束后清除                                  |

这些时间都是本项目的路由有效性规则，不是浏览器容量或后台定时任务保证。过期判断在接收或检索时进行，过期元数据也可能保留到本次浏览器会话结束，但不会作为有效路由使用。工作台登记不含外部网页 URL 或标题，不能当成浏览历史；登记中的浏览器 tab ID 只在内存型 `storage.session` 使用，不进入 IndexedDB、同步或备份。复用前需要核实目标仍是 Tabvo 工作台，不能仅凭陈旧 tab ID 导航其他网页。实现见 [workspace.ts](../src/platform/workspace.ts)，兼容与复用依据见 [工作台路由说明](WORKSPACE-API-SOURCES.md)。[Chrome storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)

从网格组件发起的实例范围参数使用 `widget: { version: 1, sourceInstanceId, selectedItemId? }`；工作台自动联动另携带 `workspaceLink: { version, token, mode, componentType, sourceInstanceId?, selectedItemId? }`，其中 mode 为 attach、update 或 return。侧栏根据最新持久实例配置生成列表范围，路由不保存组件配置、便笺正文或打开时的数据快照；来源实例被移除或失效时显示失效状态，不悄悄退回其他实例的数据。正文路由使用 `#components/<componentType>/<itemId>`，空白草稿使用 new；可选 query 仅携带 link token 和来源实例标识，不携带正文。

不可导出不等于硬件密钥绑定。Tabvo 的设备密钥实际依赖此浏览器配置文件及其存储环境；没有使用系统钥匙串、硬件安全模块或恢复口令。完整配置文件副本、已控制的扩展上下文或操作系统攻击者，不在这一本地加密方案的防护承诺内。MDN 对 `extractable` 的定义仅保证相关 Web Crypto 导出操作受限。[MDN CryptoKey.extractable](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey/extractable)

数据默认持续保留，直至用户删除、浏览器清除此来源数据、卸载或配置文件丢失。密钥缺失后只有密文不能恢复，Tabvo P0 没有账号恢复、云副本、导出导入或备份恢复流程。删除是应用及浏览器存储层面的删除，不承诺对磁盘残留、操作系统备份或用户已经复制的数据进行安全擦除。

## 验证与未来阶段边界

执行：

```sh
npm run typecheck
npx vitest run tests/data.test.ts tests/data-layout.test.ts tests/widget-runtime-integration.test.ts
```

数据测试覆盖不可导出密钥、独立 IV、AAD/密文篡改拒绝、同配置文件重开读取、缺失密钥保留密文、加密失败无提交、同步 IDB 写失败后已排队写入/删除回滚、未变化记录不重新加密、跨页面首次初始化及写入竞态、Space/文件夹约束、历史恢复与全部便笺限额。工作台测试另覆盖真实目录默认实例、独立配置、尺寸与占位原子更新、单实例限制、注销后数据保留与重新注册、ID-only 侧栏路由及工作台版本冲突。测试使用真实 Web Crypto 与 `fake-indexeddb`；真实浏览器验证以阶段验收记录为准。

P0 没有 `reading`、`reading_content`、RSS、同步配置、同步密码、云端信封、同步冲突副本、加密备份文件或隐藏密码集合。P1/P2 的同步、正文抽取、RSS、备份及贡献缓存需要各自实现和验收，不能从本地信封推断云端格式或宣称已具备恢复能力。
