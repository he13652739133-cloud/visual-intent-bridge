# Visual Intent Bridge v0.1.6：科研图穷尽压力矩阵

## 目的

当前阶段从“用户撞到一个 bug 再修一个”切换为“主动穷尽常见科研图的底层 SVG 风险”。

测试不只按学科名分类，而是同时记录：

- 科研语义类型；
- 常见学科；
- 典型 SVG primitive / DOM 结构；
- 对 Visual Intent Bridge 的交互风险；
- 自动压力 fixture 覆盖情况；
- 是否需要真实 R / Python / Qwen / DeepSeek live 抽测。

## A. 通用统计与计量图

1. 单线折线图
2. 多系列折线图
3. step / staircase plot
4. area plot
5. stacked area
6. bar / horizontal bar
7. grouped bar
8. stacked bar / 100% stacked bar
9. lollipop / Cleveland dot plot
10. pie
11. donut
12. sparse scatter
13. dense scatter
14. bubble plot
15. scatter + regression / confidence band
16. histogram
17. KDE / density plot
18. ECDF
19. box plot
20. violin plot
21. strip / swarm / beeswarm
22. raincloud
23. ridgeline / joyplot
24. heatmap
25. correlation matrix
26. pair plot / scatter-matrix
27. faceted small multiples
28. error-bar / point-range

## B. 推断、医学与社会科学高频图

29. forest plot
30. coefficient plot
31. event-study / dynamic DID plot
32. marginal-effects / predicted-probability plot
33. Bland–Altman plot
34. ROC / PR curve
35. calibration curve
36. Kaplan–Meier survival curve
37. cumulative-incidence curve
38. funnel plot
39. caterpillar / random-effects plot

## C. 生物、医学、组学

40. volcano plot
41. MA plot
42. Manhattan plot
43. PCA scores plot
44. UMAP
45. t-SNE
46. marker-gene dot plot
47. clustered heatmap
48. heatmap + dendrogram
49. phylogenetic tree
50. dendrogram / hierarchical clustering tree
51. Sankey / alluvial cell-flow plot
52. biological network / PPI graph
53. microscopy image + vector annotation
54. western blot / gel panel + labels
55. multi-panel biology composite
56. Circos / circular genome track
57. chromosome ideogram / genome track

## D. 地理、生态与环境科学

58. choropleth map
59. proportional-symbol / point map
60. dense observation point map
61. contour / isoline map
62. raster / gridded field map
63. vector field / quiver
64. streamline / streamplot
65. faceted maps
66. inset map
67. transect / elevation profile
68. map + statistical side panels

## E. 物理、化学、工程

69. spectrum / chromatogram
70. spectrogram / time-frequency heatmap
71. phase diagram / contour field
72. polar / rose diagram
73. ternary plot
74. projected 3D surface / wireframe SVG
75. vector field
76. response-surface contour

## F. 关系、流与复杂结构

77. network graph
78. dendrogram
79. Sankey / alluvial
80. chord-like circular flow
81. DAG / causal diagram
82. flowchart / CONSORT-like diagram
83. multi-panel mixed figure

## 底层风险族

上述语义类型会合并为以下交互压力族：

| 风险族 | 代表图 | 主要 primitive / 结构 | 重点验收 |
| --- | --- | --- | --- |
| 小型线点系列 | line / event-study / ROC | path/polyline + circle | 小系列仍按语义组选中 |
| 密集 marker | scatter / UMAP / volcano / Manhattan | 300–3000 circle/ellipse | 最近点单选、无海量透明 proxy |
| 大量 rect | heatmap / corr / spectrogram | 400–2500 rect | 图层聚合、单格可选、不卡顿 |
| 复杂闭合 path | violin / density / map | cubic path / polygon | 填充对象可选、层级正确 |
| 大量 path/polygon | choropleth | 数百至数千 path | 图层聚合、单区可选 |
| 高文本密度 | forest / gene dot / phylogeny | text + line/path | 文字优先命中、双击编辑 |
| 网络/树 | network / dendrogram | line/path + circle + text | 节点/边不互相吞点击 |
| raster + vector | microscopy / blot / raster map | image + text/path | raster 可选、标注仍可编辑 |
| clip/mask/facet | facet / inset map | nested g + clipPath | 面板边界、背景不抢点击 |
| 特殊坐标 | polar / ternary / projected 3D | path/line/text | 旋转/斜轴对象可选择 |

## 通用性能规则

