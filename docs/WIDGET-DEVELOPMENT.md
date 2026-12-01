# 工作台组件开发标准

状态：v1 已接入源码。本轮便笺草稿首页与联动调整尚未构建、加载或浏览器验收；此前 UI 技术栈轮次的构建记录仅为历史。公共契约见 [contract.ts](../src/widget-system/contract.ts)，注册与校验见 [registry.ts](../src/widget-system/registry.ts)。按产品要求，不保留旧布局、旧搜索偏好和旧路由的数据兼容逻辑。验证范围见 [P0-ACCEPTANCE.md](P0-ACCEPTANCE.md)。

## 目录边界

```text
src/components/ui/      项目持有的 shadcn / Base UI 基础控件
src/components/dialogs/ 常规设置对话框
src/components/         其他常规 UI，例如网站图标展示
src/widgets/            独立业务组件：clock、search、notes、favorites
  <type>/index.ts       纯元数据、配置契约、懒加载入口
  <type>/…              自己的视图、设置、样式、列表投影、详情页
src/widget-system/      公共契约、注册表、发现、侧栏路由、错误边界
src/workspace/          通用工作台、网格、组件库、实例框架、详情宿主
src/host/               通用侧栏注册桥接和生命周期
```

`components` 用于 React 常规页面组件，`widgets` 用于产品定义的可插拔业务组件。工作台和侧栏不导入某个业务组件的视图。便笺详情页、收藏拖动逻辑及各自样式由对应 widget 持有。

## UI 开发边界

通用规则见 [UI 开发标准](UI-DEVELOPMENT.md)。Widget 的操作控件从 `src/components/ui/` 导入，复用本项目持有的 shadcn `base-nova` / Base UI 源码；使用已有弹窗或菜单语义时可复用 `src/ui/primitives.tsx` 的业务壳。业务不直接导入 Radix、Base UI 原语或 Phosphor；元数据和视图的操作图标统一使用 Lucide。触发器组合遵循当前组件的 `render` API，保持事件、ref、键盘和焦点行为，不生成嵌套按钮。

基础按钮使用 `variant`、`size`，主题使用 `background`、`foreground`、`card`、`primary`、`muted-foreground`、`border`、`ring` 等语义 token。组件前缀的自有 CSS 继续放在自己的目录，复杂业务排版无需强制转换为工具类。工作台列行及实例定位由通用宿主管理，通过 CSS 变量和运行时 style 表达；widget 不修改全局网格或其他实例样式。

`Settings` 使用 TanStack Form 管理字段、验证和异步提交，复用自己的纯配置 parser，失败保留输入并就地说明错误；订阅刷新不重置 dirty 草稿。当前已安装 Zod，但没有全项目统一 Schema 层，不要求重复定义与 parser 相同的约束。新便笺首页使用独立草稿，显式保存才创建；已有便笺正文的后台自动保存保持自己的业务生命周期，不纳入设置表单模型。通用提示通过 `ctx.reportError` / `notice` 交给 Sonner；字段错误仍在表单内展示。

## 模块、定义、实例与布局

一个 `ComponentModule` 注册一种业务模块，可提供工作台组件、侧栏视图、列表投影、详情页中的任意组合。收藏目前只提供侧栏，不必强制成为工作台卡片。

| 层级               | 归属   | 内容                                                                             |
| ------------------ | ------ | -------------------------------------------------------------------------------- |
| `ComponentModule`  | 开发者 | 稳定模块 ID、各宿主入口                                                          |
| `WidgetDefinition` | 开发者 | 标题、图标、规格、实例数量策略、联动、配置校验、懒加载                           |
| `WidgetInstance`   | 宿主   | `instanceId`、`componentType`、`presetId`、`configVersion`、`revision`、`config` |
| `WidgetPlacement`  | 宿主   | `instanceId`、坐标、规范宽高                                                     |
| `WorkbenchState`   | 数据层 | 全局 `revision`、实例集合、布局集合                                              |

类型只注册一次，多个实例有不同 ID 和配置。两个时钟可以使用不同时区；删除某个实例只删除配置和布局，不删除便笺、收藏等业务记录。实例配置保存过滤条件等小型 JSON，不复制业务正文。

## 开发者必须声明的属性

