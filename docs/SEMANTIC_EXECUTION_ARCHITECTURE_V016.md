# VIB Semantic Execution Architecture v0.1

## 核心目标

VIB 不追求“让 LLM 永远猜对用户语义”。自然语言本身可能含糊，模型也有随机性。真正可工程化保证的是：

> 一旦用户意图被解释成明确的语义合同，后续步骤只能严格满足合同，或显式失败；不能悄悄换数据、换模型、换图型、换计算方法后仍声称成功。

因此主链应从“聊天模型直接吐一串 actions”升级为：

`Natural language → Semantic gap detector / Intent Grill → Locked intent → Semantic IR → Workflow compiler → Step builders → Deterministic validators → Executor → Artifact registry → Postconditions → User-visible result`

模型供应商位于这条链之外：

`Provider Adapter → Planner / Builder / Evaluator model call`

Semantic IR、Workflow、Validator、Artifact 与 Executor 不允许出现 DeepSeek / OpenAI / Ark / Qwen 这类供应商特判。

## 0. Provider Adapter

不同 API 只负责“怎么调用模型”，不负责定义产品语义。目前文本 Agent 层统一为：

- DeepSeek：Chat Completions transport；支持 JSON object 与显式 thinking control；
- Ark / Doubao：Chat Completions transport；
- OpenAI：Responses API transport；支持 strict JSON Schema 时优先使用 Structured Outputs。

Provider 必须显式声明 capability，而不是让上层根据 provider 名字猜：

- transport；
- jsonObject；
- jsonSchema；
- thinkingControl；
- 后续可增加 toolCalling / vision / streaming。

上层 Planner 永远请求同一个 TaskPlan contract：支持 strict schema 的 provider 由 API 先做结构约束；不支持的 provider 使用 JSON mode。两者返回后仍进入同一个 VIB parser + semantic validator，因为 schema 只能保证结构，不能证明“树状图真的做了层次聚类”这类领域语义。

因此更换模型的影响应主要体现在：

- 第一次 Semantic IR 的理解质量；
- Builder 一次生成正确代码的概率；
- evaluator 的判断质量、延迟与成本。

不应改变：

- workflow topology；
- confirmation semantics；
- artifact dependency；
- domain validator；
- fail-closed policy；
- provenance / lineage。

## 0.5 Intent Elicitation / Semantic Gap Grill

VIB 不应把“澄清”实现成一个爱追问的聊天人格。追问必须由**程序可识别的语义缺口**触发，而且只问会真实改变 Semantic Contract / workflow topology / execution semantics 的高杠杆分支。

当前首版原则：

- 一次只解决一个 materially different 的 semantic gap；
- 能从当前 Canvas、数据附件、analysis artifact、项目状态、上轮已锁定 contract 得到答案时，程序自己读取，不问用户；
- 每个问题给出有限选项、推荐项与主要 tradeoff；
- 用户回答后把决定写入 session，不依赖下一轮 LLM “记住”答案；
- Intent Confirmation 与 Execution Confirmation 分离：前者解决“到底要做什么”，后者解决“合同已经明确，现在是否执行”；
- 用户取消未锁定分支时直接 terminate，不把取消文本重新交给 Planner 猜；
- semantic completeness 由程序按必需 slot 计算，不能用 LLM confidence 代替。

首个真实闭环是裸中文“树状图”：

1. `figure-kind`：dendrogram vs hierarchy-tree；
2. `data-source`：current-data vs synthetic（必要时 recent analysis）；
3. 两个 slot 都锁定后才进入 Planner / Builder。

后续只按真实 failure case 扩高风险 slot，而不是把所有图都变成问卷。目前已进入程序合同的还有：

- `forest-effect-scale`：difference / coefficient / MD / SMD 的无效线为 0；OR / HR / RR 等 ratio scale 的无效线为 1，ratio scale 还应使用对数轴；
- `event-reference-period`：事件研究 reference period 必须先锁定，当前常见推荐是 -1，但不能静默替用户决定；
- render-only result readiness：coefficient / forest / event-study 若当前挂载的是原始观测表而不是标准结果表，则 semantic completeness 可以是 100%，但 execution readiness 必须停在 `needs-input / prepare-analysis-result`，禁止 figure Builder 自己临时估计模型。