1. `>= 320` 个 marker 数据点（circle/ellipse/Matplotlib marker `<use>`）：进入密集点模式。
2. 密集点模式：marker 不创建扩大透明 hit proxy，使用最近点命中；Matplotlib `#C0_*`/普通 `<use>` 与 base-R `#glyph-*` 字形已分流。
3. 密集点模式：marker 不按颜色自动整组选中；小型 line/point series 仍允许语义组选中。base R 的“多段连线 path + filled marker path”使用链式结构识别，不靠宽松颜色阈值。
4. `>= 300` 个总对象：右侧进入高密度图层模式，不逐条渲染 primitive。
5. 图层搜索仍允许按 label / tag / obj-ID 精确定位，最多展示 300 个搜索结果。
6. 大规模选择在属性面板只展示前 20 个对象。
7. 大规模 AI 上下文只发送统计摘要、角色/tag 计数与少量样本，不发送全量对象 JSON。
8. 大规模 edit log 在项目长期保存时压缩 before/after/bounds；最终 object state 仍完整保存。
9. 普通聊天与完整绘图代码使用不同 completion budget，复杂 `generate-figure` 不再使用短回复预算。
10. 高密度 filled path/polygon/rect（heatmap、pcolormesh、地图区域）直接使用真实填充区域命中，不再为每个 cell 复制透明 proxy；真实 Matplotlib `pcolormesh` 的 hit target 已从约 1751 个降到 23 个。
11. Canvas 连续方向键微调采用短事务：中间只更新 Canvas DOM/ref，停手后一次同步 App/Visual Intent；undo history 使用不可变对象的结构共享快照，避免每次改单点深拷贝整张大图。
12. `>= 4000` 个原始 editable primitives：进入 Large Figure Mode。大量连续数据 primitive 不再逐个建立完整 IntentObject，而按同一父组/primitive family 分成约 800 个成员一块的数据层；文字、标题、图例、图片等关键对象仍独立编辑。
13. Large Figure Mode 不删除、栅格化或合并原始 SVG primitive；原节点保留在原 DOM 位置，仅追加 `data-vib-owner/source-index` lineage。整层移动/样式/隐藏直接回写成员，导出仍是原始矢量对象。
14. Large Figure Mode 支持右键真实 primitive → `单独编辑这个点`：该 source primitive 从数据层摘出为 `detached-member`，可独立移动/改色/隐藏；Ctrl+Z/Ctrl+Y 可重新归层/再摘出，项目重启后按 sourceIndex 恢复。
15. 所有需要一致快照的出口（保存项目、做成模板、导出、发 AI、R replay、套模板前 before snapshot）在执行前强制 flush Canvas pending keyboard nudge，避免画布已经移动但下游仍读取 260ms 前旧状态。
16. Large Figure Mode 支持局部展开：右键真实成员后可按当前屏幕空间距离展开附近 20 / 100 个 primitive。最近邻会跨越同一原始父组内多个内部性能分块，不把 800-member chunk 当成真实数据簇；展开作为一次 drilldown 事务，只默认选中锚点，其余附近对象变为独立可编辑对象；规则网格等距离边界允许等价邻居交换，不按 sourceIndex 连续区间猜“附近”。
17. 超大图初始化采用 dirty data layer：新打开的数据层若仍是 identity / visible / 无样式覆盖，不再无意义地逐成员重写 transform/display/fill/stroke；只有真实移动、改色、隐藏后才批量写成员，Undo 回默认后再恢复一次。
18. 极端缩放下 marker 可能小于 1 个屏幕像素；Large Figure Mode 不复制数万/十万透明 hit proxy，而在普通 DOM 命中失败时使用最近 primitive fallback。局部精修使用懒加载空间缓存；数据层整体变换、钻取、Undo/Redo 会使缓存失效并按需重建。
19. AI 复合动作使用显式事务 barrier：Canvas command 必须等 `onCommandComplete(command.id)`，新 SVG 必须等对应 `loadToken` 的 `onCanvasReady` 后，才能继续保存项目、保存模板或 R replay。禁止依赖固定 sleep 猜 React/Canvas 是否已经提交。
20. 项目/模板/R replay 的一致性出口读取最新 refs，而不是 async closure 中的旧 React state。已验证 `移动+保存项目`、`移动+R replay`、`生成+保存项目`、`带慢数据预览的生成+保存项目`、`生成+做成模板` 均保存动作后的最终状态。
21. 同一 AI 事务中的关键结果消息先同步写入 `messagesRef` 再更新 React state，保证紧跟其后的项目保存包含“已应用”或“图已经生成并加载”等最后结果，不再出现画布已更新但项目聊天快照落后一拍。
19. Large Figure Mode 不把内部“800-member chunk”当语义边界：若 50k primitive 被拆成 1000 个小 `<g>`，同父组/同 family 只要至少 2 个成员就形成数据层，避免每组 20–50 个元素时重新爆成数万个 IntentObject。fragmented 50k 从 60s 内无法打开恢复到约 4–5s。
20. aggregate proxy 必须留在原 SVG parent 内，继承原 parent 的 transform/clip；不能统一挂到 root。带 translate/scale 的 fragmented fixture 中 selection box 偏差已从约 292px 降到约 0.012px。
21. 用户/AI 命令统一在根 SVG 坐标表达，写入对象前通过 parent↔root 矩阵转换回父组局部坐标。不同 scale parent 下 resize 左漂移 60.6px→约0、align 87.2px→约0、distribute 53px→约0；鼠标拖动和 resize handle 也保持屏幕像素语义。
22. Large Figure command semantics 已验证 lock/unlock、hide/show、resize、align、distribute、group/ungroup、置顶/置底/上一层/下一层；z-order 重排真实 SVG member block，不只移动 proxy。最终层级作为 `stackOrder` 保存，Ctrl+Z/Ctrl+Y、项目恢复、模板套用均真实恢复 DOM stacking。
23. 项目 workspace 可持久化已提取的 reference observation/style capsule/reference mode 与最近 visual review；不保存原参考图片二进制或绝对路径。若当前图由 R/Python 生成，还可保存无路径的 `backend + code + filename/title` 生成源快照，使项目重开后继续“一键按质检修正”。
24. 含 `VIB_DATA_PATH` 的生成源项目重开后，在重新关联数据前必须禁用一键源代码修正；重新挂数据后才恢复，并把新关联的数据交给本地绘图流程。项目 JSON 不保存 dataPath/outputPath/scriptPath/metaPath 等本机绝对路径。
25. 跨图强行打开项目时只允许复用参考风格等可迁移上下文；旧图 visual review 与 generation source 必须清空，避免把 A 图评分/源码错误挂到 B 图。
26. AI 复合动作采用显式 Canvas completion barrier 与新 SVG ready barrier：`移动+保存项目`、`移动+R replay`、`生成+保存项目`、`带慢数据预览的生成+保存`、`生成+做成模板` 均等待真实最终状态后再执行后续动作，不使用固定 sleep 猜提交时机。
27. Large Figure 的 detached member 现在可以“收回数据层（保留修改）”。收回后不再保留完整独立 IntentObject，而把局部差异压缩进所属 data-layer 的稀疏 `memberOverrides[sourceIndex]`；支持局部 matrix、fill/stroke/strokeWidth、hidden、显式“恢复原图样式”以及当前 circle geometry。未修改的展开对象收回后不产生 override。
28. `memberOverrides` 属于项目级具体数据点状态：项目保存/重开必须恢复，导出 SVG 必须应用；模板保存时必须剥离 sparse overrides 与尚未收回的 detached members，恢复完整 owner 成员集合，禁止把 sourceIndex 特异修改迁移到下一张图。
29. 锁定 detached member 或已做独立 z-order 的对象不能被批量收回静默吞掉；“收回全部已展开对象”只压回可安全表达为 sparse override 的对象，其余保持独立并明确提示原因。
30. 超小 data selection 不显示会覆盖邻点的大号 resize handle；detached data 的左键、右键和 selection overlay 命中统一优先使用 screen-space 最近对象。2.76px 间距的跨-owner相邻点已验证可分别选中、移动并写回各自 owner。

