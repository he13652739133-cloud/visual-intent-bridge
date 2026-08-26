# 参考图与视觉适配器路线

Visual Intent Bridge 不把“看图”能力直接写死在 DeepSeek 里。

更合适的结构是：

```text
参考图 / 截图 / PDF
        ↓
Vision Adapter
  ├─ Qwen VL：UI、照片、图表、开放式视觉语义
  ├─ DeepSeek V4-Flash-Vision-Exp：快速图表/截图观察与同图型实验性一条龙
  ├─ PaddleOCR-VL：文档、表格、OCR、版面
  └─ future provider
        ↓
结构化观察
        ↓
DeepSeek / Doubao
        ↓
R / Python / MATLAB / Canvas actions
```

`duhai-vision` 的设计与这条路线接近：视觉模型负责观察，文本模型继续承担推理、代码生成和工具编排。这样做可以把“AI看见了什么”单独记录，也允许后续更换视觉提供方。

v0.1.5 已经接入的接口：

1. `附加参考图`：当前支持 PNG/JPG/JPEG/WEBP/GIF/SVG；
2. `vision.inspect(path, task)`：返回视觉观察、provider、模型和耗时；
3. AI 上下文只接收视觉观察结果，不假装文本模型已经直接看过图片；
4. 视觉 adapter 不可用时明确提示，不静默降级；
5. 对图表参考图，重点提取布局、颜色、图例、字体层级、坐标轴、标注和面板关系，而不只是 OCR 文字。

当前实现支持两类配置入口：

- 通用 OpenAI-compatible 视觉接口：通过 `VISION_API_KEY`、`VISION_BASE_URL`、`VISION_MODEL` 配置；
- Qwen-VL：通过 `DASHSCOPE_API_KEY` 配置，默认走兼容接口；
- Duhai Vision / PaddleOCR-VL：检测本机 Duhai Vision 目录与 PaddleOCR token，作为独立观察器运行。

2026-08-23 已完成 `deepseek-v4-flash-vision-exp` 的本机真实 API 对照测试，详细记录见 `docs/DEEPSEEK_VISION_BENCHMARK_V016.md`。在固定事件研究图上，DeepSeek Vision 约 1.6s 即完成结构化观察，明显快于同轮 Qwen3-VL-Plus；直接“看图→生成R代码”的一条龙路线也真实跑通，并在首轮视觉迁移上优于旧 Qwen→DeepSeek 文本转述链。但复杂六面板图中 Qwen 能保留更多细小基因文字，因此当前结论是**增加 DeepSeek Vision 路由，而不是删除 Qwen**。

v0.1.6 视觉路由已经从“规划”进入实现。默认 UI 为 **视觉自动路由**，用户不需要每次手选 provider。主流程是：

```text
输入图
  ↓
VIB 本地复杂度 + 确定性事实
  ├─ 普通图 → DeepSeek single
  ├─ 有可靠 panel/clip bbox → DeepSeek overview + crops
  └─ 无可靠分区的极小字 / raster-heavy / 高结构风险 → Qwen
```

当前自动路由原则：

- 普通单面板科研统计图：优先 DeepSeek Vision；
- 多面板且 SVG 有可靠 axes/clip bbox：DeepSeek 自动 overview + crops；
- 小字本身不是自动升级 Qwen 的充分条件；若 SVG 原生 `<text>` 可完整读取，文字 OCR 由 VIB 确定性层接管；
- 无可靠 crop 的极小字单大面板、raster-only、image-dominant final review 或结构风险高时，保留 Qwen3-VL-Plus；
- 默认“只参考风格”：无论使用哪个视觉模型，都必须先得到白名单 style capsule，再交给生成模型，保持结构硬隔离；
- 只有用户明确选择“同图型结构 + 风格”时，才允许实验性 DeepSeek Vision 一条龙直接看到原参考图。

没有视觉 key 或本地视觉环境时，用户仍可以把参考图挂到当前任务，但软件会明确说“尚未分析”，不会把文件路径当成模型已经看过图片。

