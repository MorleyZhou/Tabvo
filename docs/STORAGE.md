# Tabvo P0 本地存储说明

对应版本：0.1.0 / P0。核对日期：2026-11-30。本文描述已经实现的本地数据层；云同步、备份及其他阶段不属于当前能力。

## 数据位置与结构

本地主副本是扩展自身来源下的 IndexedDB，库名 `tabvo-vault`，版本 `1`。不同浏览器、配置文件和扩展来源各有独立数据，Tabvo 不会把业务记录写入 `chrome.storage.sync`。实际类型见 [types.ts](../src/data/types.ts)，操作及约束见 [repository.ts](../src/data/repository.ts)。

| Object store | 键与内容                                      | 是否含明文业务正文            |
| ------------ | --------------------------------------------- | ----------------------------- |
| `records`    | `keyPath: 'key'`，每条记录一个加密信封        | 否；只有信封元数据、IV 与密文 |
| `keys`       | `device-key` → 不可导出的 AES-GCM `CryptoKey` | 不保存原始密钥字节或口令      |
| `meta`       | `revision` → 本机写入版本号                   | 仅版本号                      |

`records` 内的命名空间如下。Space 的收藏与文件夹通过 `navigation.spaceId` 关联，不在 Space 记录中再复制一份列表。

| 命名空间       | 记录字段                                                                                          | 范围                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `spaces`       | `id, name, color, icon, createdAt`                                                                | 收藏组织信息                                                                            |
| `navigation`   | `id, type: site/folder, title, url?, icon?, folderId, spaceId, order`                             | 按 Space 分隔；文件夹不可嵌套、不可含 URL                                               |
| `notes`        | `id, title, body, updatedAt`                                                                      | 所有 Space 共享；正文为纯文本                                                           |
| `note_history` | `id, noteId, title, body, createdAt`                                                              | 全局便笺的有界完整版本                                                                  |
| `sessions`     | `id, title, createdAt, tabs, groups`                                                              | 仅本机的显式会话快照                                                                    |
| `settings`     | 固定 ID `settings`，含 `currentSpaceId, defaultSpaceId, language, searchEngine, workbenchLayout?` | 当前浏览器配置文件；searchEngine 控制首页所选搜索导航，workbenchLayout 保存全局网格布局 |

会话标签只保存 `url, title, pinned, order, group?`；组只保存 Tabvo 自有 `id, title, color?`。原生浏览器 `tabId`、`groupId` 不进入持久记录。浏览器组 ID 到 Tabvo ID 的映射只在一次捕获调用的内存中存在。

工作台布局保存日期时间、搜索、便笺等组件的网格位置和规格，属于全局本机设置，不按 Space 分隔。`workbenchLayout` 未设置时使用默认三组件布局，`[]` 是用户主动清空后的真实空布局，不能自动回填。保存发生在加密数据库中，不放入 `chrome.storage.sync`。写入前校验只接受唯一的 clock/search/notes、整数坐标、7×5边界和互不重叠：clock/search仅允许宽型3×1，notes只允许1×1、2×1或2×2。非法尺寸、越界、重叠或重复组件整次拒绝，不存入一个可能令窄视口失效的大矩形；只保留id/x/y/width/height规范字段。仅改变视口宽度时使用临时显示投影，不写数据库；用户在窄屏主动编辑并点“完成”后才保存当前摆放为全局布局，日期时间/搜索的持久规范尺寸仍为3×1，不把投影后的较窄尺寸直接写入。首页移除命令/会话卡片不删除对应业务数据；它们仍可经命令或右键入口打开。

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
| 会话与设置     | `local`          |

解密后还会检查密文内部的 `namespace`、`id` 是否与外部信封一致，并校验 `key` 格式。篡改 IV、AAD 或密文会使认证失败，数据层不会以空数据覆盖失败的记录。信封的命名空间、ID、Space 关联、记录数量、大小及 `revision` 并未加密；业务名称、URL、正文及快照内容位于密文中。实现见 [crypto.ts](../src/data/crypto.ts)。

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

便笺编辑的保存请求可通过扩展内部 runtime 消息交给后台事件处理，以减少编辑页面关闭打断已接收保存的情况。正文只在扩展内存和消息中短暂存在，进入 IndexedDB 前仍由上述数据层加密；P0 没有持久任务队列，不承诺浏览器进程强制终止后恢复尚未提交的输入。

## 业务约束与限额

以下是 Tabvo 的应用约束，并非浏览器配额。字节大小以 UTF-8 JSON 编码计算，含相应记录字段的编码开销；`1 KiB = 1024` 字节，`1 MiB = 1024²` 字节。

| 内容             | P0 约束                                    | 达到边界时               |
| ---------------- | ------------------------------------------ | ------------------------ |
| 便笺完整版本     | 标题和正文 JSON 最多 768 KiB，包括当前版本 | 拒绝本次保存；不截断正文 |
| 每篇历史         | 最多 20 版                                 | 新增历史时移除最旧版本   |
| 单篇便笺及历史   | 当前记录 + 历史数组最多 4 MiB              | 拒绝本次保存             |
| 全部便笺及历史   | 最多 16 MiB                                | 拒绝本次保存             |
| 本机会话数量     | 最多 50 个                                 | 拒绝新会话，不删除旧会话 |
| 单会话标签数量   | 最多 500 个                                | 拒绝新会话               |
| 全部会话标签数量 | 最多 2000 个                               | 拒绝新会话               |
| 全部会话 JSON    | 最多 4 MiB                                 | 拒绝新会话               |

