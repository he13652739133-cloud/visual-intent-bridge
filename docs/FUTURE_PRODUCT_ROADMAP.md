# Visual Intent Bridge — 长期产品规划 / Future Roadmap

> 这份文件专门收未来功能与方向，不等于当前 v0.1.6 必做清单。新想法先归类到这里，再决定是否进入某个版本，避免产品不断“想到一个加一个”。

## 0. 长期产品定义

Visual Intent Bridge 不应变成“另一个 Stata / Illustrator / PowerPoint”，也不应只是“AI 重新生成图片”。

长期主线：

**研究材料 / 数据 → 外部分析工具（R / Python / 其他工具）→ 表与科研图 → 直接编辑 → AI 理解人工修改 → 必要时回到代码 / 数据重算 → 项目化保存与导出。**

VIB 的核心价值是把“人的直觉操作”“AI 推理”“成熟科研工具”“可追溯的图与数据”接起来。

原则：
- AI 可以做很多事，但计算能力优先通过外部工具 adapter 获得，而不是在 VIB 内重写统计引擎。
- 用户看见一个功能，就必须真的能执行；禁止“我现在清洗 / 我来质检 / 已经拆开”但没有真实 action。
- 直接编辑结果是事实；AI 默认基于当前画布做增量，不覆盖人工修改。
- 项目、对话、图、模板、偏好是不同概念，不互相绑死。

---

## 1. 当前优先：图编辑主链稳定

这是朋友 beta 前必须先稳定的部分。

### 1.1 基础编辑器
- 选择 / 多选 / 移动 / resize / 对齐 / 分布 / 层级。
- 双击或明确入口编辑文字。
- 数据系列拆分（例如折线 + 点真正拆成独立对象）。
- 插入菜单：文本框、基础形状、线条 / 箭头。
- 基础形状内部文字：矩形、圆角矩形、椭圆、三角形、菱形。
- 连续插入对象不要全部重叠在同一中心：未来可采用轻微 offset，或“选择形状后在画布拖拽落点”。
- 删除 / 隐藏 / 锁定 / Undo / Redo。
- 项目保存 / 重开 / SVG 导出 / R replay 保持一致。

### 1.2 Large Figure
- 大规模 primitive 不丢数据。
- 数据层 → 局部展开 → 单点编辑 → sparse override → 收回数据层。
- 继续以 20k / 50k / 100k 压力回归保证性能。

### 1.3 AI 画布动作
- AI action 与真实能力一一对应。
- AI 不允许空口执行。
- 选中对象即上下文，用户不需要描述“左上角第三个点”。
- 增量优化优先于重画。

---

## 2. Workspace：对话 / 项目 / 图的正确关系

### 2.1 对话
- 对话边界由用户决定，**不是由打开哪张图决定**。
- 一篇论文可以在同一条对话中连续处理 8 张图。
- 打开新 SVG 不自动新建对话。
- 切换对话不自动切换画布。
- 新建对话 = 新 AI 上下文：聊天、参考图、数据附件、视觉质检等 AI 素材清空；当前画布保留。
- 对话可重命名、分组、删除。
- 以后可以考虑“复制对话 / 从这里分叉”。

### 2.2 项目
- 项目是完整工作状态：图、Visual Intent、AI聊天快照、参考规则、生成代码、必要的 provenance。
- 一个研究项目未来可包含多张图 / 多个结果，而不只是一张 `.vib-project.json`。
- 需要进一步设计“论文项目 / 研究项目”的多 artifact 工作区，但不在 v0.1.6 强塞。

### 2.3 文件选择体验
- 所有打开 / 保存窗口记忆上一次目录。
- 后续可增加“最近使用”“同目录其他文件”“项目文件夹”快速入口。

---

## 3. Annotation Layer / Spatial Prompt Layer

这是普通“形状”之外的一层，不应混成装饰对象。

目标：**圈、箭头、批注本身就是 prompt，而且能绑定真实对象 / 数据 / 区域。**

候选能力：
- 箭头 + 说明文字。
- 圈选区域 / 高亮框。
- callout。
- bracket。
- significance `* / ** / ***` / p-value 标记。
- panel note。
- scale bar。
- 数据点 / 系列注释。
- 区域评论。

关键语义：
- annotation.targetObjectIds
- annotation.region
- annotation.lineageBinding
- annotation.promptText

例子：用户圈住 panel B 的图例写“这里太挤”，AI 应映射到真实 legend / label 对象后做 delta，而不是把整个截图交给模型重画。

同行参考：Figma Make annotations、tldraw / Cowart 式空间批注。

---

## 4. AI Analysis Workspace（长期科研一条龙）

### 4.1 产品定位

不自己重新造 Stata / R / Python。

AI 负责：
1. 理解研究问题。
2. 规划数据处理。
3. 写代码。
4. 调外部工具。
5. 读取真实 stdout / stderr / 文件结果。
6. 修代码。
7. 产出结果表 / 图。
8. 把产物交给 VIB 继续编辑。

外部工具负责计算。

