# UI 开发标准

核对日期：2026-12-01。本文规定当前 Tabvo 的 UI 依赖、组件归属和开发边界。本轮源码已接入这些基础设施；构建、产物校验与浏览器验收结果另见 [P0 验收记录](P0-ACCEPTANCE.md)，不能从依赖安装或类型通过推断交互已经验收。

项目源码别名使用 `@app` 指向 `src`，由 WXT 顶层 `alias` 配置；TypeScript、Vitest 与 `components.json` 同步此约定，避免覆盖 WXT 自带的 `@`。Tailwind 使用 16px 的根字号维持间距尺度，正文及各字号 token 单独匹配产品设计。

## 当前基线

| 层级     | 当前选择                                            | 用途                                 |
| -------- | --------------------------------------------------- | ------------------------------------ |
| 应用     | React 19、TypeScript、WXT                           | 扩展页面与多浏览器入口               |
| 基础 UI  | shadcn CLI 4.23.1 生成的 `base-nova`，Base UI 1.9.0 | 本地持有的基础组件及交互行为         |
| 样式     | Tailwind CSS 4.3.5、`@tailwindcss/vite`             | 工具类、颜色 token、状态与响应式样式 |
| 操作图标 | `lucide-react`                                      | 界面操作和模块元数据图标             |
| 表单     | TanStack Form 1.33.6                                | 字段值、验证、交互状态与异步提交     |
| 提示     | Sonner 2.0.8                                        | 统一成功与失败提示                   |

版本以 [package-lock.json](../package-lock.json) 的实际安装记录为准。项目已移除直接 Radix 和 Phosphor 依赖；本轮没有新增 TanStack Query、Store、DB 或 Router。Zod 已安装，可按实际需要使用，但当前没有建立全项目统一的 Zod Schema 层。

## 目录与源码归属

```text
components.json          shadcn 风格、图标库、别名与 CSS 入口配置
src/components/ui/       shadcn 生成并由项目维护的基础组件源码
src/components/dialogs/  设置等普通业务对话框
src/components/          其他通用 UI，例如网站图标展示
src/styles/globals.css   Tailwind 入口、主题 token 与扫描范围
src/lib/utils.ts         cn：clsx 与 tailwind-merge
src/ui/                  数据订阅、通用业务壳与既有页面样式
src/widgets/<type>/      独立业务组件的视图、表单及自有样式
src/workspace/           通用网格、组件框架、组件库与正文宿主
```

`src/components/ui/` 是项目源码，不是运行时从远程加载的组件库。业务从这里导入 `Button`、`Input`、`Textarea`、`Label`、`NativeSelect`、`Checkbox`、`RadioGroup`、`Dialog`、菜单等基础组件；不要在业务中直接拼装 Base UI 或重新引入 Radix。新增基础控件可通过当前 shadcn 配置生成，再检查与本项目交互及样式的兼容性。重新生成已有文件前先审阅差异，保留已维护的 API、定位与可访问性调整。

`src/ui/primitives.tsx` 的 `Modal`、`Menu`、`Field`、`Empty` 和提示桥接是通用业务封装。需要已有壳语义时复用它们；基础控件本身继续来自 `components/ui`。独立业务模块的注册和宿主规则见 [Widget 开发标准](WIDGET-DEVELOPMENT.md)。

## 组件、variants 与 slot

按钮用途用显式 variant 表达：主要提交用 `default`，次要操作用 `outline` 或 `secondary`，纯图标和轻操作用 `ghost`，破坏性确认用 `destructive`。尺寸通过 `size` 选择；图标按钮需要可读的 `aria-label`。业务类名可补充几何和页面布局，不再只靠旧 `.primary`、`.secondary` 类名表达按钮用途。

组合触发器遵循 Base UI 的 `render` API，例如：

```tsx
<DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" />} aria-label="更多操作">
  <Ellipsis />
</DropdownMenuTrigger>
```