便笺每次**有效修改**会保存被替换的上一版本；内容没有变化时不新增历史。恢复历史前先保存当前正文，再替换成所选版本。删除便笺也删除其全部历史。当前没有单独清理历史的 UI；大便笺达到字节上限后会显示保存失败，而不是进一步自动清理历史。

首次创建的默认 Space 及未指定图标、颜色的新 Space 使用 `●` 图标和 `#D9C7A8` 主题色；已有 Space 不做隐式迁移。至少保留一个 Space。删除 Space 默认把收藏及文件夹移到默认 Space；显式选择删除才删除这些记录，便笺和会话不随 Space 删除。删除文件夹时先把网址移到所选同 Space 文件夹或根目录，不连带删除网址。收藏只接受不含 URL 账号密码的 HTTP/HTTPS 地址。

会话只通过用户明确保存产生，不持续维护活动标签列表。P0 可保存当前窗口，或将当前 Space 的**收藏网址**保存成快照；后者不声称 Space 绑定了一组活动标签。支持 HTTP/HTTPS 和安全的新标签/空白页标记；遇到其他受保护或不支持的地址，明确拒绝整份捕获。预览不打开标签；确认恢复后以每批最多 10 个后台标签打开，会话记录保留。标签恢复是浏览器外部操作，失败时已经打开的标签不会自动关闭，界面显示已打开数量；保存的会话仍保持原样。

## 临时状态、保留与恢复限制

业务设置同样存入加密库。`storage.session` 只保存两类扩展内部的临时路由元数据，不保存正文、收藏列表、浏览标签快照或访问凭据：

| 临时记录                           | 内容与用途                                                                                            | 有效性与清理                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `tabvo:sidebar-request:<windowId>` | 随机请求 ID、视图 ID、少量参数、窗口 ID、时间戳；把组件列表请求交给同窗口侧栏                         | 接收有效期 15 秒；消费后删除；侧栏关闭或窗口移除时尝试清理                                 |
| `tabvo:workspace-page:<tabId>`     | 仅 Tabvo 自己工作台的 tab ID、窗口 ID、随机页面 token、更新时间和启动标记；用于从侧栏返回同窗口工作台 | 检索有效期 30 分钟；页面显示、聚焦或路由变化时刷新；页面退出、标签关闭和窗口移除时尝试清理 |

这些时间都是本项目的路由有效性规则，不是浏览器容量或后台定时任务保证。过期判断在接收或检索时进行，过期元数据也可能保留到本次浏览器会话结束，但不会作为有效路由使用。工作台登记不含外部网页 URL 或标题，不能当成浏览历史；登记中的浏览器 tab ID 只在内存型 `storage.session` 使用，不进入 IndexedDB、同步或备份。复用前需要核实目标仍是 Tabvo 工作台，不能仅凭陈旧 tab ID 导航其他网页。实现见 [workspace.ts](../src/platform/workspace.ts)，兼容与复用依据见 [工作台路由说明](WORKSPACE-API-SOURCES.md)。[Chrome storage.session](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)

不可导出不等于硬件密钥绑定。Tabvo 的设备密钥实际依赖此浏览器配置文件及其存储环境；没有使用系统钥匙串、硬件安全模块或恢复口令。完整配置文件副本、已控制的扩展上下文或操作系统攻击者，不在这一本地加密方案的防护承诺内。MDN 对 `extractable` 的定义仅保证相关 Web Crypto 导出操作受限。[MDN CryptoKey.extractable](https://developer.mozilla.org/en-US/docs/Web/API/CryptoKey/extractable)

数据默认持续保留，直至用户删除、浏览器清除此来源数据、卸载或配置文件丢失。密钥缺失后只有密文不能恢复，Tabvo P0 没有账号恢复、云副本、导出导入或备份恢复流程。删除是应用及浏览器存储层面的删除，不承诺对磁盘残留、操作系统备份或用户已经复制的数据进行安全擦除。

## 验证与未来阶段边界

执行：

```sh
npm run typecheck
npx vitest run tests/data.test.ts
```

数据测试覆盖不可导出密钥、独立 IV、AAD/密文篡改拒绝、同配置文件重开读取、缺失密钥保留密文、加密失败无提交、同步 IDB 写失败后已排队写入/删除回滚、未变化记录不重新加密、跨页面首次初始化及写入竞态、Space/文件夹约束、历史恢复与全部便笺/会话限额。测试使用真实 Web Crypto 与 `fake-indexeddb`；真实浏览器验证以阶段验收记录为准。

P0 没有 `reading`、`reading_content`、RSS、同步配置、同步密码、云端信封、同步冲突副本、加密备份文件或隐藏密码集合。P1/P2 的同步、正文抽取、RSS、备份及贡献缓存需要各自实现和验收，不能从本地信封推断云端格式或宣称已具备恢复能力。
