# Visual Intent Bridge v0.1.6 产品功能地图

这份文档不是功能清单，而是用来约束产品边界：新想法先归层，再决定什么时候做，避免把所有能力都塞进同一版界面。

## 一句话定位

**Visual Intent Bridge 是以科研图为中心的 AI 可编辑工作空间：科研图可以直接改，AI 能理解并执行这些修改，需要时还能回到数据与代码重算。**

它不是 PowerPoint 的完整替代，也不是 Stata/RStudio 的完整替代；但它允许这些工作流在“科研图”这个核心对象周围连接起来。

---

## Layer 1：直接编辑器（当前主链，必须稳定）

目标：不问 AI 也能把科研图当成真正可编辑对象操作。

当前能力：

- 打开科研 SVG；
- 背景不抢点击；
- 点/线/柱/路径/文字直接选择；
- 密集点最近命中；
- 双击文字直接编辑；
- fill / stroke / line width / font / size；
- resize / move / hide / lock / z-order；
- multi-select / align / distribute / group；
- 自动线+点系列可 `split-series` 真拆开；
- 插入文字；
- 插入基础形状：矩形、圆角矩形、椭圆、三角形、菱形；
- 插入线条：直线、箭头；
- Undo / Redo；
- 导出 SVG；
- R replay 保留 Visual Intent 与用户新增对象。

当前原则：

> 界面上出现的动作必须是真动作。AI 声称执行的动作也必须存在真实 action。

---

## Layer 2：AI 协作（当前主链，继续收紧）

目标：让“当前选择 + 当前画布 + 用户直接修改”成为 AI 的工作上下文。

当前能力：

- 选择对象后直接问 AI；
- move / resize / style / hide / lock / align / distribute / z-order；
- split-series；
- add-text / add-shape；
- 明确要求新图时生成 R/Python；
- “优化当前图”默认只做增量，不覆盖人工修改；
- 保存项目 / 保存模板可由 AI action 触发；
- 空 action 假执行拦截：不能只说“我现在做”而不执行。

当前禁止：

- 没有 visual-review action 时声称“我先质检”；
- 没有 data-clean action 时声称“我现在清洗”；
- 没有 regression action 时声称“我现在跑回归”；
- 没有 generate action 时声称“正在生成”；
- 用整图重画替代用户明确的局部优化。

---

## Layer 3：项目 / 对话 / 工作空间（当前主链）

### 对话

对话由用户主动管理，不由图片切换决定。

- 用户主动“新建对话”；
- 对话可切换；
- 对话可重命名；
- 对话可放入分组/文件夹；
- 对话可删除；
- 打开 A/B/C 图不会自动创建新对话；
- 切换对话不会自动切换画布；
- `filePath` 只作为最近工作元信息，不是会话边界。

一个典型场景：

> “论文A”一条对话里连续处理 Figure 1–8；另一篇论文再由用户自己新建对话。

### 项目

项目保存完整画布工作状态：

- Visual Intent；
- 用户新增对象；
- 聊天快照；
- 参考图观察/风格胶囊；
- visual review；
- 可追溯生成代码快照。

项目与聊天相关，但不是同一个概念。

### 文件体验

- 文件对话框记住最近使用目录；
- 打开 SVG / 项目 / 数据 / 参考图 / 导出优先回到最近目录。

---

## Layer 4：科研可复现链（当前已做，继续稳定）

目标：图不是“修好的截图”，而是还能回到数据和代码。

当前能力：

- R / Python 真实执行；
- editable SVG text；
- CSV / XLSX 导入；
- 多 sheet；
- outcome working copy；
- 原始数据只读保护；
- `VIB_DATA_PATH` 数据回源；
- data lineage；
- 编辑工作副本后按原代码重算；
- 人工 Visual Intent 后阻止破坏性整图重生成；
- source code / SVG / data / meta outcome bundle。

---

## Layer 5：Large Figure（当前已做，用户体验验证中）

目标：数万/十万 primitive 仍然能编辑，而不是简单栅格化。

当前能力：

