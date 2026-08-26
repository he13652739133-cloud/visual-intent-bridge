import { DESCRIPTIVE_RESULT_COLUMNS, defaultAnalysisArtifactContract, stableDescriptiveAnalysisPython, type AnalysisArtifactContract, type AnalysisKind } from './analysisArtifacts'

export type AnalysisBackend = 'r' | 'python' | 'stata'
export type AnalysisDataMode = 'attached' | 'synthetic'

export type AnalysisModelSpec = {
  dependent?: string
  independent?: string[]
  fixedEffects?: string[]
  clusterBy?: string[]
  standardErrors?: 'conventional' | 'robust' | 'clustered'
}

export type AnalysisExecutionAction = {
  type: 'run-analysis'
  backend: AnalysisBackend
  code: string
  title?: string
  analysisKind?: AnalysisKind
  dataMode?: AnalysisDataMode
  modelSpec?: AnalysisModelSpec
  artifactContract?: AnalysisArtifactContract
  artifactCompletion?: 'year-fixed-effects-coefficients'
}

export type AnalysisExecutionPreparation<T extends AnalysisExecutionAction> = {
  runnable: T
  dataPath?: string
  dataSheet?: string
  dataFormat: 'synthetic' | 'csv' | 'xlsx'
  issue?: string
}

export type NormalizedAnalysisAction = {
  type: 'run-analysis'
  backend: AnalysisBackend
  code: string
  title?: string
  analysisKind: AnalysisKind
  dataMode: AnalysisDataMode
  modelSpec?: AnalysisModelSpec
  artifactContract?: AnalysisArtifactContract
}

export function normalizeAnalysisAction(input: {
  action: Record<string, unknown>
  dataColumns?: string[]
}): NormalizedAnalysisAction | undefined {
  const { action, dataColumns } = input
  const backendRaw = String(action.backend || '').toLowerCase()
  const code = typeof action.code === 'string' ? action.code : ''
  if (!['r', 'python', 'stata'].includes(backendRaw) || !code.trim()) return undefined

  const dataMode: AnalysisDataMode = String(action.dataMode || '').toLowerCase() === 'synthetic' ? 'synthetic' : 'attached'
  const analysisKindRaw = String(action.analysisKind || '').toLowerCase()
  const analysisKind: AnalysisKind = ['descriptive', 'correlation', 'ols', 'fixed-effects', 'custom'].includes(analysisKindRaw)
    ? analysisKindRaw as AnalysisKind
    : 'custom'
  const modelSpec = dataMode === 'synthetic'
    ? sanitizeSyntheticAnalysisModelSpec(action.modelSpec)
    : dataColumns ? sanitizeAnalysisModelSpec(action.modelSpec, dataColumns) : undefined

  return {
    type: 'run-analysis',
    backend: backendRaw as AnalysisBackend,
    code,
    title: typeof action.title === 'string' ? action.title : undefined,
    analysisKind,
    dataMode,
    modelSpec,
    artifactContract: defaultAnalysisArtifactContract(analysisKind),
  }
}

export function prepareAnalysisExecution<T extends AnalysisExecutionAction>(input: {
  action: T
  activeData?: { filePath: string; sheetName?: string }
}): AnalysisExecutionPreparation<T> {
  const dataMode: AnalysisDataMode = input.action.dataMode === 'synthetic' ? 'synthetic' : 'attached'
  const canonicalDescriptive = input.action.analysisKind === 'descriptive'
    && dataMode !== 'synthetic'
    && DESCRIPTIVE_RESULT_COLUMNS.every((column) => input.action.artifactContract?.requiredCsvColumns?.includes(column))
  const runnable = canonicalDescriptive
    ? { ...input.action, dataMode, backend: 'python' as const, code: stableDescriptiveAnalysisPython() }
    : { ...input.action, dataMode }
  if (dataMode === 'synthetic') {
    return { runnable: runnable as T, dataFormat: 'synthetic' }
  }
  if (!input.activeData?.filePath) {
    return {
      runnable: runnable as T,
      dataFormat: 'csv',
      issue: '当前没有挂载数据，请先添加 CSV / XLSX；如果你明确要求使用预设/模拟数据，AI 应改用 synthetic 分析模式',
    }
  }
  return {
    runnable: runnable as T,
    dataPath: input.activeData.filePath,
    dataSheet: input.activeData.sheetName,
    dataFormat: input.activeData.filePath.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv',
  }
}