## 自动压力 suite

`scripts/v016-scientific-figure-stress-matrix.cjs`

第一层是 deterministic SVG interaction suite，不调用外部 API。它用于快速覆盖大量图型和 primitive 组合，检查：

- SVG 能加载；
- object wrapping 不丢；
- 背景不抢交互；
- 代表对象可选择；
- dense marker 默认单点；
- 高密度图层面板不爆量渲染；
- 标题 `<text>` 可双击原地编辑；
- 没有异常海量 hit proxy；
- 每张 fixture 的打开时间可记录比较。

### 第一层结果：deterministic SVG 风险矩阵

`scripts/v016-scientific-figure-stress-matrix.cjs`

- 78 / 78 通过；
- 最大 fixture：Manhattan 1804 objects；
- 覆盖 pie/donut、dense scatter、volcano、Manhattan、PCA/UMAP/t-SNE、heatmap、forest、Kaplan–Meier、network、choropleth、raster、quiver、polar、ternary、投影 3D、多面板等；
- 真实抓获并修复：filled pie/donut path 内部不能点击、同色 forest/network 被误组、选择浮动工具条遮挡标题等问题。

### 第二层结果：真实绘图库 SVG

`scripts/v016-real-backend-stress.cjs`

- 17 / 17 通过；
- Python：Matplotlib dense scatter、pcolormesh、raster heatmap、violin/box、pie/donut、contour/quiver、NetworkX、microscopy、multi-panel；
- R：dense scatter、geom_tile heatmap、violin/box、forest、facet、survival、sf grid map、polar；
- 最大真实 backend fixture：Matplotlib pcolormesh 1784 objects；
- Matplotlib dense scatter 1639 objects 中 1615 个 marker 正确识别为 data，而非 glyph text；
- R dense scatter `data=1604`、R facet `data=1008`、R heatmap `data=1260`、NetworkX `data=120`，不只验证“能打开”，还验证语义角色。

