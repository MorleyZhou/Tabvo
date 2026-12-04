# Tabvo 项目开发约定

用户已授权本项目默认自动构建并重载测试扩展，无需每次再次确认：

- 代码修改完成，所需类型检查、行为测试和格式检查通过后，执行 `npm run build`，再执行 `node scripts/verify-builds.mjs chrome` 校验 Chrome 产物。
- 固定覆盖 `.output/chrome-mv3`，只保留最新构建，不复制或保留历史构建目录。构建或产物校验失败时不加载坏包，报告失败原因。
- 校验通过后重载本项目现有的独立 Chrome for Testing，沿用 `.output/chrome-cft-profile` 保留扩展数据；不清空测试配置，不操作其他 Chrome 实例或用户配置。
- 如需重启，先正常关闭目标 CFT 窗口；无法正常关闭时停止重载并报告，不强制终止窗口或进程。
- 浏览器交互由用户自行测试，不主动使用 computer-use、Playwright 或其他 UI 自动化。
- 不使用右上角斜向箭头作为组件的打开入口，包括 `ArrowUpRight`、`ExternalLink` 等同类图标；使用图标、标题或整体内容区域直接打开。
- 所有工作台组件必须提供 1×1 基础尺寸，其他尺寸由组件自行声明并决定内容；不另设 App 类型、分类或渲染契约。

以上约定仅适用于 Tabvo 项目。后续用户明确指定的限制优先。
