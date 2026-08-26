import { requiredRenderOnlyResultColumns } from './analysisArtifacts'
import { inferFigureSemanticContract, type FigureSemanticContract, type FigureSemanticKind } from './semanticContract'

export type IntentGrillGapId = 'figure-kind' | 'forest-effect-scale' | 'event-reference-period' | 'data-source'
export type IntentGrillDataSource = 'current-data' | 'synthetic' | 'inline' | 'analysis-artifact' | 'none'

export type IntentGrillOption = {
  id: string
  label: string
  recommended?: boolean
  tradeoff: string
}

export type IntentGrillQuestion = {
  id: IntentGrillGapId
  prompt: string
  reason: string
  recommendedOptionId: string
  options: IntentGrillOption[]
}

export type IntentGrillDecision = {
  gap: IntentGrillGapId
  answer: string
  resolvedValue: string
}

export type IntentGrillSession = {
  version: 'vib-intent-grill/v0.1'
  rootUserText: string
  resolvedKind?: FigureSemanticKind
  resolvedSource?: IntentGrillDataSource
  resolvedForestEffectScale?: 'difference' | 'ratio'
  resolvedEventReferencePeriod?: string
  awaitingResultArtifact?: boolean
  awaiting?: IntentGrillGapId
  decisions: IntentGrillDecision[]
}

export type IntentGrillContext = {
  generationRequested: boolean
  hasCurrentData: boolean
  currentDataColumns?: string[]
  hasRecentAnalysis: boolean
  reuseRecentAnalysis?: boolean
}

export type IntentInputRequirement = {
  id: 'attach-data' | 'prepare-analysis-result'
  prompt: string
  reason: string
  action: 'attach-data' | 'prepare-analysis-result'
  missingColumns?: string[]
}

export type IntentGrillAssessment = {
  status: 'not-applicable' | 'needs-clarification' | 'needs-input' | 'ready' | 'cancelled'
  completeness: number
  effectiveText: string
  semantic: FigureSemanticContract
  source: IntentGrillDataSource
  session: IntentGrillSession | null
  question?: IntentGrillQuestion
  requirement?: IntentInputRequirement
}

export type IntentResolutionSnapshot = {
  version: 'vib-intent-resolution/v0.1'
  method: 'semantic-gap-grill'
  completeness: number
  decisions: Array<{ gap: IntentGrillGapId; resolvedValue: string }>
}

function compact(text: string) {
  return text.replace(/\s+/g, '').toLowerCase()
}

function explicitSynthetic(text: string) {
  return /(预设数据|示例数据|模拟数据|合成数据|自己预设|你自己预设|自己生成数据|你自己生成数据|你来模拟|你来合成|随便生成数据|随便你生成|数据你自己|数据随便你)/.test(compact(text))
}

function inlineData(text: string) {
  const numericTokens = text.match(/-?\d+(?:\.\d+)?/g) || []
  return numericTokens.length >= 2 && /(数据|数值|值|样本|序列|A|B|x|y|：|:|=|,|，)/i.test(text)
}

function acceptedRecommended(text: string) {
  return /^(a|1|第一个|前者|推荐|按推荐|就推荐|就按推荐|用推荐的|按你推荐的|可以|行|好)$/i.test(compact(text))
}

function resolveKindAnswer(text: string): FigureSemanticKind | undefined {
  const value = compact(text)
  if (/(层次聚类|聚类树|dendrogram|hierarchical)/i.test(value)) return 'dendrogram'
  if (/(组织结构|层级关系|关系树|hierarchy|treediagram)/i.test(value)) return 'hierarchy-tree'
  if (/^(b|2|第二个|后者)$/i.test(value)) return 'hierarchy-tree'
  if (acceptedRecommended(value)) return 'dendrogram'
  return undefined
}

function forestEffectScaleFromText(text: string): 'difference' | 'ratio' | undefined {
  const value = compact(text)
  if (/forest-effect-scale=ratio|比值尺度|比率尺度|优势比|比值比|oddsratio|hazardratio|riskratio|relativerisk|rateratio/i.test(value) || /\b(?:or|hr|rr)\b/i.test(text)) return 'ratio'
  if (/forest-effect-scale=difference|差值尺度|系数尺度|回归系数|coefficient|beta|均值差|meandifference|standardizedmeandifference/i.test(value) || /\b(?:md|smd)\b/i.test(text)) return 'difference'
  return undefined
}

