import { DESCRIPTIVE_RESULT_COLUMNS, ESTIMATE_RESULT_COLUMNS } from './analysisArtifacts'
import type { FigureSemanticContract, FigureSemanticKind } from './semanticContract'

export type FigureSpecKind = FigureSemanticKind | 'coefficient' | 'event-study'
export type FigureSpecSource = 'current-data' | 'synthetic' | 'analysis-artifact' | 'self-contained' | 'unknown'
export type FigureTitlePolicy = 'forbid' | 'allow-explicit'
export type FigureEffectScale = 'difference' | 'ratio'
export type FigureRenderMode = 'render-only' | 'compute-and-render'

export type FigureSpec = {
  version: 'vib-figure-spec/v0.1'
  kind: FigureSpecKind
  source: FigureSpecSource
  titlePolicy: FigureTitlePolicy
  requiredColumns?: string[]
  uncertainty?: {
    kind: 'confidence-interval' | 'standard-deviation'
    required: boolean
    axis?: 'x' | 'y'
  }
  referenceLine?: {
    axis: 'x' | 'y'
    value: number
    required: boolean
  }
  referencePeriod?: string
  effectScale?: FigureEffectScale
  renderMode?: FigureRenderMode
  evidence: string[]
}

export type FigureSpecCodeResult = {
  ok: boolean
  issues: string[]
}

export type FigureSpecNormalization = {
  code: string
  changes: string[]
}

function compact(text: string) {
  return text.replace(/\s+/g, '').toLowerCase()
}

export function hasExplicitFigureTitleRequest(text: string) {
  const value = compact(text)
  if (/(不要|别|无|去掉|删除|取消)(整图|总|图)?标题|标题(不要|别|去掉|删除)/.test(value)) return false
  return /(整图|总|图)?标题(?:设为|设置为|写成|改成|叫|用|是|：|:)|(?:title|suptitle)\s*[:=]/i.test(text)
}

function inferKind(text: string, semantic: FigureSemanticContract): FigureSpecKind {
  const value = compact(text)
  if (/(事件研究|eventstudy|动态效应|平行趋势)/i.test(value)) return 'event-study'
  if (/(系数图|coefficientplot|coefplot|回归系数图)/i.test(value)) return 'coefficient'
  return semantic.kind
}

function parseReferencePeriod(text: string) {
  const match = text.match(/(?:event-reference-period\s*=|参考期|基准期|reference\s*period|ref(?:erence)?\s*period)[^\d-]{0,10}(-?\d+(?:\.\d+)?)/i)
  return match?.[1]
}

function inferForestEffectScale(text: string): FigureEffectScale | undefined {
  const value = compact(text)
  if (/forest-effect-scale=ratio|比值尺度|比率尺度|优势比|比值比|oddsratio|hazardratio|riskratio|relativerisk|rateratio|\bor\b|\bhr\b|\brr\b/i.test(text)) return 'ratio'
  if (/forest-effect-scale=difference|差值尺度|系数尺度|回归系数|coefficient|beta|均值差|meandifference|standardizedmeandifference|\bmd\b|\bsmd\b/i.test(value)) return 'difference'
  return undefined
}