`prepare-analysis-result` 不是取消原图意。Intent Grill session 会进入 `awaitingResultArtifact`：用户可以直接说“跑个回归”等分析请求，Analysis 暂时穿过 Grill；真实 analysis artifact 产生后，用户只说“继续”即可恢复原 Figure intent，并自动把 source 切到 `analysis-artifact`，不要求重新描述图型，也不重新估计一次。

还必须区分两个概念：

- **Semantic Completeness**：用户意图是否已经足够明确；
- **Execution Readiness**：执行所需资源是否已经可用。

例如用户已经明确选择“真实 CSV/XLSX”，即使文件尚未挂载，semantic completeness 仍应为 100%；此时状态是 `needs-input / attach-data`，不是继续 grill。资源就绪后沿用原 contract 继续，不重新解释图意。

用户显式确认过的关键决策属于可追溯事实。执行时只持久化经过清洗的 `gap + resolvedValue + completeness`，不把整段原始聊天写入 artifact；当前 `figure-meta.json`、`artifact-manifest.json` 与 run ledger step 都可记录 `vib-intent-resolution/v0.1`。

## 1. Semantic IR

Planner 只负责把用户话转成结构化语义，不负责执行，也不直接生成代码。

最少包含：

- goal；
- intent；
- source：current-data / synthetic / latest-analysis / current-canvas；
- chart semantic：scatter / line / bar / dendrogram / hierarchy-tree / heatmap / ...；
- data shape：xy / numeric-matrix / category-value / analysis-table / hierarchy；
- statistical modelSpec（若涉及分析）；
- preserveCanvas / confirmation / reestimate；
- unresolved slots；
- confidence + evidence。

存在 materially different 的 unresolved slot 时不执行。例如“树状图”若上下文无法确定是聚类 dendrogram 还是组织层级树，应澄清，而不是让后续 Builder 自己猜。

## 2. Workflow compiler

程序根据 Semantic IR 选择有限的 workflow template，而不是让 LLM 自由决定执行拓扑。

示例：

- attached data → figure
- synthetic data → figure
- transform → analysis → figure
- latest analysis artifact → figure
- edit current canvas
- app action → continuation

每个 step 必须声明：

- input artifact ids；
- output artifact kind；
- preconditions；
- postconditions；
- confirmation policy；
- failure policy。

## 3. Artifact registry

禁止用“当前数据”“刚才结果”这类隐式全局状态作为正式执行输入。

每个 artifact 有稳定 ID：

- DataArtifact：path / format / sha256 / rowCount / columns / semantic roles / producerStepId；
- AnalysisArtifact：inputArtifactId / modelSpec / table schema / backend / code / hashes；
- FigureArtifact：inputArtifactIds / figure semantic / code / SVG / lineage / meta。

下游 step 只拿显式 upstream artifact，不允许自己回头找旧文件。

## 4. Builders

Builder 只解决一个窄任务：根据已锁定 step contract 生成代码/参数。

例如 dendrogram renderer Builder 已经知道：

- 输入一定是 CSV numeric matrix；
- 路径一定来自 VIB_DATA_PATH；
- 必须真实做 hierarchical clustering；
- 不允许代码内再造第二份数据；
- 输出只能写 VIB_OUTPUT_PATH。

Builder 失败可以局部 retry；不应重新规划整轮任务。

### 4.1 Semantic Runtime extraction

`src/lib/semanticRuntime.ts` 已开始从 `App.tsx` 抽离纯语义/执行编排逻辑。当前已经接管：

- workflow runId 创建与已有 runId 保留；
- figure source 解析与 FigureSpec/semantic contract 补齐；
- step-level confirmation 的 prefix/pending 拆分；
- figure-from-analysis 继承 producing analysis 的 runId/step identity；
- data / analysis artifact 执行绑定；
- 修复后 input dependency 是否丢失的 fail-closed 检查；
- FigureSpec normalize + renderer preflight；
- analysis-result semantic resolution → FigureSpec → deterministic/Builder build strategy；
- deterministic eligibility 只读取用户原话中的视觉定制，Planner goal 只允许参与 contract/spec 编译，不能反过来改变 emitter 路由；
- synthetic Builder 所需 FigureSpec 与最终 generate action 的 spec/source/provenance 补齐。