function resolveForestEffectScaleAnswer(text: string): 'difference' | 'ratio' | undefined {
  const explicit = forestEffectScaleFromText(text)
  if (explicit) return explicit
  const value = compact(text)
  if (/^(b|2|第二个|后者)$/i.test(value)) return 'ratio'
  if (acceptedRecommended(value)) return 'difference'
  return undefined
}

function eventReferencePeriodFromText(text: string): string | undefined {
  const explicit = text.match(/(?:event-reference-period\s*=|参考期|基准期|reference\s*period|ref(?:erence)?\s*period)[^\d-]{0,10}(-?\d+(?:\.\d+)?)/i)
  return explicit?.[1]
}

function resolveEventReferencePeriodAnswer(text: string): string | undefined {
  const explicit = eventReferencePeriodFromText(text)
  if (explicit) return explicit
  const value = compact(text)
  if (/^(b|2|第二个|后者)$/.test(value)) return '0'
  if (acceptedRecommended(value)) return '-1'
  if (/^-?\d+(?:\.\d+)?$/.test(value) && !['1', '2'].includes(value)) return value
  return undefined
}

function resolveSourceAnswer(text: string, hasCurrentData: boolean, hasRecentAnalysis: boolean): IntentGrillDataSource | undefined {
  const value = compact(text)
  if (explicitSynthetic(text)) return 'synthetic'
  if (inlineData(text)) return 'inline'
  if (/(刚才|上次|最近).{0,8}(分析|结果)|分析结果|latestanalysis|recentanalysis/.test(value) && hasRecentAnalysis) return 'analysis-artifact'
  if (/(当前数据|现有数据|已上传|已挂载|这个表|这份数据|csv|xlsx|excel|上传数据|提供数据)/i.test(value)) return 'current-data'
  if (/^(b|2|第二个|后者)$/i.test(value)) return 'synthetic'
  if (acceptedRecommended(value)) return hasCurrentData ? 'current-data' : 'current-data'
  if (/^(c|3|第三个)$/i.test(value) && hasRecentAnalysis) return 'analysis-artifact'
  return undefined
}

function semanticWithResolvedKind(base: FigureSemanticContract, kind?: FigureSemanticKind): FigureSemanticContract {
  if (!kind || kind === base.kind) {
    if (!kind) return base
    return { ...base, ambiguity: undefined, confidence: Math.max(base.confidence, 0.99), evidence: [...base.evidence, 'intent-grill-kind-locked'] }
  }
  if (kind === 'dendrogram') {
    return {
      ...base,
      kind,
      confidence: 0.99,
      dataShape: 'numeric-matrix',
      requiredComputation: 'hierarchical-clustering',
      ambiguity: undefined,
      evidence: [...base.evidence, 'intent-grill-kind-locked'],
    }
  }
  if (kind === 'hierarchy-tree') {
    return {
      ...base,
      kind,
      confidence: 0.99,
      dataShape: 'hierarchy',
      requiredComputation: undefined,
      ambiguity: undefined,
      evidence: [...base.evidence, 'intent-grill-kind-locked'],
    }
  }
  return { ...base, kind, confidence: 0.99, ambiguity: undefined, evidence: [...base.evidence, 'intent-grill-kind-locked'] }
}

function detectSource(text: string, context: IntentGrillContext, session: IntentGrillSession): IntentGrillDataSource {
  if (session.awaitingResultArtifact && context.hasRecentAnalysis) return 'analysis-artifact'
  if (session.resolvedSource) return session.resolvedSource
  if (explicitSynthetic(text)) return 'synthetic'
  if (context.hasRecentAnalysis && context.reuseRecentAnalysis) return 'analysis-artifact'
  if (context.hasCurrentData) return 'current-data'
  if (inlineData(text)) return 'inline'
  return 'none'
}

function missingResultTableColumns(context: IntentGrillContext, semantic: FigureSemanticContract) {
  const available = new Set((context.currentDataColumns || []).map((column) => String(column).trim()))
  return requiredRenderOnlyResultColumns(semantic.kind).filter((column) => !available.has(column))
}

function requiresRenderOnlyResultTable(semantic: FigureSemanticContract) {
  return requiredRenderOnlyResultColumns(semantic.kind).length > 0
}