export function compileFigureSpec(input: {
  userText: string
  semantic: FigureSemanticContract
  source?: FigureSpecSource
}): FigureSpec {
  const kind = inferKind(input.userText, input.semantic)
  const source = input.source || 'unknown'
  const titlePolicy: FigureTitlePolicy = hasExplicitFigureTitleRequest(input.userText) ? 'allow-explicit' : 'forbid'
  const evidence = [...input.semantic.evidence]

  if (kind === 'descriptive-summary') {
    return {
      version: 'vib-figure-spec/v0.1',
      kind,
      source,
      titlePolicy,
      requiredColumns: [...DESCRIPTIVE_RESULT_COLUMNS],
      uncertainty: { kind: 'standard-deviation', required: true, axis: 'x' },
      renderMode: 'render-only',
      evidence: [...evidence, 'canonical-descriptive-statistics', 'mean-plus-minus-sd', 'render-only'],
    }
  }

  if (kind === 'coefficient') {
    return {
      version: 'vib-figure-spec/v0.1',
      kind,
      source,
      titlePolicy,
      requiredColumns: [...ESTIMATE_RESULT_COLUMNS],
      uncertainty: { kind: 'confidence-interval', required: true, axis: 'x' },
      referenceLine: { axis: 'x', value: 0, required: true },
      effectScale: 'difference',
      renderMode: 'render-only',
      evidence: [...evidence, 'analysis-estimate-with-ci', 'difference-null-0', 'render-only'],
    }
  }

  if (kind === 'forest') {
    const effectScale = inferForestEffectScale(input.userText)
    return {
      version: 'vib-figure-spec/v0.1',
      kind,
      source,
      titlePolicy,
      requiredColumns: [...ESTIMATE_RESULT_COLUMNS],
      uncertainty: { kind: 'confidence-interval', required: true, axis: 'x' },
      ...(effectScale ? { effectScale, referenceLine: { axis: 'x' as const, value: effectScale === 'ratio' ? 1 : 0, required: true } } : {}),
      renderMode: 'render-only',
      evidence: [...evidence, 'analysis-estimate-with-ci', effectScale ? `${effectScale}-scale` : 'forest-effect-scale-unresolved', 'render-only'],
    }
  }

  if (kind === 'fixed-effect-trend') {
    return {
      version: 'vib-figure-spec/v0.1',
      kind,
      source,
      titlePolicy,
      requiredColumns: [...ESTIMATE_RESULT_COLUMNS],
      uncertainty: { kind: 'confidence-interval', required: true, axis: 'y' },
      referenceLine: { axis: 'y', value: 0, required: true },
      renderMode: 'render-only',
      evidence: [...evidence, 'fixed-effect-coefficient-path', 'year-term-series', 'render-only'],
    }
  }

  if (kind === 'event-study') {
    const referencePeriod = parseReferencePeriod(input.userText)
    return {
      version: 'vib-figure-spec/v0.1',
      kind,
      source,
      titlePolicy,
      requiredColumns: [...ESTIMATE_RESULT_COLUMNS],
      uncertainty: { kind: 'confidence-interval', required: true, axis: 'y' },
      referenceLine: { axis: 'y', value: 0, required: true },
      ...(referencePeriod ? { referencePeriod } : {}),
      renderMode: 'render-only',
      evidence: [...evidence, 'event-study-coefficient-path', 'render-only'],
    }
  }

  return {
    version: 'vib-figure-spec/v0.1',
    kind,
    source,
    titlePolicy,
    evidence,
  }
}

