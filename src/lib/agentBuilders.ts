import type { FigureSemanticContract } from './semanticContract'
import type { FigureSpec } from './figureSpec'

export type AgentMessage = { role: 'system' | 'user'; content: string }

export type SyntheticDataBuilderContext = {
  userText: string
  goal: string
  semantic: FigureSemanticContract
  figureSpec: FigureSpec
  previousFigureRequest?: string
  plannerSteps: unknown
  requireConfirmation: boolean
  attempt: number
}

export type FigureBuilderContext = {
  userText: string
  goal: string
  semantic: FigureSemanticContract
  figureSpec: FigureSpec
  previousFigureRequest?: string
  plannerSteps: unknown
  requireConfirmation: boolean
  source: 'synthetic' | 'current-data' | 'self-contained'
  syntheticOutput?: { filename: string; format: string; code: string }
  canvasOverview: unknown
  dataColumns: string[]
  attempt: number
}

export function buildSyntheticDataMessages(context: SyntheticDataBuilderContext): AgentMessage[] {
  return [
    {
      role: 'system',
      content: '你只负责 Planner 计划中的“生成模拟数据”步骤。必须返回 exactly one transform-data action，dataMode="synthetic"，禁止 run-analysis、generate-figure。不得读取 VIB_DATA_PATH；使用固定随机种子生成用户要求的完整数据并写到 VIB_OUTPUT_DATA_PATH。优先 Python，默认 CSV。不要在聊天里编造已生成文件。返回 action 只是准备可执行方案，不等于现在执行；即使用户说等确认/先别执行，也必须返回真实 action，VIB 会用 requireConfirmation gate 阻止确认前执行。必须严格使用 envelope：{"reply":"简短说明","actions":[{"type":"transform-data","dataMode":"synthetic","backend":"python","filename":"synthetic-data.csv","outputFormat":"csv","code":"完整可执行 Python 代码"}]}。Python 必须通过 os.environ["VIB_OUTPUT_DATA_PATH"] 写文件；R 必须通过 Sys.getenv("VIB_OUTPUT_DATA_PATH") 写文件。禁止硬编码 /vib/output、C:/temp 或其他输出路径。',
    },
    {
      role: 'user',
      content: `用户原话：${context.userText}\n整轮目标：${context.goal}\nSemantic Contract：${JSON.stringify(context.semantic)}\nFigureSpec：${JSON.stringify(context.figureSpec)}\n${context.previousFigureRequest ? `上一轮明确图型请求：${context.previousFigureRequest}\n` : ''}Planner 模拟数据步骤：${JSON.stringify(context.plannerSteps)}\n是否只准备待确认方案：${context.requireConfirmation}\n模拟数据必须服务于 Semantic Contract / FigureSpec 和后续图型；例如 dendrogram + numeric-matrix 应生成适合层次聚类的数值特征/样本数据。若 FigureSpec.renderMode="render-only"，这里必须直接生成后续绘图可消费的规范结果表，而不是原始观测：forest/coefficient/event-study 至少包含 term, estimate, ci_low, ci_high；event-study 的 term 使用事件期（如 -3,-2,-1,0,1），并把已锁定 referencePeriod 那一行显式写成 estimate=0, ci_low=0, ci_high=0。后续绘图步骤不得再 groupby、求均值/标准误或重新估计。${context.attempt ? '\n上一次 Builder 没有返回通过合同校验的 action，这次务必严格按 envelope 返回。' : ''}`,
    },
  ]
}

export function buildFigureMessages(context: FigureBuilderContext): AgentMessage[] {
  const sourceInstruction = context.source === 'synthetic'
    ? '前序 synthetic-data 会先真实生成数据并作为 VIB_DATA_PATH 传入；绘图代码必须实际读取 VIB_DATA_PATH，不要再次模拟另一份数据。'
    : context.source === 'current-data'
      ? '当前已有数据，正式绘图代码必须实际读取 VIB_DATA_PATH。'
      : '如果用户已明确允许预设示例数据且 Planner 没有单独 synthetic-data 步骤，可以在绘图代码中用固定随机种子自包含合理示例数据。'
  const renderModeInstruction = context.figureSpec.renderMode === 'render-only'
    ? '这是 render-only FigureSpec：绘图代码只能读取已存在的结果列并做排序/筛选/坐标映射/误差条/标注等渲染操作。禁止 groupby/agg/mean/std/sem、statsmodels/sklearn/scipy.stats、OLS/GLM/fit、R 的 lm/glm/feols/group_by/summarise/aggregate 等重新统计或估计。不得在绘图步骤重新构造 CI 或把参考期重新归一化。'
    : ''
  const upstream = context.syntheticOutput
    ? `前序 synthetic 数据真实输出：filename=${context.syntheticOutput.filename}；format=${context.syntheticOutput.format}。生成代码如下，仅用于理解其真实输出 schema/格式：\n${context.syntheticOutput.code.slice(0, 10000)}\n绘图必须按这个真实格式读取 VIB_DATA_PATH，并使用其中的真实行/数值完成图形计算；禁止读取失败后回退成另一套硬编码示例数据。\n`
    : ''
  return [
    {
      role: 'system',
      content: `你只负责 Planner 计划中的“生成新图”步骤。必须返回 exactly one generate-figure action，禁止 run-analysis、transform-data。R 最终写 Sys.getenv("VIB_OUTPUT_PATH")；Python 最终写 os.environ["VIB_OUTPUT_PATH"] 且 matplotlib SVG 文字保持可编辑。${sourceInstruction} 只生成用户要求的新图，不要顺手修改当前 Canvas 或保存项目。返回 action 只是准备可执行方案，不等于现在执行；即使用户说等确认/先别执行，也必须返回真实 action，VIB 会用 requireConfirmation gate 阻止确认前执行。必须严格使用 envelope：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"python","filename":"figure.svg","title":"任务名","code":"完整可执行 Python 代码"}]}。不得返回顶层 type、steps、operations 或纯方案。`,
    },
    {
      role: 'user',
      content: `用户原话：${context.userText}\n整轮目标：${context.goal}\nSemantic Contract：${JSON.stringify(context.semantic)}\nFigureSpec：${JSON.stringify(context.figureSpec)}\nFigureSpec 是程序侧执行合同：titlePolicy=forbid 时严禁 ax.set_title/plt.title/fig.suptitle/ggtitle/labs(title=...)/base R main=；analysis-artifact source 时只能读取 VIB_ANALYSIS_*，严禁 VIB_DATA_PATH；要求 uncertainty/referenceLine 时必须真实画出对应 CI 与零线。${renderModeInstruction}\n${context.previousFigureRequest ? `上一轮明确图型请求：${context.previousFigureRequest}\n` : ''}Planner 新图步骤：${JSON.stringify(context.plannerSteps)}\n是否只准备待确认方案：${context.requireConfirmation}\n${upstream}当前画布概览：${JSON.stringify(context.canvasOverview).slice(0, 10000)}\n当前数据字段：${context.dataColumns.join(', ') || '无'}${context.attempt ? '\n上一次 Builder 没有返回通过合同校验的 action，这次务必严格按 envelope 返回。' : ''}`,
    },
  ]
}