function kindQuestion(): IntentGrillQuestion {
  return {
    id: 'figure-kind',
    prompt: '你这里的“树状图”具体指哪一种？',
    reason: '这两种图的数据结构和计算完全不同；如果这里猜错，后面的数据准备和执行合同都会跑偏。',
    recommendedOptionId: 'dendrogram',
    options: [
      {
        id: 'dendrogram',
        label: '层次聚类树（dendrogram）',
        recommended: true,
        tradeoff: '需要数值矩阵，并真实运行层次聚类。',
      },
      {
        id: 'hierarchy-tree',
        label: '层级关系树 / 组织结构树',
        tradeoff: '表达父子层级关系，不做聚类计算。',
      },
    ],
  }
}

function forestEffectScaleQuestion(): IntentGrillQuestion {
  return {
    id: 'forest-effect-scale',
    prompt: '这张森林图的效应值是哪种尺度？',
    reason: '森林图的无效参考线取决于统计尺度：回归系数/均值差的无效值是 0，而 OR / HR / RR 等比值尺度的无效值是 1；这里不能靠绘图模型猜。',
    recommendedOptionId: 'difference',
    options: [
      {
        id: 'difference',
        label: '系数 / 差值尺度（无效线 = 0）',
        recommended: true,
        tradeoff: '适用于回归系数、均值差、标准化均值差等加性效应。',
      },
      {
        id: 'ratio',
        label: 'OR / HR / RR 比值尺度（无效线 = 1）',
        tradeoff: '适用于优势比、风险比、危险比、相对风险等乘性效应。',
      },
    ],
  }
}

function eventReferencePeriodQuestion(): IntentGrillQuestion {
  return {
    id: 'event-reference-period',
    prompt: '事件研究图的参考期 / 基准期设在哪一期？',
    reason: '参考期决定哪一期系数被归一为 0，也直接影响平行趋势与动态效应的解释；如果不锁定，图看起来正确也可能统计含义错位。',
    recommendedOptionId: '-1',
    options: [
      {
        id: '-1',
        label: '参考期 = -1（常见做法）',
        recommended: true,
        tradeoff: '常用于把处理前一期作为基准；仍应以你的实证设定为准。',
      },
      {
        id: '0',
        label: '参考期 = 0',
        tradeoff: '适用于你的模型明确把当期作为基准的设定。',
      },
    ],
  }
}

function sourceQuestion(context: IntentGrillContext, semantic: FigureSemanticContract): IntentGrillQuestion {
  const options: IntentGrillOption[] = []
  const renderOnlyResultTable = requiresRenderOnlyResultTable(semantic)
  const missingResultColumns = renderOnlyResultTable ? missingResultTableColumns(context, semantic) : []
  if (context.hasCurrentData) {
    if (renderOnlyResultTable && missingResultColumns.length) {
      options.push({ id: 'current-data', label: '基于当前数据先得到标准分析结果', recommended: true, tradeoff: `当前表缺 ${missingResultColumns.join(', ')}；VIB 会等待分析结果，不会在绘图代码里临时估计。` })
    } else {
      options.push({ id: 'current-data', label: renderOnlyResultTable ? '使用当前已挂载结果表' : '使用当前已挂载数据', recommended: true, tradeoff: renderOnlyResultTable ? '当前表已经具备可直接渲染的结果列。' : '直接基于真实数据执行，最适合正式科研图。' })
    }
    options.push({ id: 'synthetic', label: '改用模拟 / 预设数据', tradeoff: '适合演示和测试，但不能冒充真实研究结果。' })
  } else {
    options.push({ id: 'current-data', label: '提供 CSV / XLSX 数据', recommended: true, tradeoff: '正式科研任务更可靠；挂载后继续当前意图即可。' })
    options.push({ id: 'synthetic', label: '使用模拟 / 预设数据', tradeoff: '可以立即测试流程，但数据会明确标记为 synthetic。' })
  }
  if (context.hasRecentAnalysis) {
    options.push({ id: 'analysis-artifact', label: '使用最近分析结果', tradeoff: '只适合图型确实应该消费分析产物的情况，不会重新估计。' })
  }
  return {
    id: 'data-source',
    prompt: '这张图的数据从哪里来？',
    reason: 'VIB 不应该在没有授权时擅自造数据，也不能把缺失数据偷偷替换成硬编码示例。',
    recommendedOptionId: 'current-data',
    options,
  }
}

