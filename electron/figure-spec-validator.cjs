const FIGURE_KINDS = new Set([
  'dendrogram', 'hierarchy-tree', 'scatter', 'line', 'bar', 'heatmap', 'boxplot', 'violin',
  'forest', 'coefficient', 'event-study', 'fixed-effect-trend', 'descriptive-summary', 'unknown',
])
const FIGURE_SOURCES = new Set(['current-data', 'synthetic', 'analysis-artifact', 'self-contained', 'unknown'])

function normalizeFigureSpec(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  if (!FIGURE_KINDS.has(String(raw.kind)) || !FIGURE_SOURCES.has(String(raw.source))) return undefined
  return {
    version: 'vib-figure-spec/v0.1',
    kind: String(raw.kind),
    source: String(raw.source),
    titlePolicy: String(raw.titlePolicy) === 'allow-explicit' ? 'allow-explicit' : 'forbid',
    ...(Array.isArray(raw.requiredColumns)
      ? { requiredColumns: raw.requiredColumns.slice(0, 24).map((item) => String(item).slice(0, 120)) }
      : {}),
    ...(['confidence-interval', 'standard-deviation'].includes(String(raw.uncertainty?.kind))
      ? { uncertainty: { kind: String(raw.uncertainty.kind), required: Boolean(raw.uncertainty.required), ...(['x', 'y'].includes(String(raw.uncertainty.axis)) ? { axis: String(raw.uncertainty.axis) } : {}) } }
      : {}),
    ...(raw.referenceLine && ['x', 'y'].includes(String(raw.referenceLine.axis)) && Number.isFinite(Number(raw.referenceLine.value))
      ? { referenceLine: { axis: String(raw.referenceLine.axis), value: Number(raw.referenceLine.value), required: Boolean(raw.referenceLine.required) } }
      : {}),
    ...(typeof raw.referencePeriod === 'string' && raw.referencePeriod.trim()
      ? { referencePeriod: raw.referencePeriod.trim().slice(0, 80) }
      : {}),
    ...(['difference', 'ratio'].includes(String(raw.effectScale)) ? { effectScale: String(raw.effectScale) } : {}),
    ...(['render-only', 'compute-and-render'].includes(String(raw.renderMode)) ? { renderMode: String(raw.renderMode) } : {}),
    evidence: Array.isArray(raw.evidence) ? raw.evidence.slice(0, 16).map((item) => String(item).slice(0, 120)) : [],
  }
}