### 4.2 Adapter 方向
- R（已接）。
- Python（已接生成；继续补完整回源）。
- Stata：未来可以作为外部进程 adapter，而不是把 Stata UI 搬进 VIB。
- MATLAB / Julia / 其他工具按需求接。

### 4.3 未来任务类型
- 数据清洗。
- 缺失 / 异常检查。
- 描述统计。
- 回归 / 模型。
- 稳健性 / 分组 / 事件研究等科研流程。
- 结果表。
- 图。
- 表 + 图联合导出。

### 4.4 Provenance
每个结果应该知道：
- 输入数据版本。
- 运行代码。
- 外部工具 / 包版本。
- 输出表。
- 输出图。
- 图与数据 lineage。

---

## 5. Scientific Chart Recommender / 图型推荐系统

这是现有大量科研图测试素材未来最值得复用的一层。

### 5.1 已有资产
- 78 deterministic SVG 图型。
- 17 real R / Python backend 图型。
- 10 specialty complex 图型。
- 现有真实 outcome / stress corpus。

### 5.2 未来形态
建立一个本地 **Scientific Figure Atlas**，不是让大模型凭记忆随便说“建议画柱状图”。

每个图型保存：
- chart family。
- 适用研究问题。
- 数据字段要求。
- x/y/color/facet 等编码。
- 数据规模适应性。
- 典型论文用途。
- 是否支持 CI / errorbar / 多面板。
- R / Python 推荐实现。
- 示例缩略图 / contact sheet。
- VIB 可编辑性等级。

### 5.3 推荐流程
用户挂数据 / 描述研究问题 → AI 解析字段和任务 → 从本地图型 atlas 检索 3–5 个候选 → 给出理由与预览 → 用户选一个 → 调 R/Python 真正生成。

可进一步利用当前 Vision / style system 给候选套用户偏好。

### 5.4 注意
这会是一个独立工程。先做 metadata / retrieval，不急着训练新模型。

---

## 6. UI / Visual Direction

GIF 之前先稳定整体视觉系统，否则功能每改一次演示素材就废一次。

### 候选参考方向

#### A. Linear：安静、专业、信息密度高
关键词：calm / consistent / dim sidebar / content first。
适合：科研工具长期工作。
风险：容易太“标准 SaaS”。

#### B. Raycast：桌面原生感 + 克制毛玻璃
关键词：fast / simple / delightful / tasteful glass / action-first。
适合：VIB Electron 桌面工具、AI命令、快捷操作。
风险：玻璃做多会显得花。

#### C. Vercel / Geist：建筑感 / 网格 / 黑白高对比
关键词：grid / monochrome / precise / developer tool。
适合：科研、工程、代码与图并存。
风险：可能太冷、太网站化。

#### D. Figma：Canvas-first、工具退后、属性精确
关键词：canvas first / contextual controls / precise editing / annotations。
适合：VIB 当前交互结构。
风险：直接学 Figma 容易显得“又一个设计工具”。

#### E. tldraw：轻松、手绘、聪明但不严肃
关键词：playful / spatial / approachable / annotation。
适合：未来批注层、AI空间交互。
风险：科研主界面如果太手绘会削弱正式感。

### 推荐混合路线
优先考虑：
**Figma 的 Canvas-first + Linear 的安静信息层级 + Raycast 少量玻璃 / 动效 + tldraw 的批注趣味。**

“建筑风 / 怪兽风 / 更实验的品牌感”可以放在品牌细节、空状态、启动页、彩蛋、插图，而不是让科研图编辑区本身变成主题乐园。

### UI 风格确定流程
1. 先选 2–3 个参考产品。
2. 只做 CSS / layout prototype，不动主功能。
3. 对同一页做 2–3 个主题版本。
4. 用户选方向。
5. 统一 tokens：radius / spacing / shadow / blur / border / type scale / icon weight。
6. 最终再录 GIF。

### v0.1.6 正式视觉基线：Lab Glass（2026-08-24）
前期曾在同一真实 DOM / Canvas 上对比 Quiet Glass、Grid Lab、Soft Canvas 三稿；用户确认 Grid Lab 的整体气质更合适，并接受混合方案。当前已停止主题选稿，正式基线为 **Lab Glass**：
- **骨架约 65% Grid Lab**：黑白灰、轻网格、建筑/实验室感、偏硬边与精确结构。
- **交互浮层约 25% Quiet Glass**：历史对话、插入菜单、右键菜单、选中工具条等临时浮层使用克制 blur / 半透明 / 柔和阴影。
- **外围约 10% Soft Canvas / tldraw 趣味**：只在 AI 状态、少量暖色强调、未来批注层与空状态中使用，不污染科研 Canvas。
- **Canvas 本体保持中性**：主题色不得改变用户对科研图实际颜色、对比度和留白的判断。