### 第三层结果：专业复杂结构

`scripts/v016-specialty-figure-stress.cjs`

- 10 / 10 通过；
- Circos-like / chord、genome tracks、phylogeny、Seaborn clustered heatmap、UpSet-like、真实 Plotly Sankey、真实 Plotly Sunburst、R igraph、R ggraph、patchwork mixed panels；
- 最大 fixture：Seaborn clustered heatmap 2078 objects；
- 当前开发机未安装 circlize / ComplexHeatmap / ggtree / Gviz / scanpy / pycirclize，因此 Circos/genome/phylogeny 中一部分使用底层矢量结构模拟关键 SVG 风险；真实 Plotly、igraph/ggraph 则直接由专业库生成。后续若安装对应专业库，再补 library-specific 回归。

### 第四层补充：自动 Vision Router / Hybrid facts

视觉层不再单独按“哪个模型更强”测试，而是把已有 17 个真实 backend + 10 个 specialty fixture 继续作为 Router 校准集：

- review 路由分布：21 / 27 DeepSeek single，4 / 27 DeepSeek overview+crops，2 / 27 Qwen；
- Plotly Sankey、Sunburst、简单 microscopy、clustered heatmap 边界 live 中，DeepSeek 与 Qwen 在客观结构项上均能达到同分，DS 延迟通常更低；
- 64 叶 phylogeny 仍保留 Qwen：虽然 DOM 原生文字已能准确提供 64 个叶标签，但该图无可靠 panel crop，剩余风险是树结构视觉语义，不只是 OCR；
- 极端 5px labeled clustermap（32 Gene × 18 Sample）证明自动裁切有效：DeepSeek overview+crops + DOM text 最终 12/12；
- style parameter event-study live：DS Vision-only 6/13 → Hybrid 10/13；Qwen Vision-only 4/13 → Hybrid 9/13；新增最终渲染几何事实 5/5。

SVG 确定性层当前可提供：颜色、线宽、dash、字体/字号、文字颜色、数值格式、准确原生文本、圆半径、短水平/垂直线段及其 `/1000` 归一比例。`plot.margin` 不从最终 SVG 强行反推；不能稳定测的项目宁可留给 Vision/源码 adapter，也不制造“假精确”。

对应脚本：

- `scripts/v016-vision-provider-groundtruth-live-smoke.cjs`
- `scripts/v016-vision-router-27case-calibration.cjs`
- `scripts/v016-vision-router-boundary-live-smoke.cjs`
- `scripts/v016-vision-crop-value-live-smoke.cjs`
- `scripts/v016-style-capsule-parameter-live-smoke.cjs`
- `scripts/v016-deterministic-geometry-style-smoke.cjs`

### 大图交互性能预算

`scripts/v016-large-edit-performance-smoke.cjs`

最新通过样本：真实 Matplotlib dense scatter + 2078-object clustered heatmap。

- 单点方向键微调：约 6–19 ms；
- 连续 20 次方向键微调：约 48–113 ms；
- 单点改色：约 133–299 ms；
- 2076 对象全选后 AI dispatch：约 308–570 ms；
- AI payload：约 5897 字符；
- 保存 2000+ 对象项目：约 346–706 ms；
- 保存项目 JSON：约 1.45 MB；
- Matplotlib `<use>` marker 改色后导出 SVG 仍保留新 fill。

### 规模退化曲线与 Large Figure Mode

`scripts/v016-scale-stress-smoke.cjs`