function formatEffectiveText(session: IntentGrillSession, latestText: string) {
  const parts = [session.rootUserText]
  for (const decision of session.decisions) parts.push(`${decision.gap}=${decision.resolvedValue}`)
  if (latestText && latestText !== session.rootUserText) parts.push(latestText)
  return parts.join('\n')
}

function completenessFor(semantic: FigureSemanticContract, source: IntentGrillDataSource, session?: IntentGrillSession | null) {
  const required: boolean[] = []
  required.push(!semantic.ambiguity?.length && semantic.kind !== 'unknown')
  if (semantic.kind === 'forest') required.push(Boolean(session?.resolvedForestEffectScale || forestEffectScaleFromText(session?.rootUserText || '')))
  if (semantic.kind === 'event-study') required.push(Boolean(session?.resolvedEventReferencePeriod || eventReferencePeriodFromText(session?.rootUserText || '')))
  if (semantic.requiresData) required.push(source !== 'none')
  if (!required.length) return 1
  return required.filter(Boolean).length / required.length
}

export function createIntentResolutionSnapshot(assessment: IntentGrillAssessment): IntentResolutionSnapshot | undefined {
  if (assessment.status !== 'ready' || !assessment.session?.decisions.length) return undefined
  return {
    version: 'vib-intent-resolution/v0.1',
    method: 'semantic-gap-grill',
    completeness: assessment.completeness,
    decisions: assessment.session.decisions.map((decision) => ({ gap: decision.gap, resolvedValue: decision.resolvedValue })),
  }
}

export function formatIntentGrillQuestion(question: IntentGrillQuestion) {
  const optionLines = question.options.map((option, index) => {
    const marker = option.recommended ? '（推荐）' : ''
    return `${index + 1}. ${option.label}${marker} — ${option.tradeoff}`
  })
  return `${question.prompt}\n${optionLines.join('\n')}\n\n为什么要问：${question.reason}`
}