| 属性                          | 约定                                                  |
| ----------------------------- | ----------------------------------------------------- |
| `type` / `apiVersion`         | 稳定、全局唯一的代码标识；当前宿主契约版本为 `1`      |
| `title` / `icon` / `category` | 中英文标题、本地图标、组件库分类                      |
| `presets`                     | 非空数组，每项有唯一 ID、名称、`kind`、网格列数和行数 |
| `defaultPresetId`             | 指向本定义内的一项规格                                |
| `defaultPlacement`            | 可选首次默认位置；添加时仍要检查碰撞                  |
| `multiplicity`                | `single` 或 `multiple`；多实例可设置 `maxInstances`   |
| `sidebar`                     | 明确声明 `none` 或 `list`；列表模式指定视图与投影 ID  |
| `config`                      | 当前版本、创建默认值的工厂、严格解析器                |
| `load`                        | 懒加载 `View`，可选 `Settings` 和 `Preview`           |

这些是代码开发属性，用户只能选择已经声明的规格、修改实例配置和编辑布局。界面不展示“是否支持多个”等开发开关，也不额外展示“宽型”说明。

规格 ID 不等同于 `kind`。同一种 `wide` 可以声明多项，尺寸相同也可以使用不同呈现；宿主按 ID 选择。注册表检查重复 ID、默认项、合法整数尺寸、数量上限、默认配置、侧栏与投影归属。

## 发现、懒加载与热拔插

`builtins.ts` 自动发现 `src/widgets/*/index.ts` 的默认导出，并注册到 `ComponentRegistry`。新增符合契约的文件夹即可接入；不需要修改工作台、组件库或侧栏的业务分支。

注册入口只声明元数据、纯配置解析和动态导入。不要在入口启动定时器、订阅、读库或请求。业务代码通过 `load()` 按需加载。

```ts
export default {
  id: 'example',
  widget: definition,
} satisfies ComponentModule;
```

运行时 `register(module)` 返回注销函数，`unregister(id)` 可停用模块。注册表有订阅与模块代次：相关卡片、列表、详情随注销卸载；无关模块变化不会重挂当前视图；旧异步加载结果不能覆盖新注册。组件错误由边界隔离。

卸载不清空实例与业务数据。缺失模块、规格或不支持的配置版本显示不可用占位，并保留最后规范位置；重新注册有效定义后可恢复。用户仍可移除不可用实例。内置文件变更可由开发热更新重新发现；打包后的扩展不下载或执行远程代码，增加新的代码文件需要正常构建扩展。

## 当前内置策略

| Widget      | 规格                            | 实例策略 | 实例配置                                | 侧栏联动     |
| ----------- | ------------------------------- | -------- | --------------------------------------- | ------------ |
| `clock`     | 数字 3×1、详细 4×1，均为 `wide` | 多个     | 时区、12/24 小时制、标签                | 无           |
| `search`    | 3×1                             | 单个     | 浏览器默认 / DuckDuckGo / Google / Bing | 无           |
| `notes`     | 紧凑 1×1、列表 2×1、详细 2×2    | 单个     | 所选便笺 ID；空集合表示全部             | 实例范围列表 |
| `favorites` | 无工作台规格                    | 侧栏模块 | 收藏业务数据由数据层持有                | 默认侧栏     |

多实例策略是每个 widget 的声明，并非所有组件都必须支持多个。宿主在图库和持久化时统一执行。时钟格式按时区与夏令时计算，实例配置彼此独立；搜索引擎也保存在搜索实例中，没有全局搜索偏好副本。

## 实例生命周期

`View` 接收只读 `instance`、当前 `preset` 和 `WidgetHostContext`：

- `language`、`editing`、`visibility` 提供宿主状态；布局编辑时业务导航和配置操作应暂停。
- `signal` 在实例释放或模块替换时中止读取、订阅和定时任务；组件仍须在 effect 清理时释放资源。
- `updateConfig(next)` 严格校验并按实例版本提交；失败保留旧配置。
- `requestPreset(id)` 请求切换规格，由宿主检查网格空间并进入待保存布局。
- `openSidebar({ selectedItemId? })` 打开已声明的列表；在用户点击处理器内直接调用，保留浏览器用户手势。
- `reportError(error)` 交给宿主反馈。

`Settings` 只管理表单草稿，通过 `onSave` 提交；不能直接修改实例对象。`Preview` 是无交互预览，不能启动业务写入。组件自己的 CSS 放在自己的目录，并使用组件前缀。

