# Visual Intent Bridge：竞品与研究位置（V1）

## 这轮调研先得到的结论

“AI 生成以后，用户再直接拖动对象进行微调”已经不是空白方向。近两年的 HCI、可视化和前端工具里，已经出现几条很接近的路线。继续把项目写成“AI + SVG 编辑器”会很弱，也很容易和已有工作撞在一起。

现在更值得保留的部分有五个：

1. 用户的直接操作被记录成结构化 Edit Diff，而不是只停在屏幕上的结果；
2. 修改可以回到原始绘图工具重新生成，尤其是 R / Python / MATLAB 这类科研工具；
3. 一张图的 layout 可以复制给另一张图，同时保留后者的数据和内容；
4. 同一用户反复出现的修改可以继续向模板、约束和偏好积累；
5. 桌面端知道本机有哪些可用工具，并把这些工具作为后端，而不是自己重新发明一套绘图系统。

这五点里，前两点已经有人分别做到一部分；后三点的组合目前仍然有空间。项目第一版应围绕这个组合来做，不要继续扩成“大而全的设计器”。

---

## 一、最接近的研究工作

### 1. TailVis（IEEE VIS 2026）

TailVis 研究的就是科研图在生成以后仍需大量细粒度调整的问题。作者特别指出，很多用户会把数据图导到图形软件里继续修，但这样会切断图与数据之间的绑定。系统因此支持元素级选择、直接操作、自然语言修改、动态控件和修改历史，同时尽量保持 data-binding integrity。

它和我们最接近的地方：

- 科研/出版图是主要场景；
- 后期 refinement 是核心痛点；
- 允许直接点击和修改图中元素；
- 允许自然语言和 GUI 混合；
- 很强调修改过程不能破坏数据关系。

它目前对我们的提醒：

- “科研图后期微调很痛苦”不能再当成我们独有的发现；
- “保持数据绑定”也已经有人明确提出；
- 我们要把重点放到多后端回源、跨图 layout 复用和长期个人偏好上。

来源：

- https://arxiv.org/abs/2607.25386

### 2. DirectVis（PacificVis 2026）

DirectVis 把代码式可视化、直接操作和 LLM 修改放在一起。用户可以直接选中 SVG 元素，拖动、缩放，并把这些操作和图表状态、源代码保持对应。它要解决的问题也很直接：自然语言对精确视觉修改常常不够好，反复“说—改—再说”效率很低。

它和我们最接近的地方：

- 直接操作用来表达 edit intent；
- SVG 元素和代码之间建立对应；
- 直接操作和 LLM 并存；
- 重点不是初次生成，而是 refinement。

它目前和我们的差别主要在：

- DirectVis 面向 code-based interactive visualization；
- 我们希望把 R / Python / MATLAB 等不同后端统一放在桌面工作台之后；
- 我们还希望保存跨图 layout template 和用户长期修改偏好。

来源：

- https://hcil.snu.ac.kr/publications

### 3. DataWink（IEEE TVCG 2026）

DataWink 从一个高质量 SVG 例图出发，把它拆成可复用模板，并允许替换数据、调整视觉映射、直接移动部分元素。系统内部也使用一层 intermediate representation，把原始 SVG 和后续程序化可视化连接起来。

它对我们最重要的启发不是“也能拖”，而是它已经把下面这件事讲得很清楚：

> 原始 SVG 本身太低级，需要一层比 SVG primitive 更有语义、又能继续生成图的中间表示。

这和 Visual Intent IR 的方向一致。不过 DataWink 的重点是“从例图抽模板并换数据”，我们第一版更偏“已有代码图的后期修改、回源和复用”。

来源：

- https://arxiv.org/abs/2507.17734

### 4. DirectGPT（2023）

DirectGPT 是更早的一条基础路线。它证明直接操作可以成为与 LLM 交互的另一种方式，并在实验里显著减少 prompt 数量和长度。它的价值主要在理论起点：用户不一定非要把意图写成一句完整自然语言，操作本身可以进入模型。

来源：

- https://arxiv.org/abs/2310.03691

### 5. Brickify（CHI 2025）

Brickify 直接把一个关键问题写在了题目里：design intent specification。它的判断和我们实战感受一致，很多视觉细节很难被用户准确说出来，因此设计 token 本身应该可以被拖动、组合和连接，让模型读取这种操作结果。

它提醒我们，README 里可以继续保留“做比说更适合某些视觉任务”，但不要把这个判断包装成没人讲过的新理论。

来源：

- https://arxiv.org/abs/2502.21219

### 6. Lyra 2（IEEE TVCG 2021）

Lyra 2 更早地证明了 demonstration 这条路线：用户直接在图上做操作，系统从这些动作中推断可能的交互设计，再给用户选择。它和现在的 LLM 工具不同，但“示范一次，让系统从动作中理解意图”的逻辑很值得借。

来源：

- https://vis.mit.edu/pubs/lyra2/

---

## 二、产品侧最值得盯的几个方向

### 1. Surface

Surface 的产品表达非常接近我们的起点：有些视觉判断用 slider、drag、color picker 比写一句话快得多。它直接在运行中的前端上做精确修改，并把修改写回真实源码。