首次逐对象版本实测：1k≈0.61s、2k≈1.61s、5k≈8.02s、10k≈29.1s、20k 在 45s 内无法完成打开。微基准随后证明 DOMParser/query/serialize/innerHTML 即使 20k 节点也仅为几十毫秒；真正瓶颈是旧 `collectEditableSvgNodes()` 为每个节点反复 `Array.from(parent.children).indexOf(node)` 计算 sourcePath，形成 O(N²)。

sourcePath 改为 DFS 遍历时直接携带 child index 后，再叠加 Large Figure Mode，最新曲线为：

| 原始 primitive | VIB 可编辑对象 | 数据层 | 打开耗时 | AI payload | 保存耗时 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 1,002 | 0 | ≈0.46–0.50s | ≈6.1KB | ≈0.23–0.34s |
| 2,000 | 2,002 | 0 | ≈0.64–0.66s | ≈6.2KB | ≈0.43–0.69s |
| 5,000 | 9 | 7 | ≈0.78–0.82s | ≈5.6KB | ≈0.11s |
| 10,000 | 15 | 13 | ≈1.20–1.41s | ≈7.3KB | ≈0.20s |
| 20,000 | 27 | 25 | ≈1.1–2.0s | ≈6.3KB | ≈0.17–0.24s |
| 50,000 | 65 | 63 | ≈2.5–2.9s | ≈7.2KB | ≈0.30–0.44s |
| 100,000 | 127 | 125 | ≈5.4–6.2s | ≈7.3KB | ≈0.46–0.66s |

20k 下附近 100 个局部展开约 0.7s、单点微调约 10ms。最新极端回归中 50k 打开约 2.59s、局部展开100约 1.09s；100k 打开约 5.66s、局部展开100约 1.89s、单点微调约 113ms、AI payload 约 7.3KB、保存约 0.51s。100k 建立懒空间缓存后测试 JS heap 约 100–115MB，属于极端规模成本，需要继续监控但当前没有影响 AI payload 或项目保存。原始 primitive 始终完整留在 SVG，仅默认以数据层操作。

专项回归：

