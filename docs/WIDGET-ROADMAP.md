# Widget 候选与 TS / Wasm 技术调研

调研日期：2026-12-03。本文基于当前工作树与官方资料，记录候选方案，不代表已实现或已经排期；没有进行性能测试、构建或浏览器验收。

实现更新（2026-12-04）：第一批待办清单、专注计时器、倒数日，以及第二批计算器与单位转换、本地日程、本地文本工具，已按 TS / React 方案加入 `src/widgets/`，由组件库按需添加，原有默认首页不变。待办与日程使用独立加密业务数据和侧栏投影；计算器及文本工具的输入仅留页面内存。未增加联网、通知或 Wasm 权限。实现规格见 [组件开发标准](WIDGET-DEVELOPMENT.md)，数据边界见 [存储说明](STORAGE.md)。下方候选表保留原调研建议，重复事件、ICS 导入、云账号及后台提醒仍未实现；性能和用户交互验收不由代码检查替代。

## 建议结论

继续以 **TypeScript + React 开发 widget**。下一批优先考虑本地待办清单、专注计时器、倒数日；它们与新标签页的快速查看、轻量操作和侧栏列表契合，也可以在不增加联网能力的条件下成立。

Wasm 暂不作为 widget 的另一套开发框架。将来若出现大文本比较、批量解析或图片处理，先比较 TS Worker 与 Wasm Worker，再决定是否引入计算内核。卡片、设置、侧栏、路由、权限和数据提交继续使用 TS。Wasm 本身不能直接访问 DOM，需要 JavaScript 桥接浏览器能力，官方也将其定位为 JavaScript 的补充。[WebAssembly 概念](https://developer.mozilla.org/en-US/docs/WebAssembly/Guides/Concepts)

## 当前代码能提供什么

以下是代码现状，而非候选功能：

| 范围           | 当前事实与依据                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 已有模块       | `src/widgets/` 下有 clock、search、notes、favorites。前三者有工作台 widget；favorites 当前提供侧栏。                                                            |
| 当前规格       | clock：1×1、1×2、2×2、3×1、4×1，多实例；search：3×1，单实例；notes：1×1、2×1、2×2，单实例并有侧栏列表。规格来自各模块 `index.ts` 与 notes 的 `config.ts`。      |
| 模块契约       | `src/widget-system/contract.ts` 已分离定义、实例、布局；支持 sizes、multiplicity、JSON config、异步 View / Settings / Preview、document 与 sidebar projection。 |
| 数据边界       | `src/data/types.ts` 当前只有 Space、收藏、便笺、历史、设置与工作台状态。不存在待办、日程、阅读订阅等业务数据域，新增 widget 不等于这些存储能力已经具备。        |
| 配置边界       | `registry.ts` 校验 JSON 配置并限制输入序列化体积为 32 KiB。实例配置适合偏好、筛选和业务记录引用；任务全集、文件、正文、事件全集应另有业务存储。                 |
| 布局与生命周期 | canonical 网格为 7×5；窄屏临时投影另算。宿主提供 editing、visibility、AbortSignal 等信息，组件应据此停止无用计时、订阅和计算。                                  |
| 工具链         | 当前声明 WXT 0.21.5、React 19.3.1、TS 7.0.2；本地安装的 Vite 为 8.4.0。尚无 Rust / Emscripten / Wasm 专用构建流程。                                             |

当前 `src/platform/manifest.ts` 的权限与策略：

- Chrome / Edge 必需权限为 storage、activeTab、search、sidePanel、favicon；Firefox 为 storage、activeTab、search。可选权限只有 tabs。
- `host_permissions` 为空；没有 alarms、notifications、内容脚本或远程数据源授权。
- 扩展页 CSP 为 `script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'`，尚未启用 Wasm 编译执行。
- 声明最低 Chrome 116、Firefox 128。依赖浏览器新特性的功能需要分别核验，不能仅按开发机版本判断可用。

现有便笺卡片打开组件首页的未保存草稿，首次保存才创建记录；已有便笺经侧栏列表进入详情。新 widget 应遵循相同的“工作台操作、侧栏列表、共享数据实时读取”职责，不能把业务全集塞进侧栏打开参数或临时会话存储。

## 候选组件与优先级

下表的优先级是调研建议，尺寸也是初始设计建议，均需在 7×5 布局、窄屏投影和键盘操作中确认。

| 优先级       | 候选与主要用途                                                 | 建议尺寸 / 实例                                                     | 侧栏联动                                   | 数据、权限与联网边界                                                                                                           | 技术建议                                        |
| ------------ | -------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| 第一批       | 待办清单：查看今日任务、勾选完成、快速录入                     | 2×1、2×2；多实例，每实例绑定一个清单或筛选                          | list；列出同一清单，工作台负责完整编辑     | 新增本地加密任务与清单数据域；配置只存清单 ID / 筛选，不增加网络或权限                                                         | TS，重点是原子更新、跨页面订阅与无障碍          |
| 第一批       | 专注计时器：开始 / 暂停专注，查看剩余时间                      | 1×1、2×1；可多实例，明确同时运行的产品规则                          | 初版 none，不为简单计时强加列表            | 可见页面计时无新增权限；保存开始 / 截止时间和运行状态，不逐秒写配置。关闭页面后的通知另立需求                                  | TS + 时间戳计算；Wasm 不提高计时可靠性          |
| 第一批       | 倒数日 / 日期计算：离目标日期还有几天，日期间隔                | 1×1、2×1；多实例，每个独立目标                                      | 初版 none；若后续管理多个事件再设计 list   | 少量标题、日期、时区可放 config；本地计算，无网络。法定节假日、农历等数据另行核验                                              | TS / Intl；先明确日历日与精确时长语义           |
| 第二批       | 计算器 / 单位转换：算式、长度、质量、温度等                    | 2×1、2×2；初版单实例                                                | none                                       | 默认不存输入历史、不联网；采用受限表达式解析，不能依赖 eval / new Function。实时汇率不归入离线换算                             | TS；普通算式没有 Wasm 必要                      |
| 第二批       | 本地日程 / 月历：查看用户录入的事件                            | 2×2、3×2；可多实例绑定不同日历                                      | list；同一 scope 的近期事件                | 新增加密事件数据域；不含云账号。ICS 文件导入需另设计重复事件、时区、大小限制和错误处理；不默认申请日历服务权限                 | TS；大批 ICS 解析先考虑 Worker                  |
| 第二批       | 本地文本工具：JSON 格式化、URL / Base64 编解码、UUID、文本比较 | 2×1 入口、2×2 摘要；完整操作放工作台 document；初版单实例           | 初版 none；只有用户明确保存片段才增加 list | 输入默认仅留内存；不把敏感正文写入 config、日志或 sidebar params。文件导入由用户选择并限制体积                                 | 轻操作 TS；大文本比较 / AST 解析才是 Wasm 候选  |
| 后续独立评估 | RSS / 阅读收件箱、天气、远程活动数据等                         | RSS 可 2×2 / 3×2 多实例并有 list；天气可 2×1 多实例；最终规格待设计 | 仅存在真实条目列表时使用 list              | 需要明确站点范围、请求与缓存策略、离线和失败状态；调整 CSP，按实际跨域方案申请最小主机权限。不能声称现有 manifest 已可直接接入 | 主要仍为 TS；联网等待通常不是 Wasm 可解决的成本 |

排序依据是能否服务于“打开新标签页即获得本机工作信息”，以及对当前权限、存储、交互契约的增量。没有使用商业产品的未经核实能力作比较，也不建议借新组件恢复已经移除的会话或命令面板功能。

专注计时器需要区分“恢复页面时算出正确剩余时间”和“页面关闭后及时提醒”。Chrome service worker 会在空闲后退出，不能依靠全局变量和常驻 interval；后台提醒应持久化截止时间并设计唤醒恢复，而非保持后台永久运行。[扩展 service worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

若后续引入 alarms / notifications，必须补充权限和跨浏览器行为设计。闹钟不会唤醒休眠设备；错过的提醒会在设备恢复后处理。当前官方文档还包含高于本项目最低版本的 API 属性，因此不能直接复制最新示例作为 Chrome 116 / Firefox 128 的实现。[Chrome alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms)

远程数据 widget 应单独立项：当前 `connect-src 'self'` 不允许扩展页直接请求远程接口；解除这一限制后，跨域访问还需按服务端 CORS 与扩展主机授权方案核验，不能将 activeTab 或可选 tabs 视为任意站点数据授权。[Chrome 跨域网络请求](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)

## TS 与 Wasm 的实际差别

| 维度         | 继续 TS / React                                            | Wasm 计算内核                                                         |
| ------------ | ---------------------------------------------------------- | --------------------------------------------------------------------- |
| 卡片与表单   | 直接沿用 React、Base UI、TanStack Form、Lucide 和现有样式  | 仍需 JS / DOM 桥接；整体改用 Rust UI 会额外引入框架与桥接成本         |
| 宿主能力     | 直接使用现有 repository、路由、权限及 sidebar services     | 通过经过约束的 JS imports / 消息调用；不能直接获得更多浏览器权限      |
| 数据模型     | 与 JSON config、列表 DTO、版本与并发校验自然衔接           | 字符串编码、线性内存、边界检查和数据复制需要额外设计                  |
| 首次打开     | 现有异步模块可按组件加载                                   | 增加 glue 与二进制下载 / 本地读取、编译和实例化成本；不能预设比 TS 快 |
| CPU 密集任务 | 先优化算法或移入 TS Worker，保留熟悉的调试路径             | 适合复用成熟本地库、批量数值 / 文本计算，前提是端到端测量有收益       |
| 打包与维护   | 当前单一 npm / WXT 流程                                    | 增加工具链、二进制来源 / 许可证审核、目标特性、资产路径与调试符号维护 |
| 故障与取消   | 普通异步流程可检查 signal；同步大循环同样需要分块或 Worker | 同步 Wasm 运行不会因 signal 自动中断；需协作取消或终止专用 Worker     |
| 隐私         | 当前本机数据策略不变                                       | 使用 Wasm 本身不提供额外隐私承诺，也不会使网络代码变为本地数据        |

“避免主线程卡顿”和“换一种语言执行”是两个决定。Worker 可以先承载 TS，并通过消息返回结果；需要立即取消时可终止 Worker。组件移除或任务替换后应忽略过期结果并释放 Worker，不能只停止 UI loading。[Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)

现有时钟、搜索、便笺与收藏，以及上述第一批候选，均没有已证实的 Wasm 收益。已有浏览器加密能力也不应仅为统一语言而改写成 Wasm。

## 若以后引入 Wasm，需要先解决的扩展边界

### CSP 与代码来源

当前 `script-src 'self'` 会禁用 Wasm。Chrome MV3 与 Firefox MV3 支持通过 `wasm-unsafe-eval` 开启 Wasm，且它不同于 JavaScript 的 `unsafe-eval`。未来验证可以只在原 script-src 中补上该项，保留 `object-src 'none'` 和其他限制；这是待验证方案，本次没有修改 manifest。[Chrome CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)、[Firefox WebExtensions CSP](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/content_security_policy)

JS glue、Worker 和 `.wasm` 都必须随扩展打包。Chrome 将从扩展包外加载执行的 Wasm 也认定为远程代码；CDN 二进制或运行时下载插件不能作为规避 MV3 限制的方案。业务 JSON 数据与可执行代码需要分别对待。[Chrome 远程托管代码规则](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code)

### WXT / Vite 资产与启动

WXT 官方要求把 `.wasm` 放入输出，并按库的 JS API 初始化；可通过 public 资产或 `build:publicAssets` hook 管理资产。其示例面向 content script，包含 `web_accessible_resources`，不能照搬为 Tabvo 自有新标签页 / 侧栏的必要权限。[WXT Assets / WASM](https://wxt.dev/guide/essentials/assets.html#wasm)

Vite 提供 `?init` 和 `?url` 等路径，且小 Wasm 资产可能被内联；Worker 推荐使用静态 `new Worker(new URL(..., import.meta.url), { type: 'module' })`。以后应选一个小型本地模块验证实际输出路径、内联行为与 CSP，不应靠开发服务器成功就认定扩展产物可用。在线最新版还描述了新的导入语法，须按当前锁定工具链选择，不能直接假定所有示例都兼容。[Vite WebAssembly 与 Workers](https://vite.dev/guide/features.html#webassembly)

建议保持模块元数据入口轻量，计算模块在用户打开对应工具或开始任务后再加载。可以在同一页面复用编译后的只读 Module；可变 Memory / 实例状态按任务或 widget 隔离，避免多个实例互相覆盖。不要让每次打开新标签页都预先编译所有未来计算内核。

### 浏览器、线程与调试

本项目的最低浏览器版本不是任意 Wasm 工具链特性的承诺。首次方案宜使用单线程基础目标；SIMD、线程及其他提案按库和目标浏览器逐项检测。共享 Wasm Memory 涉及 SharedArrayBuffer 与跨源隔离条件，当前 manifest 没有对应隔离配置；不能把线程构建作为可直接使用的默认包。[SharedArrayBuffer 与共享 Wasm Memory](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)

Chrome 有基于 DWARF 的 C/C++ Wasm 调试方案，但需要额外编译信息与 DevTools 支持；这不是现有 TS sourcemap 调试流程的直接替换，也不意味着同一插件已保证 Rust 调试体验。性能采样还需区分带调试信息 / 调试状态与发布配置。[Chrome C/C++ WebAssembly 调试](https://developer.chrome.com/docs/devtools/wasm)

## 采用 Wasm 前的验证门槛

只有实际计算需求出现后再做小范围验证，不预建另一套 widget 框架：

1. 选一个真实且有输入上限的任务，例如本地大文本比较；先记录现有 TS 算法与 TS Worker 的表现。
2. 使用相同输入与输出语义比较 TS 主线程、TS Worker、Wasm Worker；覆盖小输入、实际常用输入和允许的最大输入，不能只测内核循环。
3. 同时记录首次加载到可用耗时、热运行耗时、主线程阻塞、编码 / 消息复制、峰值内存、产物增量。覆盖多个实例、连续任务、取消与卸载。
4. 用各目标浏览器的本地产物验证 CSP、资产读取、加载失败与恢复；检查依赖是否偷偷回源下载代码。保留 TS 回退或明确的不支持提示。
5. 只有端到端收益足以抵消体积、启动、维护与调试成本时才采用；尚无测量结果时默认继续 TS。

本调研只新增本文，未实现候选 widget、业务数据域或 Wasm，也未为这些候选新增依赖或权限。性能比较和候选组件的浏览器验收尚未进行；便笺编辑器与多时区时钟的实现、构建和重载属于本次需求的另两部分，不在本调研验证范围内。