export function assessIntentGrill(input: {
  userText: string
  session?: IntentGrillSession | null
  context: IntentGrillContext
}): IntentGrillAssessment {
  const { userText, context } = input
  if (input.session && /(算了|取消|不用了|不做了|先不做)/.test(compact(userText))) {
    const semantic = semanticWithResolvedKind(inferFigureSemanticContract(input.session.rootUserText), input.session.resolvedKind)
    return {
      status: 'cancelled',
      completeness: completenessFor(semantic, 'none', input.session),
      effectiveText: formatEffectiveText(input.session, userText),
      semantic,
      source: 'none',
      session: null,
    }
  }

  if (!context.generationRequested && !input.session) {
    const semantic = inferFigureSemanticContract(userText)
    return { status: 'not-applicable', completeness: 1, effectiveText: userText, semantic, source: 'none', session: null }
  }

  const session: IntentGrillSession = input.session
    ? { ...input.session, decisions: [...input.session.decisions] }
    : { version: 'vib-intent-grill/v0.1', rootUserText: userText, decisions: [] }

  if (session.awaiting === 'figure-kind') {
    const resolvedKind = resolveKindAnswer(userText)
    if (resolvedKind) {
      session.resolvedKind = resolvedKind
      session.decisions.push({ gap: 'figure-kind', answer: userText, resolvedValue: resolvedKind })
      session.awaiting = undefined
    }
  } else if (session.awaiting === 'forest-effect-scale') {
    const resolvedScale = resolveForestEffectScaleAnswer(userText)
    if (resolvedScale) {
      session.resolvedForestEffectScale = resolvedScale
      session.decisions.push({ gap: 'forest-effect-scale', answer: userText, resolvedValue: resolvedScale })
      session.awaiting = undefined
    }
  } else if (session.awaiting === 'event-reference-period') {
    const resolvedPeriod = resolveEventReferencePeriodAnswer(userText)
    if (resolvedPeriod) {
      session.resolvedEventReferencePeriod = resolvedPeriod
      session.decisions.push({ gap: 'event-reference-period', answer: userText, resolvedValue: resolvedPeriod })
      session.awaiting = undefined
    }
  } else if (session.awaiting === 'data-source') {
    const resolvedSource = resolveSourceAnswer(userText, context.hasCurrentData, context.hasRecentAnalysis)
    if (resolvedSource) {
      session.resolvedSource = resolvedSource
      session.decisions.push({ gap: 'data-source', answer: userText, resolvedValue: resolvedSource })
      session.awaiting = undefined
    }
  }

  const effectiveText = formatEffectiveText(session, userText)
  const semantic = semanticWithResolvedKind(inferFigureSemanticContract(session.rootUserText), session.resolvedKind)
  // Source detection must only inspect actual user prose. Internal decision lines such as
  // `event-reference-period=-1` are contract metadata, not inline data supplied by the user.
  const sourceProbeText = session.rootUserText === userText ? userText : `${session.rootUserText}\n${userText}`
  const source = detectSource(sourceProbeText, context, session)

  if (semantic.ambiguity?.length && !session.resolvedKind) {
    session.awaiting = 'figure-kind'
    const question = kindQuestion()
    return {
      status: 'needs-clarification',
      completeness: completenessFor(semantic, source, session),
      effectiveText,
      semantic,
      source,
      session,
      question,
    }
  }

  const forestScale = session.resolvedForestEffectScale || forestEffectScaleFromText(effectiveText)
  if (semantic.kind === 'forest' && !forestScale) {
    session.awaiting = 'forest-effect-scale'
    const question = forestEffectScaleQuestion()
    return {
      status: 'needs-clarification',
      completeness: completenessFor(semantic, source, session),
      effectiveText,
      semantic,
      source,
      session,
      question,
    }
  }
  if (semantic.kind === 'forest' && forestScale) session.resolvedForestEffectScale = forestScale

  const eventReferencePeriod = session.resolvedEventReferencePeriod || eventReferencePeriodFromText(effectiveText)
  if (semantic.kind === 'event-study' && !eventReferencePeriod) {
    session.awaiting = 'event-reference-period'
    const question = eventReferencePeriodQuestion()
    return {
      status: 'needs-clarification',
      completeness: completenessFor(semantic, source, session),
      effectiveText,
      semantic,
      source,
      session,
      question,
    }
  }
  if (semantic.kind === 'event-study' && eventReferencePeriod) session.resolvedEventReferencePeriod = eventReferencePeriod

  if (semantic.requiresData && source === 'none') {
    session.awaiting = 'data-source'
    const question = sourceQuestion(context, semantic)
    return {
      status: 'needs-clarification',
      completeness: completenessFor(semantic, source, session),
      effectiveText,
      semantic,
      source,
      session,
      question,
    }
  }

  if (semantic.requiresData && source === 'current-data' && context.hasCurrentData && requiresRenderOnlyResultTable(semantic)) {
    const missingColumns = missingResultTableColumns(context, semantic)
    if (missingColumns.length) {
      session.awaiting = undefined
      session.resolvedSource = 'current-data'
      session.awaitingResultArtifact = true
      return {
        status: 'needs-input',
        completeness: completenessFor(semantic, source, session),
        effectiveText,
        semantic,
        source,
        session,
        requirement: {
          id: 'prepare-analysis-result',
          action: 'prepare-analysis-result',
          missingColumns,
          prompt: `图意已经锁定，但当前挂载表不是可直接渲染的标准结果表；还缺 ${missingColumns.join(', ')}。请先运行相应分析，或挂载包含这些列的结果表。`,
          reason: '这类图采用 render-only FigureSpec。VIB 不允许在 figure.py / figure.R 里临时 groupby、求标准误或重新估计；分析结果准备好后再继续出图。',
        },
      }
    }
  }

  if (semantic.requiresData && source === 'current-data' && !context.hasCurrentData) {
    session.awaiting = undefined
    session.resolvedSource = 'current-data'
    return {
      status: 'needs-input',
      completeness: completenessFor(semantic, source, session),
      effectiveText,
      semantic,
      source,
      session,
      requirement: {
        id: 'attach-data',
        action: 'attach-data',
        prompt: '意图已经锁定为使用真实数据。请先挂载 CSV / XLSX；挂载后说“继续”即可沿用刚才的图型，不会重新规划。',
        reason: '这是执行资源未就绪，不是语义歧义，所以 VIB 不再继续追问图意。',
      },
    }
  }

  session.awaiting = undefined
  session.awaitingResultArtifact = false
  session.resolvedSource = source
  return {
    status: 'ready',
    completeness: completenessFor(semantic, source, session),
    effectiveText,
    semantic,
    source,
    session,
  }
}