export function lockAnalysisRepairAction<T extends AnalysisExecutionAction>(original: T, repaired: AnalysisExecutionAction): T {
  return {
    ...original,
    backend: repaired.backend,
    code: repaired.code,
    title: repaired.title || original.title,
    analysisKind: original.analysisKind,
    dataMode: original.dataMode,
    modelSpec: original.modelSpec,
    artifactContract: original.artifactContract,
    artifactCompletion: original.artifactCompletion,
  } as T
}

export function sanitizeAnalysisModelSpec(value: unknown, columns: string[]): AnalysisModelSpec | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const allowed = new Set(columns)
  const one = (input: unknown) => typeof input === 'string' && allowed.has(input.trim()) ? input.trim() : undefined
  const many = (input: unknown) => Array.isArray(input)
    ? Array.from(new Set(input.map((item) => one(item)).filter((item): item is string => Boolean(item))))
    : undefined
  const standardErrors = ['conventional', 'robust', 'clustered'].includes(String(raw.standardErrors || ''))
    ? String(raw.standardErrors) as AnalysisModelSpec['standardErrors']
    : undefined
  const next: AnalysisModelSpec = {
    dependent: one(raw.dependent),
    independent: many(raw.independent),
    fixedEffects: many(raw.fixedEffects),
    clusterBy: many(raw.clusterBy),
    standardErrors,
  }
  if (!next.dependent && !next.independent?.length && !next.fixedEffects?.length && !next.clusterBy?.length && !next.standardErrors) return undefined
  return next
}

export function sanitizeSyntheticAnalysisModelSpec(value: unknown): AnalysisModelSpec | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const names = [
    typeof raw.dependent === 'string' ? raw.dependent : '',
    ...(Array.isArray(raw.independent) ? raw.independent.map(String) : []),
    ...(Array.isArray(raw.fixedEffects) ? raw.fixedEffects.map(String) : []),
    ...(Array.isArray(raw.clusterBy) ? raw.clusterBy.map(String) : []),
  ].map((name) => name.trim()).filter(Boolean)
  return sanitizeAnalysisModelSpec(value, Array.from(new Set(names)))
}

export function lockAnalysisModelSpec(
  inferred: AnalysisModelSpec | undefined,
  proposed: AnalysisModelSpec | undefined,
): AnalysisModelSpec | undefined {
  if (!inferred) return proposed
  return {
    dependent: inferred.dependent || proposed?.dependent,
    independent: inferred.independent?.length ? inferred.independent : proposed?.independent,
    fixedEffects: inferred.fixedEffects?.length ? inferred.fixedEffects : proposed?.fixedEffects,
    clusterBy: inferred.clusterBy?.length ? inferred.clusterBy : proposed?.clusterBy,
    standardErrors: inferred.standardErrors || proposed?.standardErrors,
  }
}

export function inferAnalysisModelSpecFromText(text: string): AnalysisModelSpec | undefined {
  const compact = text.replace(/\s+/g, ' ')
  const dependent = compact.match(/\b([A-Za-z][A-Za-z0-9_]*)\b\s*(?:作为|为)\s*因变量/i)?.[1]
    || compact.match(/因变量\s*(?:是|为|=|：|:)\s*\b([A-Za-z][A-Za-z0-9_]*)\b/i)?.[1]
  const independentMatches = Array.from(compact.matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\b\s*(?:作为|为)\s*自变量/gi)).map((match) => match[1])
  const explicitIndependent = compact.match(/自变量\s*(?:是|为|=|：|:)\s*\b([A-Za-z][A-Za-z0-9_]*)\b/i)?.[1]
  if (explicitIndependent) independentMatches.push(explicitIndependent)
  const fixedEffects: string[] = []
  const pair = compact.match(/控制\s*([A-Za-z][A-Za-z0-9_]*)\s*(?:和|、|\+|与)\s*([A-Za-z][A-Za-z0-9_]*)\s*固定效应/i)
  if (pair) fixedEffects.push(pair[1], pair[2])
  else for (const match of compact.matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\b\s*固定效应/gi)) fixedEffects.push(match[1])
  const cluster = compact.match(/(?:按|以)\s*\b([A-Za-z][A-Za-z0-9_]*)\b\s*聚类/i)?.[1]
    || compact.match(/聚类(?:维度|变量)?\s*(?:是|为|=|：|:)\s*\b([A-Za-z][A-Za-z0-9_]*)\b/i)?.[1]
  const independent = Array.from(new Set(independentMatches))
  const next: AnalysisModelSpec = {
    dependent,
    independent: independent.length ? independent : undefined,
    fixedEffects: fixedEffects.length ? Array.from(new Set(fixedEffects)) : undefined,
    clusterBy: cluster ? [cluster] : undefined,
    standardErrors: cluster || /聚类稳健|聚类标准误|标准误按.*聚类/.test(compact) ? 'clustered' : undefined,
  }
  if (!next.dependent && !next.independent?.length && !next.fixedEffects?.length && !next.clusterBy?.length && !next.standardErrors) return undefined
  return next
}

