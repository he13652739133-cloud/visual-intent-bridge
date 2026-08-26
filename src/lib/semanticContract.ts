export type FigureSemanticKind =
  | 'dendrogram'
  | 'hierarchy-tree'
  | 'scatter'
  | 'line'
  | 'bar'
  | 'heatmap'
  | 'boxplot'
  | 'violin'
  | 'forest'
  | 'coefficient'
  | 'event-study'
  | 'fixed-effect-trend'
  | 'descriptive-summary'
  | 'unknown'

export type FigureDataShape = 'numeric-matrix' | 'hierarchy' | 'xy' | 'category-value' | 'tabular' | 'analysis-table' | 'unknown'

export type FigureSemanticContract = {
  version: 'vib-semantic-contract/v0.1'
  kind: FigureSemanticKind
  confidence: number
  requiresData: boolean
  dataShape: FigureDataShape
  requiredComputation?: 'hierarchical-clustering'
  ambiguity?: FigureSemanticKind[]
  evidence: string[]
}

export type FigureCodeContractInput = {
  backend: 'r' | 'python'
  code: string
  inputFormat?: 'csv' | 'xlsx' | string
  semantic: FigureSemanticContract
  requireDataRead?: boolean
}

export type FigureCodeContractResult = {
  ok: boolean
  issues: string[]
}

function compactText(text: string) {
  return text.replace(/\s+/g, '').toLowerCase()
}

export function inferFigureSemanticContract(text: string): FigureSemanticContract {
  const compact = compactText(text)
  const base = {
    version: 'vib-semantic-contract/v0.1' as const,
    confidence: 0.98,
    requiresData: true,
    evidence: [] as string[],
  }

  if (/(层次聚类|聚类树|聚类树状图|dendrogram|hierarchicalclustering)/i.test(compact)) {
    return { ...base, kind: 'dendrogram', dataShape: 'numeric-matrix', requiredComputation: 'hierarchical-clustering', evidence: ['explicit-clustering-tree'] }
  }
  if (/树状图/.test(compact)) {
    return {
      ...base,
      kind: 'dendrogram',
      confidence: 0.78,
      dataShape: 'numeric-matrix',
      requiredComputation: 'hierarchical-clustering',
      ambiguity: ['dendrogram', 'hierarchy-tree'],
      evidence: ['bare-chinese-tree-chart'],
    }
  }
  if (/(组织结构图|层级关系图|关系树|hierarchytree|treediagram)/i.test(compact)) {
    return { ...base, kind: 'hierarchy-tree', dataShape: 'hierarchy', evidence: ['explicit-hierarchy-tree'] }
  }
  if (/(事件研究|eventstudy|动态效应|平行趋势)/i.test(compact)) return { ...base, kind: 'event-study', dataShape: 'analysis-table', evidence: ['event-study'] }
  if (/(?:年份|年度|year).{0,12}(?:固定效应)?系数.{0,12}(?:趋势|图|可视化)|(?:趋势|图|可视化).{0,12}(?:年份|年度|year).{0,10}(?:固定效应)?系数|year.{0,10}fixed.?effect.{0,12}coefficient.{0,10}trend/i.test(compact)) return { ...base, kind: 'fixed-effect-trend', dataShape: 'analysis-table', evidence: ['fixed-effect-trend'] }
  if (/(描述统计图|描述性统计图|描述统计摘要图|descriptivesummary|descriptivestatisticsplot)/i.test(compact)) return { ...base, kind: 'descriptive-summary', dataShape: 'analysis-table', evidence: ['descriptive-summary'] }
  if (/(系数图|coefficientplot|coefplot|回归系数图)/i.test(compact)) return { ...base, kind: 'coefficient', dataShape: 'analysis-table', evidence: ['coefficient'] }
  if (/(散点图|scatter)/i.test(compact)) return { ...base, kind: 'scatter', dataShape: 'xy', evidence: ['scatter'] }
  if (/(折线图|linechart|lineplot|趋势图)/i.test(compact)) return { ...base, kind: 'line', dataShape: 'xy', evidence: ['line'] }
  if (/(柱状图|条形图|barchart|barplot)/i.test(compact)) return { ...base, kind: 'bar', dataShape: 'category-value', evidence: ['bar'] }
  if (/(热图|heatmap)/i.test(compact)) return { ...base, kind: 'heatmap', dataShape: 'numeric-matrix', evidence: ['heatmap'] }
  if (/(箱线图|boxplot)/i.test(compact)) return { ...base, kind: 'boxplot', dataShape: 'tabular', evidence: ['boxplot'] }
  if (/(小提琴图|violin)/i.test(compact)) return { ...base, kind: 'violin', dataShape: 'tabular', evidence: ['violin'] }
  if (/(森林图|forestplot|forest plot)/i.test(compact)) return { ...base, kind: 'forest', dataShape: 'analysis-table', evidence: ['forest'] }
  return { ...base, kind: 'unknown', confidence: 0.2, requiresData: false, dataShape: 'unknown', evidence: [] }
}

