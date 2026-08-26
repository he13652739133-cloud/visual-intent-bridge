# DeepSeek V4-Flash-Vision-Exp 对照测试（v0.1.6）

测试日期：2026-08-23。

## 背景

用户提供 `V4-Flash-Vision-Exp 上线，开启多模态 API 服务.pdf`。该本地 PDF 为图片化 PDF，`pdftotext` 无正文文本，因此版本规格以同标题的 DeepSeek 官方 API 文档再次核验。

DeepSeek 于 2026-08-21 上线实验模型 `deepseek-v4-flash-vision-exp`。它直接接受文本 + 图片输入，支持 JSON Output / Tool Calls / Responses API，使用与 V4-Flash 相同的 API base URL。官方当前标注 1M context、384K max output；图片会在服务端转换为输入 token，价格表与 V4-Flash 同档。

当前 VIB 的正式视觉链是：

```text
参考图 / 当前 SVG 截图
        ↓
Qwen3-VL-Plus 视觉观察
        ↓
结构观察 / 风格胶囊
        ↓
DeepSeek V4-Flash 编排与 R/Python 生成
        ↓
Qwen3-VL-Plus 当前图复评
        ↓
DeepSeek 根据质检意见修正
```

因此新模型需要回答两个不同问题：

1. 能否替代 Qwen 作为 Vision Adapter；
2. 能否直接“看参考图 → 规划 → 生成代码”，把双模型链压成 DeepSeek 一条龙。

## 测试 1：事件研究图视觉事实识别

固定参考：`outcome/2026-08-22_07-09-46-814_event_study_coef_v2/event_study_coef_v2.svg`。

R 源码可提供客观答案：无整图标题；x=-5..5；x=-1 灰色虚线；y=0 灰色虚线；点/线 `#8B0000`；黑灰 95% CI；蓝色刻度；浅灰 major grid；深灰 panel border。

同一结构化 prompt 下，连续测试得到：

| 模型 | 视觉耗时 | Prompt tokens | 结构事实 |
| --- | ---: | ---: | --- |
| Qwen3-VL-Plus | 约 3.6–4.5s | 1590（其中 image 1442） | 9–10 / 10；一次把蓝色刻度误读为灰色 |
| DeepSeek V4-Flash-Vision-Exp | 约 1.64–1.68s | 511 | 10 / 10 |

在这张低复杂度科研统计图上，DeepSeek Vision 不只是可用，而且明显更快、更省输入 token。

## 测试 2：三条生成路线

共同任务：参考图是事件研究图；生成另一张同类型图；时期改为 -6..7、参考期 -1、数据走势必须不同；不能因为数据值/走势/x范围不同而扣视觉迁移分。

测试路线：

1. **Qwen → DeepSeek**：Qwen 先输出视觉观察，DeepSeek 文本模型据观察生成 R；
2. **DeepSeek Vision → 风格/结构观察 → DeepSeek**：同一 DeepSeek API 家族，但生成器不再看到原图；
3. **DeepSeek Vision 一条龙**：原图直接交给 `deepseek-v4-flash-vision-exp`，同一次调用完成视觉理解与 R 代码规划。

公平 prompt 的交叉复评结果有模型评分抖动，但总体区间稳定：

| 路线 | Qwen 复评 | DS Vision 复评 | 双评审均值 |
| --- | ---: | ---: | ---: |
| Qwen → DS | 7 | 7 | 7.0 |
| DS Vision → 胶囊 → DS | 7 | 9 | 8.0 |
| DS Vision 一条龙 | 7–8 | 9 | 8.0–8.5 |

所有候选均能本机 R 真正运行并输出保留 `<text>` 的可编辑 SVG。

### 不能只信视觉评分：源码裁决

视觉模型互评会偶发看错，因此同时直接检查生成的 R 源码：

- Qwen → DS 候选真实出现了 `y=0` 黑色实线、CI 误染 darkred、主线 linewidth 0.8 等风格丢失；
- DS Vision 一条龙更稳定抓住 `x=-1 / y=0` 灰虚线、黑色 CI、深红主线 linewidth 1.2、两位小数刻度等核心规则；
- 但一条龙仍可能漏掉蓝色刻度、panel border、精确 margin；某次还把 x 写成 factor 后用 `ref_idx` 放垂线，视觉可能看似正确但坐标语义不够稳；
- DS Vision → 胶囊 → DS 路线保住了蓝色刻度和 border，但粗粒度观察会压掉 dashed/solid、精确线宽、CI 颜色等参数，说明**胶囊 schema 必须比目前更参数化**。