function codeHasTotalTitle(backend: 'r' | 'python', code: string) {
  if (backend === 'python') {
    return /\.(?:set_title|suptitle)\s*\(|\bplt\.(?:title|suptitle)\s*\(/i.test(code)
  }
  return /\bggtitle\s*\(|\blabs\s*\([\s\S]{0,500}?\btitle\s*=|\b(?:plot|hist|barplot|boxplot)\s*\([\s\S]{0,600}?\bmain\s*=/i.test(code)
}

function codeReadsAnalysis(code: string) {
  return /VIB_ANALYSIS_(?:CSV|TEXT|JSON|DIR)/.test(code)
}

function codeReadsRawData(code: string) {
  return /VIB_DATA_PATH/.test(code)
}

function codeMentionsRequiredColumns(code: string, columns: string[]) {
  return columns.every((column) => new RegExp(`['\"]${column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['\"]`, 'i').test(code))
}

function codeHasConfidenceInterval(backend: 'r' | 'python', code: string, axis?: 'x' | 'y') {
  if (backend === 'python') {
    if (axis === 'x') return /\berrorbar\s*\([^\n]*\bxerr\s*=|\bxerr\s*=/i.test(code)
    if (axis === 'y') return /\berrorbar\s*\([^\n]*\byerr\s*=|\byerr\s*=|\bfill_between\s*\(/i.test(code)
    return /\berrorbar\s*\(|\bfill_between(?:x)?\s*\(|\bxerr\s*=|\byerr\s*=/i.test(code)
  }
  if (axis === 'x') return /\bgeom_errorbarh\s*\(|\bgeom_segment\s*\([^)]*\bxend\s*=|\barrows\s*\(/i.test(code)
  if (axis === 'y') return /\bgeom_(?:errorbar|linerange|pointrange|ribbon)\s*\(|\bgeom_segment\s*\([^)]*\byend\s*=|\barrows\s*\(/i.test(code)
  return /\bgeom_(?:errorbarh?|linerange|pointrange|ribbon)\s*\(|\barrows\s*\(/i.test(code)
}

function codeHasReferenceLine(backend: 'r' | 'python', code: string, axis: 'x' | 'y', value: number) {
  const escaped = String(value).replace('.', '\\.')
  if (backend === 'python') {
    const method = axis === 'x' ? 'axvline' : 'axhline'
    const keyword = axis === 'x' ? 'x' : 'y'
    return new RegExp(`\\.${method}\\s*\\(\\s*(?:${keyword}\\s*=\\s*)?${escaped}(?:\\s*[,)]|\\s*$)`, 'i').test(code)
  }
  const geom = axis === 'x' ? 'geom_vline' : 'geom_hline'
  const intercept = axis === 'x' ? 'xintercept' : 'yintercept'
  const baseArg = axis === 'x' ? 'v' : 'h'
  return new RegExp(`\\b${geom}\\s*\\([^)]*${intercept}\\s*=\\s*${escaped}`, 'i').test(code)
    || new RegExp(`\\babline\\s*\\([^)]*\\b${baseArg}\\s*=\\s*${escaped}`, 'i').test(code)
}

function codeHasHeatmapComputation(backend: 'r' | 'python', code: string) {
  if (backend === 'python') return /\b(?:imshow|matshow|pcolor|pcolormesh)\s*\(|\b(?:sns|seaborn)\.heatmap\s*\(/i.test(code)
  return /\bheatmap\s*\(|\bgeom_tile\s*\(|\bimage\s*\(/i.test(code)
}

function codeHasForbiddenRenderOnlyComputation(backend: 'r' | 'python', code: string) {
  if (backend === 'python') {
    return /\b(?:statsmodels|sklearn|scipy\.stats)\b|\b(?:OLS|GLM|Logit|Probit)\s*\(|\.fit\s*\(|\.groupby\s*\(|\.agg\s*\(|\.(?:mean|std|sem|var|cov|corr)\s*\(|\b(?:polyfit|linregress|ttest_\w*|bootstrap)\s*\(/i.test(code)
  }
  return /\b(?:lm|glm|feols|feglm|felm|lmer|glmer|coxph|t\.test|wilcox\.test|cor\.test|hclust|aggregate)\s*\(|\bgroup_by\s*\(|\bsummar(?:ise|ize)\s*\(|\bacross\s*\([^)]*\b(?:mean|sd|var|cor)\b/i.test(code)
}

function codeHasExpectedRenderer(backend: 'r' | 'python', kind: FigureSpecKind, code: string) {
  if (backend === 'python') {
    if (kind === 'scatter') return /\.scatter\s*\(|\b(?:sns|seaborn)\.scatterplot\s*\(|\.plot\s*\([^\n]*['\"]o['\"]/i.test(code)
    if (kind === 'line') return /\.plot\s*\(|\.errorbar\s*\(|\b(?:sns|seaborn)\.lineplot\s*\(/i.test(code)
    if (kind === 'bar') return /\.(?:bar|barh)\s*\(|\b(?:sns|seaborn)\.barplot\s*\(/i.test(code)
    if (kind === 'boxplot') return /\.(?:boxplot|bxp)\s*\(|\b(?:sns|seaborn)\.boxplot\s*\(/i.test(code)
    if (kind === 'violin') return /\.violinplot\s*\(|\b(?:sns|seaborn)\.violinplot\s*\(/i.test(code)
    return true
  }
  if (kind === 'scatter') return /\bgeom_(?:point|jitter)\s*\(|\bplot\s*\(/i.test(code)
  if (kind === 'line') return /\bgeom_(?:line|path)\s*\(|\blines\s*\(|\bplot\s*\(/i.test(code)
  if (kind === 'bar') return /\bgeom_(?:bar|col)\s*\(|\bbarplot\s*\(/i.test(code)
  if (kind === 'boxplot') return /\bgeom_boxplot\s*\(|\bboxplot\s*\(/i.test(code)
  if (kind === 'violin') return /\bgeom_violin\s*\(/i.test(code)
  return true
}

export function validateFigureSpecCode(input: {
  backend: 'r' | 'python'
  code: string
  spec: FigureSpec
}): FigureSpecCodeResult {
  const { backend, code, spec } = input
  const issues: string[] = []

  if (spec.titlePolicy === 'forbid' && codeHasTotalTitle(backend, code)) {
    issues.push('FigureSpec 禁止未授权的整图/总标题，但代码包含 title/suptitle/main')
  }

  if (spec.source === 'analysis-artifact') {
    if (!codeReadsAnalysis(code)) issues.push('FigureSpec 要求直接消费 analysis artifact，但代码没有读取 VIB_ANALYSIS_*')
    if (codeReadsRawData(code)) issues.push('FigureSpec 要求 artifact-only 出图，但代码又读取了 VIB_DATA_PATH')
  }

  if (spec.source === 'current-data' || spec.source === 'synthetic') {
    if (!codeReadsRawData(code)) issues.push('FigureSpec 要求读取当前/模拟数据 artifact，但代码没有读取 VIB_DATA_PATH')
    if (codeReadsAnalysis(code)) issues.push('FigureSpec 指定当前/模拟数据出图，禁止混入 VIB_ANALYSIS_* 旧分析 artifact')
  }

  if (spec.source === 'self-contained' && (codeReadsRawData(code) || codeReadsAnalysis(code))) {
    issues.push('FigureSpec 指定 self-contained，但代码仍读取外部 data/analysis artifact')
  }

  if (spec.requiredColumns?.length && ['analysis-artifact', 'current-data', 'synthetic'].includes(spec.source) && !codeMentionsRequiredColumns(code, spec.requiredColumns)) {
    issues.push(`FigureSpec 要求结果表列 ${spec.requiredColumns.join(', ')}，代码没有显式核对/读取完整列集合`)
  }

  if (spec.renderMode === 'render-only' && codeHasForbiddenRenderOnlyComputation(backend, code)) {
    issues.push('FigureSpec 要求 render-only，但绘图代码包含分组统计、重新估计或统计计算')
  }

  if (spec.uncertainty?.required && !codeHasConfidenceInterval(backend, code, spec.uncertainty.axis)) {
    const axisNote = spec.uncertainty.axis ? `，且区间必须沿 ${spec.uncertainty.axis} 轴表达` : ''
    const label = spec.uncertainty.kind === 'standard-deviation' ? '标准差/不确定性' : '置信区间/不确定性'
    issues.push(`FigureSpec 要求显示${label}${axisNote}，但代码没有发现匹配的区间 renderer`)
  }

  if (spec.referenceLine?.required && !codeHasReferenceLine(backend, code, spec.referenceLine.axis, spec.referenceLine.value)) {
    issues.push(`FigureSpec 要求 ${spec.referenceLine.axis}= ${spec.referenceLine.value} 参考线，但代码没有发现对应参考线`)
  }

  if (spec.kind === 'heatmap' && !codeHasHeatmapComputation(backend, code)) {
    issues.push('FigureSpec 指定 heatmap，但代码没有发现 heatmap/imshow/geom_tile 等矩阵映射')
  }

  if (['scatter', 'line', 'bar', 'boxplot', 'violin'].includes(spec.kind) && !codeHasExpectedRenderer(backend, spec.kind, code)) {
    issues.push(`FigureSpec 指定 ${spec.kind}，但代码没有发现对应的绘图 renderer`)
  }

  return { ok: issues.length === 0, issues }
}

export function normalizeFigureCodeToSpec(input: {
  backend: 'r' | 'python'
  code: string
  spec: FigureSpec
}): FigureSpecNormalization {
  if (input.spec.titlePolicy !== 'forbid' || input.backend !== 'python') return { code: input.code, changes: [] }

  const lines = input.code.split(/\r?\n/)
  const kept: string[] = []
  let removed = 0
  for (const line of lines) {
    const forbidden = /^\s*(?:[A-Za-z_]\w*(?:\[[^\]]+\])?|plt|fig|figure)\.(?:set_title|title|suptitle)\s*\(/i.test(line)
    if (forbidden) {
      removed += 1
      continue
    }
    kept.push(line)
  }
  return {
    code: kept.join('\n'),
    changes: removed ? [`移除 ${removed} 处未获用户授权的整图/总标题`] : [],
  }
}
