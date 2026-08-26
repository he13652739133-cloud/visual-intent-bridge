export type DataLineageFilter = {
  column: string
  operator: 'eq' | 'in' | 'range' | 'expr'
  value?: string | number | boolean | Array<string | number | boolean>
  expression?: string
}

export type DataLineageBinding = {
  id: string
  scope: 'figure' | 'panel' | 'series'
  label: string
  columns: string[]
  sourceIds?: string[]
  sourceIdPrefixes?: string[]
  encodings?: {
    x?: string
    y?: string
    color?: string
    size?: string
    shape?: string
    facetRow?: string
    facetColumn?: string
  }
  filters?: DataLineageFilter[]
}

export type FigureDataLineage = {
  schema: 'vib-data-lineage/v0.1'
  bindings: DataLineageBinding[]
}

const VALID_SCOPES = new Set<DataLineageBinding['scope']>(['figure', 'panel', 'series'])
const VALID_OPERATORS = new Set<DataLineageFilter['operator']>(['eq', 'in', 'range', 'expr'])
const ENCODING_KEYS = ['x', 'y', 'color', 'size', 'shape', 'facetRow', 'facetColumn'] as const

export function sanitizeDataLineage(raw: unknown, allowedColumns: string[] = []): FigureDataLineage | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const source = raw as Record<string, unknown>
  const rawBindings = Array.isArray(source.bindings) ? source.bindings : []
  if (!rawBindings.length) return undefined
  const allowed = new Set(allowedColumns)
  const columnAllowed = (column: unknown) => {
    if (typeof column !== 'string' || !column.trim()) return undefined
    const normalized = column.trim()
    if (allowed.size && !allowed.has(normalized)) return undefined
    return normalized
  }
  const bindings: DataLineageBinding[] = []
  rawBindings.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return
    const binding = entry as Record<string, unknown>
    const scope = String(binding.scope || '') as DataLineageBinding['scope']
    if (!VALID_SCOPES.has(scope)) return
    const label = typeof binding.label === 'string' && binding.label.trim()
      ? binding.label.trim().slice(0, 120)
      : `${scope === 'series' ? '数据系列' : scope === 'panel' ? '面板' : '整图'} ${index + 1}`
    const columns = Array.isArray(binding.columns)
      ? Array.from(new Set(binding.columns.map(columnAllowed).filter((column): column is string => Boolean(column))))
      : []
    const sourceIds = Array.isArray(binding.sourceIds)
      ? Array.from(new Set(binding.sourceIds
          .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
          .map((value) => value.trim().slice(0, 160))))
      : []
    const sourceIdPrefixes = Array.isArray(binding.sourceIdPrefixes)
      ? Array.from(new Set(binding.sourceIdPrefixes
          .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
          .map((value) => value.trim().slice(0, 120))))
      : []
    const encodingsSource = binding.encodings && typeof binding.encodings === 'object'
      ? binding.encodings as Record<string, unknown>
      : {}
    const encodings: NonNullable<DataLineageBinding['encodings']> = {}
    ENCODING_KEYS.forEach((key) => {
      const column = columnAllowed(encodingsSource[key])
      if (column) encodings[key] = column
    })
    const filters = Array.isArray(binding.filters)
      ? binding.filters.flatMap((filter): DataLineageFilter[] => {
          if (!filter || typeof filter !== 'object') return []
          const candidate = filter as Record<string, unknown>
          const column = columnAllowed(candidate.column)
          const operator = String(candidate.operator || '') as DataLineageFilter['operator']
          if (!column || !VALID_OPERATORS.has(operator)) return []
          const next: DataLineageFilter = { column, operator }
          if (operator === 'expr') {
            if (typeof candidate.expression !== 'string' || !candidate.expression.trim()) return []
            next.expression = candidate.expression.trim().slice(0, 300)
          } else if (candidate.value !== undefined) {
            const value = candidate.value
            const scalar = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
            const list = Array.isArray(value) && value.every((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
            if (scalar || list) next.value = value as DataLineageFilter['value']
          }
          return [next]
        })
      : []
    const referencedColumns = Array.from(new Set([
      ...columns,
      ...Object.values(encodings).filter((column): column is string => Boolean(column)),
      ...filters.map((filter) => filter.column),
    ]))
    if (!referencedColumns.length) return
    bindings.push({
      id: typeof binding.id === 'string' && binding.id.trim() ? binding.id.trim().slice(0, 100) : `${scope}-${index + 1}`,
      scope,
      label,
      columns: referencedColumns,
      ...(sourceIds.length ? { sourceIds } : {}),
      ...(sourceIdPrefixes.length ? { sourceIdPrefixes } : {}),
      ...(Object.keys(encodings).length ? { encodings } : {}),
      ...(filters.length ? { filters } : {}),
    })
  })
  if (!bindings.length) return undefined
  return { schema: 'vib-data-lineage/v0.1', bindings }
}
