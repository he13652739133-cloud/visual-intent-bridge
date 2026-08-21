export type Matrix6 = {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

export type Bounds = {
  x: number
  y: number
  width: number
  height: number
}

export type ObjectStyle = {
  fontFamily?: string
  fontSize?: number
  textColor?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
}

export type IntentObject = {
  id: string
  sourceIndex: number
  sourceId?: string
  label: string
  tag: string
  matrix: Matrix6
  hidden: boolean
  locked: boolean
  groupId?: string
  bounds: Bounds
  style?: ObjectStyle
}

export type IntentEditAction =
  | 'move'
  | 'resize'
  | 'align'
  | 'distribute'
  | 'group'
  | 'ungroup'
  | 'hide'
  | 'show'
  | 'lock'
  | 'unlock'
  | 'z-order'
  | 'style'
  | 'template-apply'

export type VisualIntentDocument = {
  schema: 'visual-intent/v0.1'
  source: {
    kind: 'svg'
    filePath?: string
    importedAt: string
  }
  objects: IntentObject[]
  edits: IntentEdit[]
  preferences: PreferenceRule[]
}

export type IntentEdit = {
  id: string
  at: string
  action: IntentEditAction
  objectIds: string[]
  before?: Record<string, Matrix6>
  after?: Record<string, Matrix6>
  beforeBounds?: Record<string, Bounds>
  afterBounds?: Record<string, Bounds>
  meta?: Record<string, unknown>
}

export type PreferenceRule = {
  id: string
  scope: 'global' | 'chart' | 'map' | 'slide' | 'web'
  label: string
  rule: string
  confidence: number
  sourceEditIds: string[]
}

export type VisualIntentTemplate = {
  schema: 'visual-intent-template/v0.1'
  name: string
  savedAt: string
  source?: VisualIntentDocument['source']
  objects: IntentObject[]
  preferences: PreferenceRule[]
  structure?: {
    groups: { id: string; memberObjectIds: string[] }[]
    hiddenObjectIds: string[]
  }
}

export type TemplateApplyReport = {
  templateName: string
  matched: number
  unmatched: string[]
  ambiguous: string[]
  copied: { objectId: string; templateObjectId: string; reason: string; transform: Matrix6 }[]
  groupsRebuilt: number
  hiddenApplied: number
}

export const identityMatrix = (): Matrix6 => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })

export const matrixToString = (m: Matrix6) =>
  `matrix(${fmt(m.a)} ${fmt(m.b)} ${fmt(m.c)} ${fmt(m.d)} ${fmt(m.e)} ${fmt(m.f)})`

function fmt(value: number) {
  return Number.isFinite(value) ? Number(value.toFixed(6)).toString() : '0'
}

export function matrixFromTransform(transform?: string | null): Matrix6 {
  if (!transform) return identityMatrix()
  const matrix = transform.match(/matrix\(([^)]+)\)/)
  if (matrix) {
    const values = matrix[1].trim().split(/[ ,]+/).map(Number)
    if (values.length === 6 && !values.some(Number.isNaN)) {
      const [a, b, c, d, e, f] = values
      return { a, b, c, d, e, f }
    }
  }
  const translate = transform.match(/translate\(([^)]+)\)/)
  if (translate) {
    const [e, f = 0] = translate[1].trim().split(/[ ,]+/).map(Number)
    if (!Number.isNaN(e) && !Number.isNaN(f)) return { ...identityMatrix(), e, f }
  }
  return identityMatrix()
}

export function createEmptyIntent(filePath?: string): VisualIntentDocument {
  return {
    schema: 'visual-intent/v0.1',
    source: { kind: 'svg', filePath, importedAt: new Date().toISOString() },
    objects: [],
    edits: [],
    preferences: [],
  }
}

export function createEdit(
  action: IntentEditAction,
  objectIds: string[],
  before?: Record<string, Matrix6>,
  after?: Record<string, Matrix6>,
  meta?: Record<string, unknown>,
  beforeBounds?: Record<string, Bounds>,
  afterBounds?: Record<string, Bounds>,
): IntentEdit {
  return { id: crypto.randomUUID(), at: new Date().toISOString(), action, objectIds, before, after, beforeBounds, afterBounds, meta }
}

export function selectedMatrices(objects: IntentObject[], selectedIds: string[]) {
  const out: Record<string, Matrix6> = {}
  objects.forEach((object) => {
    if (selectedIds.includes(object.id)) out[object.id] = { ...object.matrix }
  })
  return out
}

export function transformedBounds(object: IntentObject): Bounds {
  return {
    x: object.bounds.x * object.matrix.a + object.matrix.e,
    y: object.bounds.y * object.matrix.d + object.matrix.f,
    width: object.bounds.width * object.matrix.a,
    height: object.bounds.height * object.matrix.d,
  }
}