export function genericOlsSpecForCurrentData(text: string, columns: string[]): AnalysisModelSpec | undefined {
  const compact = text.replace(/\s+/g, '')
  if (!/(跑(个|一下|一次)?回归(看看|看下|试试)?|回归(看看|看下)|普通回归|线性回归|\bOLS\b)/i.test(compact)) return undefined
  if (/(固定效应|面板|聚类|稳健|因变量|自变量|控制|中介|工具变量|IV|Logit|Probit)/i.test(compact)) return undefined
  const x = columns.find((name) => name.trim().toLowerCase() === 'x')
  const y = columns.find((name) => name.trim().toLowerCase() === 'y')
  if (!x || !y) return undefined
  const otherMeaningful = columns.filter((name) => ![x, y].includes(name) && !/^(unnamed(?::\s*\d+)?|index|row|row_id)$/i.test(name.trim()))
  if (otherMeaningful.length) return undefined
  return { dependent: y, independent: [x], fixedEffects: [], clusterBy: [], standardErrors: 'conventional' }
}

export function stableGenericOlsAction(spec: AnalysisModelSpec): AnalysisExecutionAction {
  const y = spec.dependent || 'y'
  const x = spec.independent?.[0] || 'x'
  const code = `import os\nfrom pathlib import Path\nimport pandas as pd\nimport statsmodels.api as sm\n\npath = os.environ['VIB_DATA_PATH']\nsheet = os.environ.get('VIB_DATA_SHEET', '')\nif Path(path).suffix.lower() == '.xlsx':\n    df = pd.read_excel(path, sheet_name=sheet if sheet else 0)\nelse:\n    df = pd.read_csv(path)\nwork = df[[${JSON.stringify(y)}, ${JSON.stringify(x)}]].copy()\nwork[${JSON.stringify(y)}] = pd.to_numeric(work[${JSON.stringify(y)}], errors='coerce')\nwork[${JSON.stringify(x)}] = pd.to_numeric(work[${JSON.stringify(x)}], errors='coerce')\nwork = work.dropna()\nX = sm.add_constant(work[[${JSON.stringify(x)}]], has_constant='add')\nfit = sm.OLS(work[${JSON.stringify(y)}], X).fit()\nci = fit.conf_int()\nrows = []\nfor term in fit.params.index:\n    rows.append({'term': str(term), 'estimate': float(fit.params[term]), 'std_error': float(fit.bse[term]), 'p_value': float(fit.pvalues[term]), 'ci_low': float(ci.loc[term, 0]), 'ci_high': float(ci.loc[term, 1])})\npd.DataFrame(rows).to_csv(os.environ['VIB_OUTPUT_CSV'], index=False)\nwith open(os.environ['VIB_OUTPUT_TEXT'], 'w', encoding='utf-8') as f:\n    f.write(f'OLS regression: ${y} ~ ${x}\\n')\n    f.write(f'Observations: {int(fit.nobs)}\\n')\n    f.write(f'R-squared: {fit.rsquared:.6f}\\n')\n    f.write(f'Coefficient on ${x}: {fit.params[${JSON.stringify(x)}]:.6f}\\n')\n    f.write(f'Std. Error: {fit.bse[${JSON.stringify(x)}]:.6f}\\n')\n    f.write(f'p-value: {fit.pvalues[${JSON.stringify(x)}]:.6g}\\n')\n`
  return { type: 'run-analysis', backend: 'python', analysisKind: 'ols', dataMode: 'attached', title: `${y} ~ ${x} OLS`, modelSpec: spec, code }
}