不要生成嵌套按钮。自定义承载组件必须把收到的 props 和 ref 交给对应 DOM 元素，保持键盘、焦点、事件与可访问性属性。组件暴露的 `data-slot` 可用于明确的样式挂点；状态选择器依据当前生成组件和 Base UI 的属性，例如 `data-open`、`data-closed`、`data-checked`，不要沿用已经失效的底层库属性假设。[Base UI composition](https://base-ui.com/react/handbook/composition)

`NativeSelect` 的 `className` 作用于外层 wrapper，`value`、`onChange`、`id` 等传入内部 select；表单中需要整行宽度时给 wrapper 设置 `w-full`。`Checkbox` 的 `onCheckedChange` 接收 boolean，`RadioGroup` 的 `onValueChange` 接收值；由调用处接入 Form 字段，不按原生 `event.target` 处理这些回调。

## 主题、Tailwind 与业务 CSS

主题在 [globals.css](../src/styles/globals.css) 定义，通过 `@theme inline` 映射成 Tailwind 语义色。新增通用 UI 使用语义 token：

| 语义               | token / 工具类示例                                           |
| ------------------ | ------------------------------------------------------------ |
| 页面与正文         | `background` / `foreground`，`bg-background text-foreground` |
| 卡片与浮层         | `card` / `card-foreground`，`popover` / `popover-foreground` |
| 主要操作           | `primary` / `primary-foreground`                             |
| 次要表面与文字     | `secondary`、`muted` / `muted-foreground`                    |
| 菜单悬停与选中表面 | `accent` / `accent-foreground`                               |
| 边框、输入与焦点   | `border`、`input`、`ring`                                    |
| 破坏性动作与错误   | `destructive`                                                |

次要文字使用 `muted-foreground`；品牌及主要操作使用 `primary`。`muted` 与 `accent` 表示表面色。既有产品几何仍可使用 `--paper`、`--ink` 别名和动态 `--space-color`；focus ring 跟随 Space 色。通用主题改动集中在 token 层，避免每个按钮重复写颜色值。[shadcn theming](https://ui.shadcn.com/docs/theming)

Tailwind 通过 WXT 的 Vite 插件编译；入口扫描 `src` 和 `entrypoints`。使用完整、可静态识别的类名，通过 `cn()` 合并条件类与调用方覆盖。运行时 Space 颜色使用 CSS 变量或 style 值，避免拼接无法扫描的 `bg-${color}` 类名。[Tailwind Vite 安装](https://tailwindcss.com/docs/installation/using-vite)

Widget 自有 CSS 保留在对应目录，使用组件前缀；共享壳的既有页面样式仍由 `src/ui/styles.css` 管理。Tailwind 负责基础控件与常规布局，不要求把设计稿特有的网格、拖拽命中区和排版全部改写成工具类。工作台的列、行使用 `--grid-columns`、`--grid-rows`，实例坐标、跨格与拖拽位移由宿主计算并传入 style；规范 7×5 数据模型及碰撞判断仍由布局模型处理。

## 表单与反馈

组件设置、收藏和 Space 等编辑表单使用 TanStack Form 管理字段与提交。字段连接 `value`、`handleChange` 和 `handleBlur`，显示相关字段错误，并设置 Label、`aria-invalid` 与错误说明关联。跨字段规则通过 linked validators 处理，例如指定便笺至少选择一篇、移动 Space 收藏必须有有效目标。[TanStack Form validation](https://tanstack.com/form/latest/docs/framework/react/guides/validation)

现有纯配置 parser、URL 规范化和业务约束可以直接复用。字段验证提供及时反馈，提交前仍解析规范值；最终数据约束由 Repository 执行。可以新增真正需要的 Zod Schema，但不要把“安装了 Zod”描述成已经统一 Schema，也不要为了表单迁移复制一套与业务 parser 漂移的规则。

异步提交防止重复提交；失败留在表单中、保留 dirty 输入供修正或重试。订阅更新不能覆盖正在编辑的草稿。Space 名称失焦、颜色点击的即时保存语义保留，并按顺序提交；“完成”等待已有写入并提交最终值。便笺组件首页是未持久化的新草稿，首次显式保存才创建记录；输入与失焦不写库。已有便笺的正文编辑继续使用后台自动保存与失败草稿机制。不要混淆首次创建和已有记录的保存生命周期。

通用操作反馈经 `notice` / `ctx.reportError` 进入现有提示桥，由 Sonner 展示；每个页面壳挂载统一 Toaster。字段和提交错误仍在表单内呈现，不只发一条短暂 toast。使用 `notice(..., 'success')` 表示已确认成功，保存请求发出不能等同于已保存。

界面操作图标统一由 `lucide-react` 提供。品牌、搜索引擎矢量和网站 favicon 属于内容资源，继续遵循本地资源与浏览器图标读取机制，不用另一套操作图标库替代。

## 验证边界

日常执行类型检查、必要的行为测试和限定文件格式检查。基础控件迁移重点检查键盘、焦点归还、Esc/外部关闭、菜单定位、长标题、窄屏、表单错误和拖动命中；已有数据层原子写入与版本冲突语义继续保留。只针对可观测行为写测试，不镜像实现。

构建、加载或重载测试浏览器按用户明确指令执行。类型检查、单元测试与构建通过分别记录；这些结果不替代真实浏览器交互验收。