因此，本产品后续视觉质检不能把“模型给 9 分”当最终真值；可由代码/Visual Intent/lineage 客观验证的项目，应优先使用客观检查。

## 测试 3：复杂六面板科研图识别粒度

使用此前复杂生物图 live test 的真实 A–F 多面板参考图。该图包含 UMAP、比例图、dot plot、violin、荧光显微图和大量小基因/marker 文字。

本轮不做外部 ground-truth 评分，只比较两模型对同一图的结构共识与小字粒度：

- Qwen：约 13.4s；1048 prompt tokens（image 860）；
- DeepSeek Vision：约 4.14s；555 prompt tokens；
- 两者都识别出 A–F 六面板、A/B 为 UMAP，并能识别图中比例/dot/violin/荧光等主要结构；
- Qwen 输出的细小文字明显更多，例如 OPCML、DSCAM、PLEKHB2、EPB41L3、XIST、APOE 等；
- DeepSeek Vision 更偏“快速抓大结构 + 少量关键 label”。

这与 DeepSeek 官方的低视觉 token 设计方向一致：它特别适合 Agent 高频截图/图表循环，但不应因为速度和价格优势就假设其对超密集小字也一定优于高视觉 token 模型。

## 测试 4：VIB Vision Router 实装后的 27 类科研图校准

路由已不再是“用户手选 Qwen / DeepSeek”，而是先做本地确定性复杂度分析，再决定：

```text
SVG / raster
  ↓
VIB complexity + deterministic facts
  ├─ ordinary → DeepSeek single
  ├─ separable multi-panel / reliable regions → DeepSeek overview + crops
  └─ tiny-text / raster / structure-risk without reliable crops → Qwen
```

对已有 17 个真实 Matplotlib/R backend fixture + 10 个专业复杂结构 fixture，共 27 类，分别计算 `style / same-type / review` 三种任务风险，review 路由分布为：

- DeepSeek single：21 / 27；
- DeepSeek overview+crops：4 / 27；
- Qwen：2 / 27（当前主要是无可靠分区的极小字 phylogeny，以及保守的 image-dominant microscopy review）。

这不是简单的“panelCount >= N 就用 Qwen”。路由同时看 panel/region、最小归一字号、小字比例、文本密度、raster/vector 混合、任务类型和 region confidence。

边界 live 进一步验证：

- Plotly Sankey：DS / Qwen 都 6/6，DS 约 1.94s、Qwen约 5.17s；
- Plotly Sunburst：两者都 7/7，DS约 3.40s、Qwen约 9.08s；
- 简单 microscopy：两者都 7/7，DS约 2.20s、Qwen约 4.90s；
- clustered heatmap（无密集行列标签）：DS single / Qwen / DS crops 都 8/8，说明**不是所有多区图都值得额外裁切**。

## 测试 5：把 SVG 原生文字从 OCR 问题中拿走

对 SVG，VIB 本来就能直接读取 `<text>`。因此非 `style-only` 视觉任务现在会把 DOM 中的准确文字列表作为**确定性文字事实**附给视觉模型：

- 模型 OCR 与 DOM 冲突时，DOM 优先；
- `style-only` 不附具体文字，继续保持参考结构/标签硬隔离；
- 最多捕获前 200 个文字节点，是否完整捕获显式记录。

在 6 类、40 个有源码/fixture ground truth 的真实科研图上，加入确定性文字事实后：

| Provider | 客观项 | 平均视觉耗时 |
| --- | ---: | ---: |
| DeepSeek Vision | 36 / 40 | 约 1.95s |
| Qwen3-VL-Plus | 36 / 40 | 约 3.42s |

DeepSeek 在 64 叶 phylogeny 上原先的小字 OCR 短板被显著削弱：叶子数与 S1–S64 可由 DOM 事实准确提供；剩余差异主要变成“树结构视觉语义”而非文字识别，所以无可靠 panel crop 的 phylogeny 仍保留 Qwen 精细路由。

## 测试 6：384-token 风险、自动裁切和极端 5px clustermap

专门生成 32 个 `Gene_*` 行标签 + 18 个 `Sample_*` 列标签、字号约 5px 的真实 Seaborn clustermap。该图用于制造“整图缩小后小字很容易丢”的情况。

阶段性结果说明了为什么 router 不能只看 provider：