export function stableYearCoefficientAnalysisAction(spec: AnalysisModelSpec): AnalysisExecutionAction | undefined {
  const dependent = spec.dependent
  const independent = spec.independent || []
  const fixedEffects = spec.fixedEffects || []
  const yearEffect = fixedEffects.find((name) => /^(year|年份|年度)$/i.test(name.trim()))
  const cluster = spec.clusterBy?.[0]
  if (!dependent || !independent.length || !yearEffect || !fixedEffects.length) return undefined
  const needed = Array.from(new Set([dependent, ...independent, ...fixedEffects, ...(cluster ? [cluster] : [])]))
  const code = `import os\nfrom pathlib import Path\nimport numpy as np\nimport pandas as pd\nimport statsmodels.api as sm\n\nDATA_PATH = os.environ['VIB_DATA_PATH']\nSHEET = os.environ.get('VIB_DATA_SHEET', '')\nDEPENDENT = ${JSON.stringify(dependent)}\nINDEPENDENT = ${JSON.stringify(independent)}\nFIXED = ${JSON.stringify(fixedEffects)}\nYEAR = ${JSON.stringify(yearEffect)}\nCLUSTER = ${cluster ? JSON.stringify(cluster) : 'None'}\nNEEDED = ${JSON.stringify(needed)}\nif Path(DATA_PATH).suffix.lower() == '.xlsx':\n    df = pd.read_excel(DATA_PATH, sheet_name=SHEET if SHEET else 0)\nelse:\n    df = pd.read_csv(DATA_PATH)\nwork = df[NEEDED].copy()\nfor col in [DEPENDENT] + INDEPENDENT:\n    work[col] = pd.to_numeric(work[col], errors='coerce')\nwork = work.dropna(subset=NEEDED)\n\ndef sort_key(value):\n    text = str(value)\n    try:\n        return (0, float(text))\n    except Exception:\n        return (1, text)\n\nparts = [work[INDEPENDENT].astype(float)]\nbases = {}\nfor fe in FIXED:\n    values = sorted(work[fe].astype(str).dropna().unique().tolist(), key=sort_key)\n    if not values:\n        raise ValueError(f'fixed effect {fe} has no usable values')\n    work[fe] = pd.Categorical(work[fe].astype(str), categories=values)\n    dummies = pd.get_dummies(work[fe], prefix=f'fe__{fe}', prefix_sep='__', drop_first=True, dtype=float)\n    parts.append(dummies)\n    bases[fe] = values[0]\nX = pd.concat(parts, axis=1)\nX = sm.add_constant(X, has_constant='add').astype(float)\ny = work[DEPENDENT].astype(float)\nmodel = sm.OLS(y, X)\nif ${spec.standardErrors === 'clustered' && cluster ? 'True' : 'False'}:\n    fit = model.fit(cov_type='cluster', cov_kwds={'groups': work[CLUSTER]})\nelif ${spec.standardErrors === 'robust' ? 'True' : 'False'}:\n    fit = model.fit(cov_type='HC1')\nelse:\n    fit = model.fit()\nci = fit.conf_int()\nrows = []\nfor term in INDEPENDENT:\n    rows.append({'term': term, 'estimate': float(fit.params[term]), 'std_error': float(fit.bse[term]), 'p_value': float(fit.pvalues[term]), 'ci_low': float(ci.loc[term, 0]), 'ci_high': float(ci.loc[term, 1])})\nrows.append({'term': f'{YEAR}:{bases[YEAR]}', 'estimate': 0.0, 'std_error': 0.0, 'p_value': np.nan, 'ci_low': 0.0, 'ci_high': 0.0})\nprefix = f'fe__{YEAR}__'\nfor term in fit.params.index:\n    if not str(term).startswith(prefix):\n        continue\n    value = str(term)[len(prefix):]\n    rows.append({'term': f'{YEAR}:{value}', 'estimate': float(fit.params[term]), 'std_error': float(fit.bse[term]), 'p_value': float(fit.pvalues[term]), 'ci_low': float(ci.loc[term, 0]), 'ci_high': float(ci.loc[term, 1])})\nout = pd.DataFrame(rows)\nout.to_csv(os.environ['VIB_OUTPUT_CSV'], index=False)\nwith open(os.environ['VIB_OUTPUT_TEXT'], 'w', encoding='utf-8') as f:\n    f.write('Fixed-effects coefficient extraction for plotting\\n')\n    f.write(f'Dependent: {DEPENDENT}\\nIndependent: {", ".join(INDEPENDENT)}\\n')\n    f.write(f'Fixed effects: {", ".join(FIXED)}\\n')\n    f.write(f'Year effect rows: {sum(out["term"].astype(str).str.startswith(YEAR + ":"))}\\n')\n`
  return {
    type: 'run-analysis',
    backend: 'python',
    analysisKind: 'fixed-effects',
    dataMode: 'attached',
    title: '补齐年份固定效应系数',
    modelSpec: spec,
    artifactContract: {
      requiredCsvColumns: ['term', 'estimate', 'std_error', 'ci_low', 'ci_high'],
      requireAnyTextIncludes: [`${yearEffect}:`],
    },
    artifactCompletion: 'year-fixed-effects-coefficients',
    code,
  }
}