## 侧栏联动与列表投影

`sidebar: { mode: 'list', viewId, projectionId }` 声明需要联动。模块同时提供对应 sidebar 和 projection 注册入口。投影接口包含：

- `createScope(instance)`：从最新实例配置派生过滤范围。
- `parseScope(value)`：验证范围数据。
- `read(scope, signal)`：读取轻量列表 DTO，返回版本和条目。
- `subscribe(scope, onChange)`：监听业务更新，返回清理函数。

宿主打开侧栏只传递 `params.widget = { version: 1, sourceInstanceId, selectedItemId? }`。它是路由引用，不是正文或当时的列表快照。

侧栏根据来源 ID 查最新持久实例，再验证模块、配置、投影并读取实时列表。它分别监听实例配置与业务数据变化：变更过滤条件后列表立即收窄，条目删除后从列表消失。来源实例被移除、停用或失效时明确显示不可用，不回退到全部记录。未绑定来源的便笺列表只在路由明确不传来源参数时展示全局列表。

列表视图可使用通用 `useSidebarProjection` 消费注册投影；它负责加载、订阅、读取顺序、来源与模块代次隔离、重试和中止清理。便笺侧栏已使用该接口，只消费投影 DTO。

便笺卡片标题、空白和条目点击统一进入组件的空白草稿首页，并自动联动实例范围侧栏；已有便笺通过侧栏列表切换。侧栏提供便笺工作台入口。工作台返回网格时恢复收藏侧栏，侧栏自己的返回不反向导航工作台。新草稿只有显式保存才创建数据。

便笺卡片和侧栏使用同一 `selectNotes` 过滤规则。配置指定的便笺全部被删除时返回空列表，不自动扩大范围。列表 DTO 只含 ID、标题与更新时间，正文只在工作台详情页展示。

现有侧栏 `ViewContext` 保持 `currentSpaceId / openView / goBack` 三个成员；实例能力放在独立的 `WidgetHostContext` 中。

## 保存与并发

`settings.workbench` 保存 `{ revision, instances, layout }`，属于加密全局本机设置，不随 Space 改变。缺省时首次持久化注册表生成的默认布局；显式空集合代表用户清空，不回填。存储层不引用 widget 的 UI，实现通过注入默认值和业务校验连接。

规范网格为 7×5。实例与布局必须一一对应，ID 唯一、坐标合法、无重叠，已注册规格尺寸匹配。未知模块保留记录，不能利用缺失模块绕过通用结构约束。窄屏投影仅用于显示，必要时增加显示行数，不把投影宽高写回规范布局。

长窄屏的显式拖动按视觉顺序插入，再映射回规范排布；优先保留原坐标，必要时以原尺寸重新打包，确实无法容纳则拒绝。额外显示行不会进入持久数据。

添加、移除、移动和切换规格先修改本地布局草稿，“完成”调用 `saveWorkbench(state, expectedRevision)` 原子提交；取消不写入。其他页面改动工作台后，旧草稿提交明确失败，保留草稿供用户处理。

数据层还提供 `createWidget`、`removeWidget`、`updateWidgetConfig`、`changeWidgetPreset` 和 `saveWorkbenchLayout`。配置写入校验实例版本；纯布局写入保留最新配置；整份工作台保存校验全局版本；所有更新通过加密存储原子 CAS，成功后递增版本。修改同一实例的旧设置弹窗不能覆盖新配置。

本轮不执行历史数据迁移。配置版本不匹配时显示不可用，不猜测转换。

## 新增 Widget 检查

1. 新建 `src/widgets/<type>/`，提供纯 `index.ts`、严格配置解析器和懒加载视图。
2. 声明规格、实例数量、侧栏能力；需要正文页时通过模块入口提供。
3. 需要侧栏列表时实现投影和来源验证，保证配置过滤、业务更新与移除语义一致。
4. 清理 timer、订阅和异步读取；处理隐藏状态与布局编辑状态。
5. 使用统一 UI 控件、Lucide、主题 token 和 Form 字段验证，保留业务样式边界与失败草稿。
6. 验证注册、配置边界、多实例隔离、资源释放、未知模块保留与并发写入。原生拖动、侧栏打开等交互需在获准构建后测试。

日常检查使用 `npm run typecheck` 和 `npm test`。构建、加载或重载浏览器按用户明确指令执行，不随源码修改自动运行。