`src/lib/analysisRuntime.ts` 与 `src/lib/analysisArtifacts.ts` 同步承担 Analysis 侧的纯规则：provider `run-analysis` action normalization、attached/synthetic modelSpec sanitization、程序推断合同锁定、执行前 data binding/format、canonical descriptive adapter、repair contract lock，以及 canonical result schema / artifact contract / CSV preview / year-coefficient capability check。显式 FE/cluster 文本解析、仅 x/y 时的 generic OLS 默认、稳定 OLS 与年份固定效应系数补齐代码也不再保存在 `App.tsx`。

当前 `App.tsx` 已不再直接调用 `compileFigureSpec()`，也不再复制 canonical Analysis schema 或统计代码模板；它继续负责 UI 状态、消息展示、真实 IPC 调用和事务 barrier。纯规则逐步下沉到 Semantic/Analysis Runtime。该抽取必须保持行为等价，并同时用纯模块 smoke + 原有 Electron live 验证，不能把“重构”与“改变执行语义”混在同一步。

## 4.5 FigureSpec

Semantic Contract 解决“用户要哪类科研图”，FigureSpec 进一步冻结“这张图必须如何读取事实并如何呈现”。当前 `vib-figure-spec/v0.1` 已真实进入 Builder、renderer preflight、Electron executor、figure meta、artifact manifest 与 run ledger。

核心字段包括：

- `kind`：scatter / heatmap / coefficient / forest / event-study / ...；
- `source`：current-data / synthetic / analysis-artifact / self-contained；
- `titlePolicy`：默认 `forbid`，只有用户明确要求总标题才允许；
- `requiredColumns`；
- `uncertainty.kind + required + axis`；
- `referenceLine.axis + value`；
- `referencePeriod`；
- `effectScale`；
- `renderMode`。

当前最严格的一组结果图统一采用 `renderMode="render-only"`：

- coefficient：`term / estimate / ci_low / ci_high`，estimate/CI 沿 x 轴，x=0；
- forest：同一标准结果表，estimate/CI 沿 x 轴；difference scale 用 x=0，ratio scale 用 x=1；
- event-study：同一标准结果表，estimate/CI 沿 y 轴，y=0，并锁 reference period；
- fixed-effect-trend：同一标准结果表，只消费 `year:` / `年份:` / `年度:` 系数项，estimate/CI 沿 y 轴，y=0；若上游缺年份系数，只允许按同一数据与同一 modelSpec 做 artifact completion，renderer 本身不得重估；
- descriptive-summary：canonical 描述统计结果表 `variable / n_valid / missing / mean / std / min / p25 / p50 / p75 / max`，标准摘要以 mean±SD、min–max、P25–P75 与 median 呈现，不重新计算描述统计。

`render-only` 的含义不是“prompt 建议少算一点”，而是执行合同：figure.py / figure.R 不允许 `groupby / agg / mean / std / sem / OLS / GLM / fit / lm / feols / summarise / aggregate` 等统计重新计算。上游必须先产出可验证结果 artifact，绘图步骤只能排序、筛选、映射、标注和绘制。

FigureSpec source 也是精确依赖合同，不是“至少读这个”：

- `analysis-artifact` 只允许读取 `VIB_ANALYSIS_*`，禁止 `VIB_DATA_PATH`；
- `current-data / synthetic` 必须读取 `VIB_DATA_PATH`，不得混入旧 analysis artifact；
- `self-contained` 不得偷偷携带或读取 data / analysis artifact。

### 4.6 Deterministic Figure Emitter

`src/lib/deterministicFigureEmitter.ts` 已把第一批足够稳定的 render-only 结果图从“LLM 自由拼绘图代码”升级为 `FigureSpec → deterministic Python renderer`：

- coefficient：横向 estimate + x-axis CI + x=0；
- forest：横向 estimate + x-axis CI；difference null=0，ratio null=1，并对 ratio 使用 log x；
- event-study：纵向 estimate + y-axis CI + y=0 + reference-period line/label；
- fixed-effect-trend：筛选年份固定效应系数项，按年份排序，纵向 estimate + y-axis CI + y=0；
- descriptive-summary：每个变量一行，min–max 细线、P25–P75 粗线、median marker、mean±1SD errorbar。