- 只有整图视觉时，DeepSeek 曾出现漏标签/错误标签，说明单图低视觉 token 对极小字确有风险；
- DeepSeek `overview + 3 个 SVG bbox crops` 后，标签与 row/column 语义显著恢复；
- 再加入 DOM 原生文字事实后，自动路由的 DS crops 达到 12/12，约 2.7–3.2s；
- 同轮 Qwen 约 8–11s，曾把 `Genes/Samples` 轴标题或 colorbar 数字混入标签计数，得到 11/12。

因此当前高风险规则已调整为：**高风险小字 + SVG 原生文字完整 + 有可靠分区 → 优先 DeepSeek crops；无可靠分区、raster-only 或仍存在结构视觉风险 → Qwen。**

## 测试 7：Style Capsule 的“视觉参数”与“最终渲染事实”分口径

事件研究参考图继续用 R 源码提供源参数真值。最新 live：

| Provider | Vision-only 参数 | VIB Hybrid 参数 | Deterministic rendered geometry |
| --- | ---: | ---: | ---: |
| DeepSeek Vision | 6 / 13 | 10 / 13 | 5 / 5 |
| Qwen3-VL-Plus | 4 / 13 | 9 / 13 | 5 / 5 |

Hybrid 会用 SVG DOM/CSS 纠正颜色、dash、字号、字体、文字颜色、数值格式等视觉误判。新增的几何事实包括：

- 11 个圆点：`r=3.19px`，归一化 `8.86/1000`；
- 21 条短水平线段：约 `6.78–6.79px`，归一化约 `18.83–18.86/1000`。

但 VIB **不会**把 `r=3.19px` 冒充成 R 源码 `geom_point(size=2.6)`，也不会把 `6.78px` 冒充成 `geom_errorbar(width=0.15)`；最终 SVG 几何和 R/Python 源参数是不同单位。`plot.margin` 目前也不从最终 SVG 强行反推，`contentBounds/outerWhitespace` 明确保留为 null，避免“假精确”。

这意味着确定性层的职责是提供“最终渲染事实”，生成器可以用 `/1000` 归一比例复现视觉尺度，但仍需结合图型/坐标系统翻译成后端参数。

## 当前结论

**DeepSeek Vision 已从“候选实验模型”升级为 VIB 的主视觉路线之一，但最终产品不是 DS/Qwen 二选一，而是确定性层控制下的自动路由。**

当前实际结构：

1. **VIB 确定性层优先**
   - SVG DOM/CSS：文字、颜色、字号、线宽、dash、数值格式；
   - SVG geometry：圆半径、短线段长度及归一化比例；
   - data lineage / source contract：能客观知道的绝不让视觉模型猜。
2. **DeepSeek Vision 作为默认快速/主要视觉**
   - 普通单面板直接看；
   - 多面板/可靠 bbox 自动 overview+crops；
   - 与 DeepSeek 文本/代码生成链耦合好、延迟低。
3. **Qwen 作为高分辨率结构/细节专家**
   - 无可靠 crop 的极小字单大面板；
   - raster-heavy / publication-level 细节；
   - DS 仍不确定或结构语义高风险时升级。
4. **默认 `style-only` 继续硬隔离**
   - 原图只给 Vision Adapter；
   - 生成器只得到白名单 style capsule + 非语义 exactSvgFacts；
   - 原生具体标签与面板结构不进入生成上下文。
5. **同图型 DS 一条龙继续保留为实验方向**
   - 已证明可行；
   - 但 reference period、连续轴、CI、数据语义和 lineage 仍由 VIB contract 守门。

## 后续建议

- 继续积累真实科研图的 `complexity features → DS/Qwen correctness` 数据，而不是手工无限增加规则；
- 对 raster 图继续提高 region proposal 可靠性，但 region confidence 低时宁可升级 Qwen；
- Style Capsule 后续若要进一步精确 margins，应从源码/绘图 backend adapter 获取，而不是靠最终 SVG 猜 `plot.margin`；
- 未来 publication-level review 可只对“确定性层无法裁决的 disputed fields”做 Qwen 精细复核，避免完整双模型重复调用。

测试脚本：

- `scripts/v016-deepseek-vision-onechain-live-smoke.cjs`
- `scripts/v016-deepseek-qwen-complex-vision-live-smoke.cjs`
- `scripts/v016-vision-provider-groundtruth-live-smoke.cjs`
- `scripts/v016-vision-router-27case-calibration.cjs`
- `scripts/v016-vision-router-boundary-live-smoke.cjs`
- `scripts/v016-vision-crop-value-live-smoke.cjs`
- `scripts/v016-style-capsule-parameter-live-smoke.cjs`
- `scripts/v016-deterministic-geometry-style-smoke.cjs`