已完成：
- 删除临时“风格稿”切换器与旧三稿 CSS；产品不再暴露主题系统。
- Lab Glass 固定为 App 基线；统一首批 design tokens：surface / border / radius / shadow / accent / success / canvas。
- 顶栏从“一排同权白色按钮”改成动作组：打开/插入、项目、输出、缩放、视图分别成组；“打开图”为明显主动作，组内按钮弱化边框。
- AI 左栏明确分成“当前素材”和“工具与设置”：参考图 / 数据 / 视觉质检属于当前会话素材工作流；测试连接 / 模型配置 / 视觉配置 / 偏好属于低频设置。
- 新建对话现在是**纯空白聊天区**：聊天/参考图/数据清空但 Canvas 保留，不再显示说明卡；能力入口收进底部 composer 左侧 `＋` 菜单（生成科研图 / 修改当前图 / 挂数据 / 挂参考图 / 导入或分析数据）。启动 Canvas 明确标注“内置示例 · 直接试用”，不再把 demo 假装成用户文件。
- 属性右栏按主编辑 / 次级操作 / 图层工作区 / 辅助信息做视觉层级，并继续参考 Figma UI3：header 直接显示当前选择对象/类型，X/Y/W/H、字体字号等控件改为低噪音 field shelf，对齐/层级按钮收成组；不改变成熟编辑路径和肌肉记忆。
- 聊天区已做一轮排版精修：助手正文去卡片化、用户消息使用轻气泡；AI 左栏加宽，字号/行高/留白整体放松；底部输入区改为单一圆角 composer，而不是 textarea + 全宽发送按钮。普通 AI 回复增加安全的轻量富文本渲染（加粗、行内代码、编号/项目列表、常见 Markdown 转义），避免 `**`、`1\.` 等原始标记直接暴露。
- 对话 `•••` 设置改为临时浮层，不再把表单硬插进聊天顶部；整体遵循 Linear“侧栏退后、主内容突出”和 Raycast“附件/上下文进 composer、设置为低频辅助”的原则。
- AI proposal 生命周期改为“一轮一张卡”：发新请求立即清旧 proposal，`actions=[]` 的普通回答/追问不显示方案卡；结构化 JSON 若仅被 Markdown `\_ / \* / \.` 破坏，会做受限修复再 parse，仍失败则只恢复自然 reply 或提示重试，绝不把整段代码 JSON 原样吐进聊天。
- 出图意图识别不再枚举少数图型：`生成/绘制/画 + 任意合理图名` 均进入 generation token 预算；上一轮明确要图后，下一轮“你自己预设/示例/默认”等继续沿用出图意图。用户授权预设数据时优先使用代码内自包含/固定随机种子的合成数据，避免无必要依赖在线下载或 sklearn/seaborn 示例集。

下一步先让用户真实看这一版；只根据实际手测继续修品牌细节与少量菜单密度，不再自行无限叠加视觉改动。UI 大致稳定后再开始正式 GitHub GIF。

---

## 7. Demo / GitHub 发布素材

UI 大致定稿后再做。

建议 5 条真实操作 GIF：
1. 打开科研图 → 拆线 / 点 → 改一个点 → 改文字。
2. 插入形状 / 内部文字 / 箭头 → AI继续编辑。
3. 人工修改 → “根据我的修改优化” → AI增量动作。
4. 数据 → R/Python 出图 → 修改数据副本 → 重算。
5. Large Figure → 展开100 →改单点→收回。

要求：
- 真实软件操作录制，不生成假界面。
- 鼠标动作适当放慢。
- 每个 GIF 只讲一个能力。
- 可以叠极少量步骤字幕，如 `1 选择系列 → 2 拆开 → 3 单点修改`。

---

## 8. Friends Beta / 分发与更新

长期验证流程：

**内部穷举测试 → 用户本人真实手测 → 修到双方满意 → 小范围朋友 beta → 收集 bug / 新需求 → 修复 → 再发 beta。**

### 第一阶段最简单分发
优先做 Windows 桌面包：
- Installer（安装版）。
- Portable `.exe`（免安装版，可选）。
- 放到 GitHub Releases 或简单下载页。

这样朋友不需要每次下载源码 zip、解压、npm install。

### 后续
- 版本号与 changelog。
- 应用内“检查更新”。
- 自动更新（稳定后再做）。
- 代码签名 / SmartScreen 体验后续处理。

网页可以先做：介绍、下载、文档、release notes；核心计算仍运行本机桌面应用，不急着把编辑器整体 Web 化。

---

## 9. Ideas Parking Lot

以后想到但暂时不做的东西先扔这里：
- 对话分叉。
- 最近项目页。
- 多图论文项目。
- 图表推荐 Atlas。
- annotation / comment thread。
- Stata adapter。
- 回归表导出。
- 自动图注 / caption 草稿。
- 批量统一 8 张论文图风格。
- 多图 panel composer。
- 期刊版式 preset。
- Illustrator / PPTX round-trip 可行性。
- 团队协作 / 评论。
- 插件系统。
- UI 主题与品牌彩蛋。

---

## 10. 版本推进原则

每个大功能进入当前版本前回答三个问题：
1. 它是否强化“科研图 + AI + 外部工具 + 可编辑/可追溯”主线？
2. 如果不做，当前主链是否仍然成立？
3. 是否已经有足够用户反馈证明它值得现在做？

如果第2题答案是“是”，第3题答案是“还没有”，先留在本文件，不立即开发。