确定性 emitter 不是新的统计引擎，只消费已经冻结的 `term / estimate / ci_low / ci_high` 结果表。它仍然必须经过同一个 FigureSpec preflight、Electron hard gate、真实 Python 执行和 runtime postcondition。

产品只在“结构合同已完整且用户没有额外视觉定制”时采用 deterministic emitter。用户明确指定颜色、字体、标题、标签、排序、筛选、参考图/风格等要求时，自动退回 LLM Builder；但退回后 FigureSpec、artifact-only、render-only 和 executor hard gate 仍然生效。真实 live 已验证 `#ff0000` 定制系数图会走 R/ggplot2 Builder、零重估，并且 deterministic `emitterId` 不会被错误写入 provenance。

每个确定性 emitter 有受控 identity：`vib-deterministic-coefficient/v0.1`、`vib-deterministic-forest/v0.1`、`vib-deterministic-event-study/v0.1`、`vib-deterministic-fixed-effect-trend/v0.1`、`vib-deterministic-descriptive-summary/v0.1`。Electron 只接受已知 ID，并核对 FigureSpec.kind 与源码 marker；通过后 `emitterId` 同步进入 figure meta、artifact manifest 与 run ledger。它是执行事实，不是聊天标签。年份固定效应趋势真实 live 已验证 FigureSpec.kind=`fixed-effect-trend`、source=`analysis-artifact`、render-only、artifact-only 与三层 provenance 一致。

`descriptive-summary` 还有一条额外语义边界：只有当 upstream `analysisKind=descriptive` 且用户没有明确指定箱线图、柱状图等具体图型时，`resolveAnalysisResultSemanticContract()` 才把 unknown result visualization 提升为该标准摘要；显式图型永远优先。descriptive analysis artifact 本身先由 artifact contract 固定为 canonical 10 列，attached 模式第一次执行就使用稳定 pandas adapter，避免“模型先产一个随机 schema → contract 失败 → 再跑第二次 fallback”的双 outcome。

结果表 schema 现在集中在 `src/lib/analysisArtifacts.ts`：`ESTIMATE_RESULT_COLUMNS = term/estimate/ci_low/ci_high`，`DESCRIPTIVE_RESULT_COLUMNS = variable/n_valid/missing/mean/std/min/p25/p50/p75/max`。`requiredRenderOnlyResultColumns(kind)` 是 Intent Grill readiness 与 FigureSpec.requiredColumns 的共同真源；同模块还负责默认 analysis artifact contract、artifact preview 验收与稳定 descriptive pandas adapter。这样不会再出现 Grill、FigureSpec、Analysis 各自维护一套列名。

## 5. Deterministic validators

结构化输出只能保证 schema，不保证字段值语义正确，因此必须另做 programmatic validation。

验证层至少分三层：

### A. Static contract

- 必须读取声明的 input env；
- input format 与 reader 匹配；
- 禁止硬编码额外输入；
- 必须写声明 output env；
- modelSpec / reestimate / lineage 不得漂移。

### B. Domain semantics

- dendrogram：必须真实 linkage/hclust；
- coefficient plot：标准结果表、横向 estimate/CI、x=0，render-only；
- forest：标准结果表、横向 estimate/CI，difference null=0 / ratio null=1，render-only；
- scatter：x/y 字段必须存在；
- event study：标准结果表、纵向 estimate/CI、y=0、reference period，render-only；
- heatmap：必须是真实 matrix renderer，不能拿 line plot 冒充。

Renderer preflight 只能提升即时反馈，不能成为唯一安全边界。Electron `runGeneratedFigure()` 在真正创建 outcome / 调用 R/Python 前还会调用 `electron/figure-spec-validator.cjs` 做第二次 hard gate；即使直接绕过 React 调 IPC，违反 FigureSpec 的代码仍会被拒绝。

### C. Runtime/postcondition

- artifact 实际存在；
- hash / rowCount / columns 与 manifest 一致；
- figure lineage 指向本轮 upstream artifact；
- SVG 中可核验的标签/系列/term 与 upstream 结果一致；
- result-table 图真实 upstream schema 必须包含 FigureSpec.requiredColumns；
- event-study reference period 必须真实存在于对应 upstream artifact；reference row 需要明确归一化为 `estimate=ci_low=ci_high=0`，不能只在画图代码里伪造一条视觉基准；
- reference period 还必须在最终 SVG 文本/刻度或明确“参考期/基准期”标签中呈现；
- 不满足则整个 step 失败，失败 SVG 删除，不能留下可被误认成成功的半成品。

