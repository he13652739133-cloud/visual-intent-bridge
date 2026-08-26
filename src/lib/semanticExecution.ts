import { inferFigureSemanticContract, type FigureSemanticContract } from './semanticContract'

export type SemanticDataSource = 'current-data' | 'synthetic' | 'inline' | 'analysis-artifact' | 'none'

export type SemanticWorkflowStep = {
  id: string
  type: 'clarify-data-source' | 'produce-synthetic-data' | 'render-figure'
  consumes: string[]
  produces: string[]
  source: SemanticDataSource
}

export type SemanticFigureWorkflow = {
  version: 'vib-semantic-workflow/v0.1'
  goalText: string
  semantic: FigureSemanticContract
  source: SemanticDataSource
  status: 'ready' | 'needs-clarification'
  clarification?: string
  steps: SemanticWorkflowStep[]
}

export function createSemanticRunId() {
  const randomUuid = globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return `run:${randomUuid}`
}

export type CompileFigureWorkflowInput = {
  userText: string
  previousUserText?: string
  generationRequested: boolean
  generationFollowup?: boolean
  hasCurrentData: boolean
  hasRecentAnalysis: boolean
  reuseRecentAnalysis?: boolean
  goalTextOverride?: string
  semanticOverride?: FigureSemanticContract
  sourceOverride?: SemanticDataSource
}

export function hasExplicitSyntheticAuthorization(text: string) {
  const compact = text.replace(/\s+/g, '')
  return /(预设数据|示例数据|模拟数据|合成数据|自己预设|你自己预设|自己生成数据|你自己生成数据|你来模拟|你来合成|随便生成数据|随便你生成|数据你自己|数据随便你)/.test(compact)
}

export function hasInlineFigureData(text: string) {
  const numericTokens = text.match(/-?\d+(?:\.\d+)?/g) || []
  return numericTokens.length >= 2 && /(数据|数值|值|样本|序列|A|B|x|y|：|:|=|,|，)/i.test(text)
}

export function compileFigureSemanticWorkflow(input: CompileFigureWorkflowInput): SemanticFigureWorkflow {
  const goalText = input.goalTextOverride || (input.generationFollowup && input.previousUserText
    ? `${input.previousUserText}\n${input.userText}`
    : input.userText)
  const semantic = input.semanticOverride || inferFigureSemanticContract(goalText)
  const syntheticAuthorized = input.sourceOverride === 'synthetic' || hasExplicitSyntheticAuthorization(input.userText)
  const inlineData = input.sourceOverride === 'inline' || hasInlineFigureData(input.userText)

  let source: SemanticDataSource = input.sourceOverride || 'none'
  if (source === 'none' && syntheticAuthorized) source = 'synthetic'
  else if (source === 'none' && input.hasCurrentData) source = 'current-data'
  else if (source === 'none' && inlineData) source = 'inline'
  else if (source === 'none' && input.hasRecentAnalysis && input.reuseRecentAnalysis) source = 'analysis-artifact'

  if (input.generationRequested && semantic.requiresData && source === 'none') {
    return {
      version: 'vib-semantic-workflow/v0.1',
      goalText,
      semantic,
      source,
      status: 'needs-clarification',
      clarification: '这类科研图需要先确定数据来源。你可以提供 CSV / XLSX 数据，或者直接告诉我“用预设/模拟数据”，我再按你刚才指定的图型继续生成。',
      steps: [{ id: 'clarify-source', type: 'clarify-data-source', consumes: [], produces: [], source: 'none' }],
    }
  }

  const steps: SemanticWorkflowStep[] = []
  if (source === 'synthetic') {
    steps.push({ id: 'produce-data', type: 'produce-synthetic-data', consumes: [], produces: ['data-artifact'], source })
    steps.push({ id: 'render-figure', type: 'render-figure', consumes: ['data-artifact'], produces: ['figure-artifact'], source })
  } else if (input.generationRequested) {
    steps.push({
      id: 'render-figure',
      type: 'render-figure',
      consumes: source === 'analysis-artifact' ? ['analysis-artifact'] : source === 'none' ? [] : ['data-artifact'],
      produces: ['figure-artifact'],
      source,
    })
  }

  return {
    version: 'vib-semantic-workflow/v0.1',
    goalText,
    semantic,
    source,
    status: 'ready',
    steps,
  }
}