- `scripts/v016-large-figure-mode-smoke.cjs`：整层选择/改色/移动、标题编辑、导出回写通过；
- `scripts/v016-large-figure-drilldown-smoke.cjs`：单点钻取、只改单点、Undo/Redo、导出保留通过；
- `scripts/v016-large-figure-project-restore-smoke.cjs`：保存项目 → 新 renderer → 打开原 SVG → 打开项目，detached point 的颜色/位移/层成员数恢复通过。
- `scripts/v016-large-figure-local-expand-smoke.cjs`：故意打乱 source 顺序后，附近 20 / 100 个对象跨多个 800-member 性能块按真实空间距离选择；100 集合完全一致，20 在规则网格等距离边界使用距离阈值等价判定；Undo/Redo 可整批回层/再展开，展开后只选锚点。
- `scripts/v016-large-figure-local-expand-project-smoke.cjs`：100 个局部展开对象保存项目后可批量恢复，恢复 sourceIndex 集合完全一致；5k 测试项目约 147KB。
- `scripts/v016-large-figure-local-expand-performance-smoke.cjs`：20k primitives 下展开附近 100 个约 0.7s，VIB 对象 27→127，锚点单独移动约 10ms，Undo 整批展开约 0.16s，保存约 0.22s。
- `scripts/v016-extreme-scale-stress-smoke.cjs`：50k / 100k 极端规模通过；100k 原始 SVG 约 5MB，默认 125 个数据层，打开约 5.4–6.2s，附近100约 1.8s，单点微调约 80–100ms，AI payload 约 7.3KB。
- `scripts/v016-large-figure-spatial-cache-smoke.cjs`：建立空间缓存后整体移动数据层，再次展开附近20仍与移动后的真实 DOM 距离一致，验证缓存失效/重建。
- `scripts/v016-extreme-primitive-family-stress.cjs`：50k heatmap rect、filled map path、network line 均进入数据层模式，可钻取/移动/导出且不创建海量 hit proxy。
- `scripts/v016-fragmented-large-figure-stress.cjs` / `v016-transformed-fragmented-stress.cjs`：大量小父组与 transform/clip 结构通过；fragmented 50k 不再退回 50k IntentObject，selection proxy 保持父组坐标系。
- `scripts/v016-large-figure-command-semantics-smoke.cjs` / `v016-transformed-command-semantics-smoke.cjs`：Large Figure 的 lock/hide/resize/align/distribute/group/z-order 与跨 scale parent 的 pointer/keyboard/resize 语义通过；z-order Undo/Redo 验证真实 DOM 顺序。
- `scripts/v016-zorder-project-restore-smoke.cjs` / `v016-zorder-template-apply-smoke.cjs`：最终 `stackOrder` 可在项目重开与模板迁移中恢复，不依赖历史 edit log 重放。
- `scripts/v016-large-figure-state-combo-smoke.cjs`：Large Figure + transformed parent + drilldown + group + z-order + hide + save/reopen 状态组合通过。
- `scripts/v016-large-data-roundtrip-combo-smoke.cjs`：数据驱动 5k 大图 → 数据工作副本编辑/重生成 → Large Figure 保持 → 手工钻取后自动进入人工编辑保护。
- `scripts/v016-reference-review-project-restore-smoke.cjs` / `v016-project-crossfigure-workspace-guard-smoke.cjs` / `v016-data-generation-project-restore-guard-smoke.cjs`：项目上下文恢复、跨图隔离、数据依赖重连保护通过。
- `scripts/v016-ai-combined-save-race-smoke.cjs`：AI 复合动作的 command/load barrier 通过；移动+保存、移动+R replay、生成+保存、慢数据预览生成+保存、生成+模板均写入最终状态。
- `scripts/v016-data-lineage-smoke.cjs`：显式 `vib-data-lineage/v0.1` 通过；非法字段会被过滤，figure/series 映射可进入本地执行与项目保存；生成端真实 SVG `sourceIds` 可把当前选中系列精确缩窄到对应字段与筛选条件，不做颜色/坐标启发式反推。
- `scripts/v016-large-figure-drilldown-smoke.cjs` / `v016-large-figure-override-reattach-project-smoke.cjs`：单点精修后可重新压回数据层，局部样式/位移保留，Undo/Redo 与项目重开后可重新展开继续编辑。
- `scripts/v016-large-figure-override-style-reset-smoke.cjs` / `v016-large-figure-override-geometry-smoke.cjs`：整体样式变化下的局部“恢复原图”、隐藏和 circle geometry 可跨收回、导出、项目重开继续保持。
- `scripts/v016-large-figure-reattach-guard-smoke.cjs` / `v016-large-figure-override-template-isolation-smoke.cjs`：锁定/z-order 对象不会被强制压回；项目特异 sparse override 与 detached member 不进入模板。
- `scripts/v016-large-figure-multiowner-reattach-smoke.cjs`：附近100跨内部 chunk/owner 时可分别修改两个 owner 的边界成员，一次批量收回写回各自 owner；2.76px 密集点切换、Undo/Redo、项目 sparse matrix 均通过。
- `scripts/v016-large-figure-override-reattach-performance-smoke.cjs`：20k 展开100→批量收回约0.49s，100k约0.90s；对象数恢复到默认聚合规模，底层 primitive 总数不变，100 个展开对象中仅1个被修改时只保存1条 sparse override。

另有 Qwen + DeepSeek live：参考图风格迁移、视觉质检、复杂生成代码已单独验证。

## 已知下一步

- Large Figure Mode 的单点钻取、“附近 20 / 100”局部精修与 sparse override 重新收回数据层已完成；下一步以真实用户手测验证菜单文案、密集点点击手感和“何时收回/何时保持独立”是否自然，不再继续无边界扩展内部压缩机制。
- 真实 shapefile/GeoPandas 与更大 sf 地图需要再做 backend-specific 压测；
- circlize / ComplexHeatmap / ggtree / Gviz / scanpy 等未安装专业库，后续可按需补 library-specific fixture，不为测试擅自污染用户环境。
- 3D SVG 本质通常是二维投影 path，先测交互，再决定是否支持三维语义；
- image-heavy figure 需要检查导出时嵌入图片/外链图片的可移植性；
- series/panel 与数据列的首版显式 lineage、Matplotlib line/scatter/bar/forest/多面板稳定 ID 矩阵和列/筛选级聚焦数据查看已完成；R 无真实稳定 ID 时继续只保留语义 lineage，不做视觉猜测。

## 分类参考

- Matplotlib Gallery：line/bar/marker、statistics、image/contour/field、pie/polar、3D 等类别。
- Seaborn Example Gallery：scatter、line、distribution、box/violin/swarm、heatmap、clustermap、joint/pair/facet 等。
- Nature Research Figure Guide / Nature Methods：科研图的布局、颜色、标签、可读性、原始数据点、复杂生物数据可视化。