每次通过的 executor 验收写入 `vib-execution-verification/v0.1`，当前包含 FigureSpec normalization、input dependency、static code contract、valid SVG、runtime postconditions 以及真实 data/analysis table columns；verification 同步进入 figure meta、step manifest 与 run ledger。

## 6. Evaluator loop

只有 deterministic validator 无法覆盖的视觉/复杂语义才交给 evaluator LLM。

顺序应是：

`Builder → deterministic checks → real execution → deterministic postconditions → semantic evaluator (optional) → accept/retry/fail`

Evaluator 不能自己执行，也不能改变 contract；只能针对明确 issue 给 Builder feedback。

## 7. Human confirmation

确认不是聊天里的“你确定吗”，而是 workflow checkpoint：

- state 已持久化；
- pending step contract 已冻结；
- 用户 approve → 零 LLM 继续；
- edit → 修改 contract 后重新 validate；
- reject → terminate branch。

## 8. 对当前 VIB 的迁移顺序

### Phase A（v0.1.6 内可做）

1. ✅ 提取 `semanticContract.ts`；
2. ✅ 为常见图型建立最小 chart ontology；
3. ✅ 提取 `semanticExecution.ts`，首批接管数据来源澄清与 synthetic → figure workflow；
4. ✅ synthetic → figure 把 input format / computation requirement 传给 Builder；
5. ✅ deterministic validator fail closed；
6. ✅ tree live smoke 从“文件存在”升级到“CSV 真消费 + linkage/dendrogram 真计算”；
7. ✅ 提取 `llm-provider-registry.cjs`，DeepSeek / Ark / OpenAI 与 semantic engine 解耦；
8. ✅ OpenAI adapter 使用 Responses API，并允许 Planner 传 strict JSON Schema；DeepSeek/Ark 保持 JSON mode + 同一 VIB validator。

### Phase B

1. ✅ programmatic Semantic Gap / Intent Grill 已接入真实聊天链，覆盖 figure-kind / data-source / forest-effect-scale / event-reference-period / render-only readiness；
2. Planner 输出正式 Semantic IR；
3. ✅ `semanticRuntime.ts` 已开始接管 App.tsx 中 run identity / FigureSpec source / confirmation split / execution bindings / preflight 等纯规则；继续逐步替代分散 router/reconcile if；
4. ✅ artifact registry / run ledger 已进入真实 transform / analysis / figure 执行层；
5. ✅ FigureSpec 已进入 Builder → renderer preflight → Electron executor hard gate → runtime postcondition → provenance；
6. ✅ result-table pending intent 支持“等待分析结果 → Analysis 穿透 → artifact 到位 → 继续恢复出图”；
7. 每一步 checkpoint / resume；
8. trace viewer。

### Phase C

1. ✅ coefficient / forest / event-study / descriptive-summary 已进入 `FigureSpec → deterministic Python emitter`；标准结构不再依赖 LLM 临场拼 matplotlib/ggplot2 代码；
2. ✅ deterministic emitter provenance 已进入 figure meta / artifact manifest / run ledger，Electron 对 emitter identity 做 allowlist + kind/marker 核验；
3. ✅ 有显式视觉定制时安全回退 LLM Builder，FigureSpec/executor 合同继续生效；
4. ✅ 描述统计链已按“先 canonical artifact，再 descriptive-summary emitter”收口；此前真实出现过的自由 Builder `IndentationError` 路径已被移除；
5. 下一步仍只从真实 failure sample 选择 schema 已稳定的结果图，不机械覆盖所有图型；
6. 特殊图、强定制图继续保留自由代码 Builder + evaluator。

## 9. 设计原则

- LLM 可以解释，不能成为唯一裁判；
- workflow topology 尽量由程序控制；
- 每一步只做一件事；
- artifact 是事实，聊天是解释；
- downstream 必须显式引用 upstream；
- 不允许 silent fallback；
- 可验证成功优先于“看起来成功”；
- 常见图型越 declarative，可靠性越高；
- 开放式复杂任务才给 Agent 更大自由度。