export function unionBounds(objects: IntentObject[]): Bounds | null {
  if (!objects.length) return null
  const bounds = objects.map(transformedBounds)
  const left = Math.min(...bounds.map((b) => Math.min(b.x, b.x + b.width)))
  const right = Math.max(...bounds.map((b) => Math.max(b.x, b.x + b.width)))
  const top = Math.min(...bounds.map((b) => Math.min(b.y, b.y + b.height)))
  const bottom = Math.max(...bounds.map((b) => Math.max(b.y, b.y + b.height)))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function cloneObjects(objects: IntentObject[]) {
  return objects.map((object) => ({
    ...object,
    matrix: { ...object.matrix },
    bounds: { ...object.bounds },
    style: object.style ? { ...object.style } : undefined,
  }))
}

export function createTemplate(name: string, intent: VisualIntentDocument, objects: IntentObject[]): VisualIntentTemplate {
  const groupMap = new Map<string, string[]>()
  objects.forEach((object) => {
    if (!object.groupId) return
    const members = groupMap.get(object.groupId) || []
    members.push(object.id)
    groupMap.set(object.groupId, members)
  })
  return {
    schema: 'visual-intent-template/v0.1',
    name,
    savedAt: new Date().toISOString(),
    source: intent.source,
    objects: cloneObjects(objects),
    preferences: intent.preferences,
    structure: {
      groups: Array.from(groupMap.entries()).map(([id, memberObjectIds]) => ({ id, memberObjectIds })),
      hiddenObjectIds: objects.filter((object) => object.hidden).map((object) => object.id),
    },
  }
}

export function applyTemplate(objects: IntentObject[], template: VisualIntentTemplate): { objects: IntentObject[]; report: TemplateApplyReport } {
  const used = new Set<string>()
  const copied: TemplateApplyReport['copied'] = []
  const unmatched: string[] = []
  const ambiguous: string[] = []
  const templateToTarget = new Map<string, string>()

  const findMatch = (object: IntentObject) => {
    const candidates: [string, (candidate: IntentObject) => boolean][] = [
      ['sourceId', (candidate) => Boolean(object.sourceId && candidate.sourceId === object.sourceId)],
      ['label', (candidate) => candidate.label === object.label],
      ['tag+index', (candidate) => candidate.tag === object.tag && candidate.sourceIndex === object.sourceIndex],
      ['index', (candidate) => candidate.sourceIndex === object.sourceIndex],
    ]
    for (const [reason, predicate] of candidates) {
      const matches = template.objects.filter((candidate) => !used.has(candidate.id) && predicate(candidate))
      if (matches.length === 1) return { match: matches[0], reason }
      if (matches.length > 1) {
        ambiguous.push(object.id)
        return null
      }
    }
    return null
  }

  const next = objects.map((object) => {
    const found = findMatch(object)
    if (!found) {
      unmatched.push(object.id)
      return object
    }
    used.add(found.match.id)
    templateToTarget.set(found.match.id, object.id)
    copied.push({ objectId: object.id, templateObjectId: found.match.id, reason: found.reason, transform: found.match.matrix })
    return {
      ...object,
      matrix: { ...found.match.matrix },
      hidden: found.match.hidden,
      locked: found.match.locked,
      groupId: undefined,
    }
  })

  // Rebuild grouping in target-object space instead of copying stale group ids.
  // Newer templates persist explicit structure; older templates fall back to object.groupId.
  const templateGroups = template.structure?.groups?.length
    ? template.structure.groups
    : Array.from(template.objects.reduce((map, object) => {
        if (!object.groupId) return map
        const members = map.get(object.groupId) || []
        members.push(object.id)
        map.set(object.groupId, members)
        return map
      }, new Map<string, string[]>()).entries()).map(([id, memberObjectIds]) => ({ id, memberObjectIds }))

  const targetGroupByObject = new Map<string, string>()
  let groupsRebuilt = 0
  templateGroups.forEach((group, index) => {
    const matchedMembers = group.memberObjectIds.map((id) => templateToTarget.get(id)).filter((id): id is string => Boolean(id))
    if (matchedMembers.length < 2) return
    const targetGroupId = `template-group-${Date.now()}-${index}`
    matchedMembers.forEach((id) => targetGroupByObject.set(id, targetGroupId))
    groupsRebuilt += 1
  })

  const structured = next.map((object) => ({
    ...object,
    groupId: targetGroupByObject.get(object.id),
  }))
  const hiddenApplied = structured.filter((object) => object.hidden).length

  return {
    objects: structured,
    report: {
      templateName: template.name,
      matched: copied.length,
      unmatched,
      ambiguous,
      copied,
      groupsRebuilt,
      hiddenApplied,
    },
  }
}