v0.1.6 已把参考图观察进一步拆成两层：

1. **完整结构观察**：包含面板关系、图型和数据编码，只在用户明确选择“同图型结构 + 风格”时交给绘图 AI；
2. **风格胶囊**：只保留配色、连续色阶、字体层级、面板字母、轴线/刻度、线点、网格、背景、留白、图例/色条、强调方式和信息密度。默认“只参考风格”时，DeepSeek / Doubao 根本拿不到参考图的面板数量、具体图型和数据结构，而不是只靠 prompt 要求模型“不要照抄”。

生成后视觉质检仍采用两阶段结构，但第一阶段现在由 Router 自动决定 DS / DS crops / Qwen：

```text
当前 SVG
  ↓
VIB deterministic facts + Vision Router
  ↓
DeepSeek single / DeepSeek crops / Qwen：只观察当前图事实，不知道参考图
  ↓
当前图独立观察 + 参考图风格胶囊/结构观察 + exact SVG facts
  ↓
DeepSeek 文本模型：比较、评分、给修正建议
```

这样避免在当前图观察阶段把参考图内容“看进”目标图，同时把能由 SVG 客观读取的事实从视觉猜测中拿走。

默认只参考风格时，产品层还会过滤面板数量、网格拓扑、图型替换等结构性评价，防止文本模型偶发越界。

视觉质检结果不再只展示单一精确分数，还包含置信度与建议分数区间；一键修正先后台生成候选再复检，只有评分明显提高才替换当前 Canvas。中/低置信度默认至少提升 0.5 分，高置信度至少提升 0.35 分，避免模型评分抖动导致无意义换图。

真实压力测试已覆盖：

- 地图参考图强迁移到事件研究图：1/10，证明跨图型不能照搬结构；
- 同类事件研究图：约 9.2 → 9.5/10；
- 复杂单细胞/显微/统计多面板生物图：Python 多模态组合图生成、可编辑 SVG 文字、结构隔离均通过；
- 复杂生态/地理空间组合图：固定目标 A–F 六面板结构在生成与修正后保持不变；候选修正版没有明显提高时被非回退门槛拒绝。

### 确定性事实层

对 SVG，Vision Adapter 现在会先读程序事实：

- 文字节点及其准确字符串（非 `style-only` 时可附给视觉模型，最多200个并记录是否完整）；
- stroke/fill 颜色、stroke width、dash pattern；
- font family / font size / text color；
- 数值标签小数位；
- 圆半径与 `/1000` 归一化比例；
- 短水平/垂直线段长度与 `/1000` 归一化比例。

这些值可以纠正视觉模型，但**不自动赋予语义角色**。例如一组 `6.78px` 短横线可以是误差棒端帽，也可以是别的短线，必须结合图型/结构再解释。最终 SVG `r=3.19px` 也不能直接当成 R `size=3.19`。

`plot.margin` / 外部 whitespace 暂不做确定性反推。曾尝试用浏览器逐节点 bbox / 根 bbox 测量，但这会引入强制 layout 或生命周期不稳定，而且最终 SVG margin 与绘图后端源码参数并非一一对应，因此当前明确返回 null，不制造假精确。

### 当前校准结果

- 27 类真实/专业科研图 review 路由：21 DS single / 4 DS crops / 2 Qwen；
- 6 类、40个有 ground truth 的 provider A/B：DS 36/40，Qwen 36/40；DS 平均约1.95s，Qwen约3.42s；
- 极端 5px labeled clustermap：自动 DS crops + DOM text 达到12/12；
- event-study style parameter live：DS Vision 6/13 → Hybrid 10/13；Qwen 4/13 → Hybrid 9/13；两者最终渲染几何事实均5/5。

下一阶段视觉层重点不是继续堆 provider，而是积累真实科研图的 `complexity features → correctness` 校准数据，并把 publication-level Qwen 复核限制在确定性层和 DS 仍无法裁决的 disputed fields。