function codeHasTotalTitle(backend, code) {
  if (backend === 'python') return /\.(?:set_title|suptitle)\s*\(|\bplt\.(?:title|suptitle)\s*\(/i.test(code)
  return /\bggtitle\s*\(|\blabs\s*\([\s\S]{0,500}?\btitle\s*=|\b(?:plot|hist|barplot|boxplot)\s*\([\s\S]{0,600}?\bmain\s*=/i.test(code)
}

function codeReadsAnalysis(code) {
  return /VIB_ANALYSIS_(?:CSV|TEXT|JSON|DIR)/.test(code)
}

function codeReadsRawData(code) {
  return /VIB_DATA_PATH/.test(code)
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function codeMentionsRequiredColumns(code, columns) {
  return columns.every((column) => new RegExp(`['\"]${escapeRegex(column)}['\"]`, 'i').test(code))
}

function codeHasConfidenceInterval(backend, code, axis) {
  if (backend === 'python') {
    if (axis === 'x') return /\berrorbar\s*\([^\n]*\bxerr\s*=|\bxerr\s*=/i.test(code)
    if (axis === 'y') return /\berrorbar\s*\([^\n]*\byerr\s*=|\byerr\s*=|\bfill_between\s*\(/i.test(code)
    return /\berrorbar\s*\(|\bfill_between(?:x)?\s*\(|\bxerr\s*=|\byerr\s*=/i.test(code)
  }
  if (axis === 'x') return /\bgeom_errorbarh\s*\(|\bgeom_segment\s*\([^)]*\bxend\s*=|\barrows\s*\(/i.test(code)
  if (axis === 'y') return /\bgeom_(?:errorbar|linerange|pointrange|ribbon)\s*\(|\bgeom_segment\s*\([^)]*\byend\s*=|\barrows\s*\(/i.test(code)
  return /\bgeom_(?:errorbarh?|linerange|pointrange|ribbon)\s*\(|\barrows\s*\(/i.test(code)
}

function codeHasReferenceLine(backend, code, axis, value) {
  const escaped = escapeRegex(String(value))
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

function codeHasHeatmapComputation(backend, code) {
  if (backend === 'python') return /\b(?:imshow|matshow|pcolor|pcolormesh)\s*\(|\b(?:sns|seaborn)\.heatmap\s*\(/i.test(code)
  return /\bheatmap\s*\(|\bgeom_tile\s*\(|\bimage\s*\(/i.test(code)
}

function codeHasForbiddenRenderOnlyComputation(backend, code) {
  if (backend === 'python') {
    return /\b(?:statsmodels|sklearn|scipy\.stats)\b|\b(?:OLS|GLM|Logit|Probit)\s*\(|\.fit\s*\(|\.groupby\s*\(|\.agg\s*\(|\.(?:mean|std|sem|var|cov|corr)\s*\(|\b(?:polyfit|linregress|ttest_\w*|bootstrap)\s*\(/i.test(code)
  }
  return /\b(?:lm|glm|feols|feglm|felm|lmer|glmer|coxph|t\.test|wilcox\.test|cor\.test|hclust|aggregate)\s*\(|\bgroup_by\s*\(|\bsummar(?:ise|ize)\s*\(|\bacross\s*\([^)]*\b(?:mean|sd|var|cor)\b/i.test(code)
}

function codeHasExpectedRenderer(backend, kind, code) {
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

function validateFigurePayloadAgainstSpec({ spec, hasDataPath, analysisArtifactCount }) {
  const issues = []
  if (!spec) return { ok: true, issues }
  const hasAnalysis = Number(analysisArtifactCount || 0) > 0
  if (spec.source === 'analysis-artifact' && !hasAnalysis) issues.push('FigureSpec 要求 analysis artifact，但执行请求没有携带分析产物')
  if ((spec.source === 'current-data' || spec.source === 'synthetic') && !hasDataPath) issues.push('FigureSpec 要求 data artifact，但执行请求没有携带数据文件')
  if (spec.source === 'self-contained' && (hasDataPath || hasAnalysis)) issues.push('FigureSpec 指定 self-contained，但执行请求仍携带外部 data/analysis artifact')
  return { ok: issues.length === 0, issues }
}

function normalizeReferenceToken(value) {
  return String(value ?? '').trim().replace(/[−–—]/g, '-').replace(/\s+/g, '')
}

function svgTextTokens(svgContent) {
  const tokens = []
  const source = String(svgContent || '')
  const pattern = /<text\b[^>]*>([\s\S]*?)<\/text>/gi
  let match
  while ((match = pattern.exec(source))) {
    const text = match[1]
      .replace(/<[^>]+>/g, '')
      .replace(/&minus;/g, '-')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
    if (text.trim()) tokens.push(text.trim())
  }
  return tokens
}

function svgRendersReferencePeriod(svgContent, referencePeriod) {
  const wanted = normalizeReferenceToken(referencePeriod)
  return svgTextTokens(svgContent).some((token) => {
    const value = normalizeReferenceToken(token).toLowerCase()
    return value === wanted
      || value.includes(`参考期${wanted}`)
      || value.includes(`基准期${wanted}`)
      || value.includes(`referenceperiod${wanted}`)
  })
}

function findReferenceRow(columns, rows, referencePeriod) {
  const wanted = normalizeReferenceToken(referencePeriod)
  const normalizedColumns = (columns || []).map((item) => String(item).trim().toLowerCase())
  const candidateIndexes = normalizedColumns
    .map((name, index) => (/^(?:term|event_?time|relative_?time|period|time|lead|lag)$/.test(name) ? index : -1))
    .filter((index) => index >= 0)
  if (!candidateIndexes.length) return undefined
  return (rows || []).find((row) => candidateIndexes.some((index) => {
    const value = normalizeReferenceToken(row?.[index])
    return value === wanted || value.endsWith(`:${wanted}`) || value.endsWith(`=${wanted}`)
  }))
}

function artifactHasReferencePeriod(columns, rows, referencePeriod) {
  return Boolean(findReferenceRow(columns, rows, referencePeriod))
}

function referenceRowIsNormalized(columns, row) {
  if (!row) return false
  const normalizedColumns = (columns || []).map((item) => String(item).trim().toLowerCase())
  const indexes = ['estimate', 'ci_low', 'ci_high'].map((name) => normalizedColumns.indexOf(name))
  if (indexes.some((index) => index < 0)) return false
  return indexes.every((index) => Math.abs(Number(row[index])) <= 1e-9)
}

function validateFigurePostconditions({ spec, analysisCsvColumns, analysisRows, dataColumns, dataRows, svgContent }) {
  const issues = []
  if (!spec) return { ok: true, issues }
  const analysisColumns = Array.isArray(analysisCsvColumns) ? analysisCsvColumns.map((item) => String(item).trim()) : []
  const upstreamDataColumns = Array.isArray(dataColumns) ? dataColumns.map((item) => String(item).trim()) : []
  if (spec.requiredColumns?.length) {
    const columns = spec.source === 'analysis-artifact' ? analysisColumns : upstreamDataColumns
    const sourceLabel = spec.source === 'analysis-artifact' ? '分析表' : '数据结果表'
    if (['analysis-artifact', 'current-data', 'synthetic'].includes(spec.source)) {
      const missing = spec.requiredColumns.filter((column) => !columns.includes(column))
      if (missing.length) issues.push(`FigureSpec 运行时${sourceLabel}缺少必需列：${missing.join(', ')}`)
    }
  }
  if (spec.referencePeriod) {
    const renderedHasReference = svgRendersReferencePeriod(svgContent, spec.referencePeriod)
    if (spec.source === 'analysis-artifact') {
      const rows = Array.isArray(analysisRows) ? analysisRows : []
      const referenceRow = findReferenceRow(analysisColumns, rows, spec.referencePeriod)
      if (!referenceRow) issues.push(`FigureSpec 参考期 ${spec.referencePeriod} 未在 analysis artifact 的事件期字段中找到`)
      else if (spec.kind === 'event-study' && !referenceRowIsNormalized(analysisColumns, referenceRow)) issues.push(`FigureSpec 事件研究参考期 ${spec.referencePeriod} 必须在上游结果表中显式归一化为 estimate=ci_low=ci_high=0`)
    } else if (spec.source === 'current-data' || spec.source === 'synthetic') {
      const rows = Array.isArray(dataRows) ? dataRows : []
      const referenceRow = findReferenceRow(upstreamDataColumns, rows, spec.referencePeriod)
      if (!referenceRow) issues.push(`FigureSpec 参考期 ${spec.referencePeriod} 未在 data artifact 的事件期字段中找到`)
      else if (spec.kind === 'event-study' && !referenceRowIsNormalized(upstreamDataColumns, referenceRow)) issues.push(`FigureSpec 事件研究参考期 ${spec.referencePeriod} 必须在上游结果表中显式归一化为 estimate=ci_low=ci_high=0`)
    }
    if (!renderedHasReference) issues.push(`FigureSpec 参考期 ${spec.referencePeriod} 未在最终 SVG 文本中呈现`)
  }
  return { ok: issues.length === 0, issues }
}

function validateFigureCodeAgainstSpec({ backend, code, spec }) {
  const issues = []
  if (!spec) return { ok: true, issues }

  if (spec.titlePolicy === 'forbid' && codeHasTotalTitle(backend, code)) {
    issues.push('FigureSpec 禁止未授权的整图/总标题')
  }
  if (spec.source === 'analysis-artifact') {
    if (!codeReadsAnalysis(code)) issues.push('FigureSpec 要求读取 VIB_ANALYSIS_*')
    if (codeReadsRawData(code)) issues.push('FigureSpec 要求 artifact-only，禁止读取 VIB_DATA_PATH')
  }
  if (spec.source === 'current-data' || spec.source === 'synthetic') {
    if (!codeReadsRawData(code)) issues.push('FigureSpec 要求读取 VIB_DATA_PATH')
    if (codeReadsAnalysis(code)) issues.push('FigureSpec 指定当前/模拟数据出图，禁止读取 VIB_ANALYSIS_*')
  }
  if (spec.source === 'self-contained' && (codeReadsRawData(code) || codeReadsAnalysis(code))) {
    issues.push('FigureSpec 指定 self-contained，禁止读取外部 data/analysis artifact')
  }
  if (spec.requiredColumns?.length && ['analysis-artifact', 'current-data', 'synthetic'].includes(spec.source) && !codeMentionsRequiredColumns(code, spec.requiredColumns)) {
    issues.push(`FigureSpec 缺少必需结果表列映射：${spec.requiredColumns.join(', ')}`)
  }
  if (spec.renderMode === 'render-only' && codeHasForbiddenRenderOnlyComputation(backend, code)) {
    issues.push('FigureSpec 要求 render-only，但绘图代码包含分组统计、重新估计或统计计算')
  }
  if (spec.uncertainty?.required && !codeHasConfidenceInterval(backend, code, spec.uncertainty.axis)) {
    const axisNote = spec.uncertainty.axis ? `，且区间必须沿 ${spec.uncertainty.axis} 轴表达` : ''
    const label = spec.uncertainty.kind === 'standard-deviation' ? '标准差/不确定性' : '置信区间/不确定性'
    issues.push(`FigureSpec 要求显示${label}${axisNote}`)
  }
  if (spec.referenceLine?.required && !codeHasReferenceLine(backend, code, spec.referenceLine.axis, spec.referenceLine.value)) {
    issues.push(`FigureSpec 缺少 ${spec.referenceLine.axis}=${spec.referenceLine.value} 参考线`)
  }
  if (spec.kind === 'heatmap' && !codeHasHeatmapComputation(backend, code)) {
    issues.push('FigureSpec 指定 heatmap，但代码没有矩阵热图 renderer')
  }
  if (['scatter', 'line', 'bar', 'boxplot', 'violin'].includes(spec.kind) && !codeHasExpectedRenderer(backend, spec.kind, code)) {
    issues.push(`FigureSpec 指定 ${spec.kind}，但代码没有对应 renderer`)
  }
  return { ok: issues.length === 0, issues }
}

module.exports = {
  normalizeFigureSpec,
  validateFigurePayloadAgainstSpec,
  validateFigureCodeAgainstSpec,
  validateFigurePostconditions,
}