- aggregate data layer；
- 原始 SVG primitive 保留；
- 单点 drilldown；
- 展开附近20 / 100；
- 稀疏局部 override；
- 收回数据层并保留局部修改；
- locked/z-order detached guard；
- 项目恢复；
- 模板不携带具体数据点 override。

---

## Layer 6：Vision / Reference（当前已做，继续校准）

当前架构：

1. VIB deterministic SVG facts；
2. DeepSeek Vision single / overview+crops；
3. Qwen precision fallback；
4. style-only hard isolation；
5. visual non-regression gate。

核心原则：

> SVG 能直接知道的事实不再让视觉模型猜。

---

# 下一阶段候选，不直接塞进当前主链

## A. 科研标注层（高优先级候选）

它不应该只是“画一个箭头”。

理想对象：

- 箭头 + 注释文字；
- 圈选/矩形框选区域；
- 高亮带；
- bracket / significance annotation；
- panel note；
- scale / callout；
- annotation 可绑定到真实 VIB object / region / lineage。

AI 交互：

> 用户圈住一块写“这里太挤” → AI 读到空间标注 → 映射到真实对象 → 产生 delta action。

因此科研标注同时属于“编辑层”和“AI prompt layer”。

## B. 科研数据分析工作流（后续单独设计）

用户提出的自然链条：

> 一串数据 → AI 清洗 → 描述/回归/统计分析 → 出图 → 改图 → 导出表 + 图。

这条链合理，但不能直接等同于“把 Stata 塞进 VIB”。

后续更适合做成 **AI Analysis Workspace**：

- 数据读取；
- 数据清洗计划；
- 可追溯 transformation steps；
- 描述统计；
- 回归/模型调用 R/Python；
- 表格结果 artifact；
- 图形 artifact；
- 图与表共享 analysis run / provenance。

边界：

- 不自己重造完整统计引擎；
- AI 负责规划与写代码；
- R/Python/Stata（若未来接入）负责真实计算；
- 所有结果必须可追溯到代码、数据版本和运行结果。

## C. 更完整的形状库

当前只做科研绘图常用第一层，不追求 PPT 全量形状库。

如果真实使用需要，再增：

- bracket；
- brace；
- star；
- hexagon；
- connector；
- callout；
- equation / symbol。

---

# GitHub Demo 路线

演示必须来自真实软件操作，不生成假 UI。

建议只做 5 条，每条 8–20 秒，并显示简短操作轨迹。

## Demo 1：科研 SVG 直接编辑

`打开事件研究图 → 选中线+点 → 拆系列 → 单独改一个点 → 双击文字 → 插入箭头/注释文字`

要表达：科研图不是静态图片。

## Demo 2：Editing = Prompting

`用户先手动改颜色/位置 → 选中局部 → “根据我的修改继续优化” → AI执行增量动作`

要表达：人直接操作是 AI 的高质量反馈。

## Demo 3：数据 → 图 → 数据回源

`挂 XLSX → AI生成图 → outcome 数据工作副本 → 改一个值 → 用原代码重新生成`

要表达：不是截图编辑器，有数据/代码 provenance。

## Demo 4：十万点大图

`100k scatter → 数据层 → 展开附近100 → 改一个点 → 收回数据层`

要表达：复杂科研图也能编辑。

## Demo 5：参考图自动视觉路由

`挂参考图 → style-only → 自动 Vision Router → 生成同风格不同结构图 → visual review`

要表达：不是单纯 prompt 复刻。

---

# 当前收版顺序

1. 继续真实用户手测并修直接编辑主链；
2. 多对话/项目/文件路径体验稳定；
3. 插入对象与 AI actions 稳定；
4. Large Figure 用户手感；
5. 数据 round-trip 用户手感；
6. Vision Router 用户手感；
7. 做真实 GitHub GIF；
8. 再决定标注层；
9. 最后才设计 AI Analysis Workspace（清洗/回归/表格）。

不要因为想到 Layer 8/9，就打断 Layer 1–4 的稳定性工作。