它目前主要面向 Web/CSS，不做科研图，也不强调 AI 自己理解用户长期偏好。它值得我们持续盯，因为“视觉修改 → 源码”这条线它做得很明确。

来源：

- https://designsurface.dev/

### 2. Visual Wizard

Visual Wizard 已经允许 Codex、Claude Code、Cursor 等 agent 通过 MCP 读取项目、画布、selection 和设计系统，同时用户在画布上继续调整 React / Tailwind 项目。

这意味着以后如果我们扩 Web/UI，不能只说“AI + MCP + 可视化编辑”，这一层已有成熟产品在做。

来源：

- https://visualwizard.app/

### 3. SciPlot

SciPlot 直接解决 Matplotlib 图的可视化后期调整。axes、labels、legend 等都可以拖动，并带期刊格式预设。它说明“科研用户愿意用 GUI 微调图”本身已经有市场。

我们不应该和它比谁有更多字体、期刊模板。更合理的关系是：SciPlot 把一个后端做深；Visual Intent Bridge 尝试做一个能跨后端工作的上层交互层。

来源：

- https://www.sciplot.org/

### 4. figrecipe

figrecipe 用 YAML recipe 保存 Matplotlib 图的结构，现在又加了 MCP 和 GUI editor。它说明“可编辑 + 可重现 + agent 接入”这条组合已经开始出现。

这里要重点观察它如何定义 recipe，以及 GUI 调整怎样写回 recipe。以后我们的 Python adapter 可以借鉴这种思路，但不应直接绑定 Matplotlib。

来源：

- https://github.com/ywatanabe1989/figrecipe

### 5. AutoFigure-Edit

AutoFigure-Edit 面向科研示意图，把论文方法文本生成成可编辑 SVG，并内置 SVG editor。它的主要对象是 scientific illustration，而不是统计图的 code/data round-trip。

它会和我们争“科研 + AI + SVG可编辑”这一层表述，所以我们的公开介绍必须更具体，避免落到这一句就停。

来源：

- https://github.com/ResearAI/AutoFigure-Edit

### 6. Cowart / tldraw 式空间批注画布（用户提供的 2026-06 案例）

用户提供的案例把 tldraw 无限画布接到 Codex：用户不再写很长的“左上角、人物头部、桌面旁边”位置描述，而是在图上直接画箭头、圈选和文字批注，再把带位置关系的标注交给 Agent。案例强调的是“指哪打哪”的空间 prompt；文章也明确提到当前响应较慢、额度消耗高，画布与 Codex MCP 偶尔不同步。

它和 VIB 的目标层有交集，但实现层不同：

- Cowart 更像“**批注层 → Agent 理解空间意图 → 重新生成/修改结果**”；
- VIB 当前主线是“**真实 SVG/数据对象 → 直接选择与修改 → 结构化 Intent → 源码/数据 round-trip**”；
- Cowart 的最大启发不是替代对象编辑，而是给 VIB 增加一个未来的 **spatial annotation layer**：用户可在画布上圈一片、画箭头、写“这里太挤/这两块对齐/这组弱一点”，系统再把批注映射到真实对象、panel、series、lineage 和可执行 delta，而不是把整张截图当成黑箱 prompt。

因此这条能力先记为未来交互补充，不进入 v0.1.6 当前收版范围；它应建立在现有 selection / semantic role / lineage / Vision Router 之上，而不是绕过这些结构。

来源：用户提供《再也不用折腾了！Codex新插件一键改图，指哪打哪》（2026-06-28）。

---

## 三、目前最值得占的位置

第一版不要再把项目描述成“AI 科研绘图工具”。这个范围太大，也太容易和现有项目重叠。

更准确的范围是：

> 一个位于用户和本地绘图工具之间的视觉修改层。R、Python、MATLAB 等工具继续负责数据和绘图，用户在统一画布上直接调整，修改被保存成结构化意图，再回到原工具重放。

这里有三个部分需要在产品里真正做出来。

### 1. Cross-backend round-trip

同一个桌面交互层可以连接不同后端。第一版先把 R 做透，Python、MATLAB 留出 adapter 接口。以后换后端时，Canvas 和 Intent IR 不重写。

### 2. Layout transfer

“把B的版式给A，但A自己的数据和颜色不变”是很具体的工作流。它比一般的 SVG 拖动更接近真实科研生产，也能直接成为首发 demo。

### 3. Preference accumulation

一次修改只记录事实，多次相似修改才形成候选偏好。用户确认以后，偏好才成为模板或规则。这里不需要第一版自动学习，但 IR 必须把以后需要的信息留下来。

---

## 四、第一版暂时不要争的东西

- 不和 Figma / Canva 比通用设计能力；
- 不和 SciPlot 比单一科研绘图后端的功能深度；
- 不和 TailVis 争“第一个发现科研图后期 refinement 痛点”；
- 不把“直接操作比语言更精确”当成原创理论；
- 不在第一版承诺自动学会审美；
- 不把 AI 聊天框当主角。

首发只要把一个真实闭环做得顺，就已经足够说明问题。