export function resolveAnalysisResultSemanticContract(input: {
  semantic: FigureSemanticContract
  analysisKind?: string
}): FigureSemanticContract {
  if (input.semantic.kind !== 'unknown') return input.semantic
  if (String(input.analysisKind || '').toLowerCase() !== 'descriptive') return input.semantic
  return {
    version: 'vib-semantic-contract/v0.1',
    kind: 'descriptive-summary',
    confidence: 0.99,
    requiresData: true,
    dataShape: 'analysis-table',
    evidence: ['descriptive-analysis-default-summary'],
  }
}

function codeReadsCsv(backend: 'r' | 'python', code: string) {
  return backend === 'python'
    ? /(pandas\.)?read_csv\s*\(|pd\.read_csv\s*\(|csv\.(reader|dictreader)\s*\(|numpy\.(genfromtxt|loadtxt)\s*\(|np\.(genfromtxt|loadtxt)\s*\(/i.test(code)
    : /(read\.csv|readr::read_csv|data\.table::fread)\s*\(/i.test(code)
}

function codeReadsXlsx(backend: 'r' | 'python', code: string) {
  return backend === 'python'
    ? /(pandas\.)?read_excel\s*\(|pd\.read_excel\s*\(|openpyxl/i.test(code)
    : /(readxl::read_excel|openxlsx::read\.xlsx|read\.xlsx)\s*\(/i.test(code)
}

function codeReadsDataPath(code: string) {
  return /VIB_DATA_PATH/.test(code)
}

function dendrogramComputationEvidence(backend: 'r' | 'python', code: string) {
  if (backend === 'python') {
    return /(scipy\.cluster\.hierarchy\.)?(linkage|dendrogram)\s*\(|hierarchy\.(linkage|dendrogram)\s*\(/i.test(code)
      && /(linkage\s*\(|hierarchy\.linkage\s*\()/i.test(code)
  }
  return /hclust\s*\(/i.test(code) && /(plot\s*\(|as\.dendrogram\s*\()/i.test(code)
}

export function validateFigureCodeContract(input: FigureCodeContractInput): FigureCodeContractResult {
  const issues: string[] = []
  const { backend, code, inputFormat, semantic, requireDataRead } = input

  if (requireDataRead || semantic.requiresData) {
    if (!codeReadsDataPath(code)) issues.push('绘图代码没有读取 VIB_DATA_PATH')
    if (inputFormat === 'csv' && !codeReadsCsv(backend, code)) issues.push('上游产物是 CSV，但绘图代码没有使用 CSV reader')
    if (inputFormat === 'xlsx' && !codeReadsXlsx(backend, code)) issues.push('上游产物是 XLSX，但绘图代码没有使用 Excel reader')
  }

  if (semantic.requiredComputation === 'hierarchical-clustering' && !dendrogramComputationEvidence(backend, code)) {
    issues.push('树状图语义要求真实层次聚类，但代码没有发现 linkage/hclust + dendrogram/plot 计算链')
  }

  if (semantic.kind === 'dendrogram' && /json\.loads\s*\(/i.test(code) && /(Root|Child|Grandchild|children\s*[:=])/i.test(code)) {
    issues.push('聚类树代码疑似读取失败后回退到硬编码层级树')
  }

  return { ok: issues.length === 0, issues }
}
