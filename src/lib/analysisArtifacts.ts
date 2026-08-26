export type AnalysisKind = 'descriptive' | 'correlation' | 'ols' | 'fixed-effects' | 'custom'

export type AnalysisArtifactContract = {
  requiredCsvColumns?: string[]
  requireAnyTextIncludes?: string[]
}

export type AnalysisArtifactPreview = {
  name?: string
  extension: string
  preview?: string
}

export const ESTIMATE_RESULT_COLUMNS = ['term', 'estimate', 'ci_low', 'ci_high'] as const

export const DESCRIPTIVE_RESULT_COLUMNS = [
  'variable',
  'n_valid',
  'missing',
  'mean',
  'std',
  'min',
  'p25',
  'p50',
  'p75',
  'max',
] as const

export function requiredRenderOnlyResultColumns(kind: string): readonly string[] {
  if (kind === 'coefficient' || kind === 'forest' || kind === 'event-study' || kind === 'fixed-effect-trend') return ESTIMATE_RESULT_COLUMNS
  if (kind === 'descriptive-summary') return DESCRIPTIVE_RESULT_COLUMNS
  return []
}

export function defaultAnalysisArtifactContract(analysisKind?: AnalysisKind): AnalysisArtifactContract | undefined {
  return analysisKind === 'descriptive'
    ? { requiredCsvColumns: [...DESCRIPTIVE_RESULT_COLUMNS] }
    : undefined
}

export function parseCsvPreviewTable(text: string, maxRows = 12, maxCols = 8) {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else quoted = !quoted
    } else if (char === ',' && !quoted) {
      row.push(cell.trim())
      cell = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(cell.trim())
      cell = ''
      if (row.some((value) => value !== '')) rows.push(row.slice(0, maxCols))
      row = []
      if (rows.length >= maxRows + 1) break
    } else cell += char
  }
  if (rows.length < maxRows + 1 && (cell || row.length)) {
    row.push(cell.trim())
    if (row.some((value) => value !== '')) rows.push(row.slice(0, maxCols))
  }
  return rows.length >= 2 ? { header: rows[0], body: rows.slice(1, maxRows + 1) } : null
}

export function analysisArtifactsHaveYearCoefficientRows(artifacts: AnalysisArtifactPreview[]) {
  const csv = artifacts.find((artifact) => artifact.extension.toLowerCase() === '.csv' && artifact.preview)
  const table = csv?.preview ? parseCsvPreviewTable(csv.preview, 120, 40) : null
  if (!table) return false
  const termIndex = table.header.findIndex((value) => value.trim().toLowerCase() === 'term')
  if (termIndex < 0) return false
  return table.body.some((row) => /^(year:|c\(year\)|factor\(year\)|year\[|year_)/i.test(String(row[termIndex] || '').trim()))
}

function parseCsvHeader(text: string) {
  const header: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else quoted = !quoted
    } else if (char === ',' && !quoted) {
      header.push(cell.trim())
      cell = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      header.push(cell.trim())
      return header
    } else cell += char
  }
  if (cell || header.length) header.push(cell.trim())
  return header
}

export function analysisArtifactsMeetContract(
  artifacts: AnalysisArtifactPreview[],
  contract?: AnalysisArtifactContract,
) {
  if (!contract) return true
  const csv = artifacts.find((artifact) => artifact.extension.toLowerCase() === '.csv' && artifact.preview)
  if (contract.requiredCsvColumns?.length) {
    if (!csv?.preview) return false
    const headers = new Set(parseCsvHeader(csv.preview).map((value) => value.trim().toLowerCase()))
    if (!contract.requiredCsvColumns.every((column) => headers.has(column.trim().toLowerCase()))) return false
  }
  if (contract.requireAnyTextIncludes?.length) {
    const combined = artifacts.map((artifact) => artifact.preview || '').join('\n').toLowerCase()
    if (!contract.requireAnyTextIncludes.some((fragment) => combined.includes(fragment.toLowerCase()))) return false
  }
  return true
}

export function stableDescriptiveAnalysisPython() {
  return `import os, json\nimport pandas as pd\n\npath = os.environ["VIB_DATA_PATH"]\nsheet = os.environ.get("VIB_DATA_SHEET", "")\nif path.lower().endswith(".xlsx"):\n    df = pd.read_excel(path, sheet_name=sheet if sheet else 0, engine="openpyxl")\nelse:\n    df = pd.read_csv(path)\n\nrows = []\nfor col in df.columns:\n    raw = df[col]\n    numeric = pd.to_numeric(raw, errors="coerce")\n    original_n = int(raw.notna().sum())\n    valid_n = int(numeric.notna().sum())\n    if valid_n == 0:\n        continue\n    if not pd.api.types.is_numeric_dtype(raw) and original_n > 0 and valid_n / original_n < 0.5:\n        continue\n    clean = numeric.dropna()\n    rows.append({\n        "variable": str(col),\n        "n_valid": valid_n,\n        "missing": int(len(raw) - valid_n),\n        "mean": float(clean.mean()),\n        "std": float(clean.std(ddof=1)) if valid_n > 1 else 0.0,\n        "min": float(clean.min()),\n        "p25": float(clean.quantile(0.25)),\n        "p50": float(clean.quantile(0.50)),\n        "p75": float(clean.quantile(0.75)),\n        "max": float(clean.max()),\n    })\n\nout = pd.DataFrame(rows, columns=["variable","n_valid","missing","mean","std","min","p25","p50","p75","max"])\nout.to_csv(os.environ["VIB_OUTPUT_CSV"], index=False)\nwith open(os.environ["VIB_OUTPUT_TEXT"], "w", encoding="utf-8") as f:\n    f.write("Descriptive Statistics\\n")\n    f.write("=" * 50 + "\\n")\n    f.write(out.to_string(index=False) if len(out) else "No numeric columns detected")\n    f.write("\\n")\nwith open(os.environ["VIB_OUTPUT_JSON"], "w", encoding="utf-8") as f:\n    json.dump({"row_count": int(len(df)), "numeric_columns": rows}, f, ensure_ascii=False, indent=2)\n`
}
