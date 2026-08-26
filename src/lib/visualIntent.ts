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

export type GeometryOverride = {
  type: 'circle'
}

export type SyntheticSvgObject = {
  kind: 'text' | 'rect' | 'round-rect' | 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow' | 'clone'
  x: number
  y: number
  width?: number
  height?: number
  text?: string
  markup?: string
}

export type AggregateMemberOverride = {
  matrix?: Matrix6
  hidden?: boolean
  style?: ObjectStyle
  styleReset?: Array<'fill' | 'stroke' | 'strokeWidth'>
  geometry?: GeometryOverride
  bounds?: Bounds
}

export type IntentObject = {
  id: string
  sourceIndex: number
  sourcePath?: number[]
  sourceIndices?: number[]
  aggregateCount?: number
  aggregateKind?: 'data-layer' | 'detached-member'
  aggregateOwnerId?: string
  memberOverrides?: Record<string, AggregateMemberOverride>
  stackOrder?: number
  sourceId?: string
  lineageSourceIds?: string[]
  label: string
  tag: string
  matrix: Matrix6
  hidden: boolean
  locked: boolean
  groupId?: string
  bounds: Bounds
  style?: ObjectStyle
  geometry?: GeometryOverride
  identityKeys?: string[]
  semanticRole?: string
  semanticGroupId?: string
  interactionRole?: 'background' | 'data' | 'text' | 'grid' | 'frame' | 'other'
  textContent?: string
  textMode?: 'text' | 'glyph'
  textEdited?: boolean
  synthetic?: SyntheticSvgObject
}

export type IntentEditAction =
  | 'move'
  | 'resize'
  | 'align'
  | 'distribute'
  | 'group'
  | 'ungroup'
  | 'split-series'
  | 'hide'
  | 'show'
  | 'lock'
  | 'unlock'
  | 'z-order'
  | 'style'
  | 'text'
  | 'insert'
  | 'duplicate'
  | 'geometry'
  | 'drilldown'
  | 'reattach'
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
  identityMatched: number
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
    geometry: object.geometry ? { ...object.geometry } : undefined,
    synthetic: object.synthetic ? { ...object.synthetic } : undefined,
    identityKeys: object.identityKeys ? [...object.identityKeys] : undefined,
    sourcePath: object.sourcePath ? [...object.sourcePath] : undefined,
    sourceIndices: object.sourceIndices ? [...object.sourceIndices] : undefined,
    lineageSourceIds: object.lineageSourceIds ? [...object.lineageSourceIds] : undefined,
    memberOverrides: object.memberOverrides
      ? Object.fromEntries(Object.entries(object.memberOverrides).map(([sourceIndex, override]) => [sourceIndex, {
          ...override,
          matrix: override.matrix ? { ...override.matrix } : undefined,
          style: override.style ? { ...override.style } : undefined,
          styleReset: override.styleReset ? [...override.styleReset] : undefined,
          geometry: override.geometry ? { ...override.geometry } : undefined,
          bounds: override.bounds ? { ...override.bounds } : undefined,
        }]))
      : undefined,
  }))
}

function sharedIdentityKey(a: IntentObject, b: IntentObject) {
  if (!a.identityKeys?.length || !b.identityKeys?.length) return undefined
  const set = new Set(b.identityKeys)
  return a.identityKeys.find((key) => set.has(key))
}

function identityStrength(key?: string) {
  if (!key) return 0
  if (key.startsWith('id:')) return 40
  if (key.startsWith('path:') || key.startsWith('group-paths:') || key.startsWith('glyphs:') || key.startsWith('images:') || key.startsWith('rect:') || key.startsWith('text:')) return 20
  if (key.includes('|fill:')) return 12
  if (key.startsWith('shape:')) return 7
  if (key.startsWith('children:')) return 2
  return 0
}

function pairScore(target: IntentObject, source: IntentObject) {
  if (target.sourceId && source.sourceId && target.sourceId === source.sourceId) return 45
  const shared = sharedIdentityKey(target, source)
  const strength = identityStrength(shared)
  if (strength) return strength
  if (target.tag === source.tag && target.semanticRole && target.semanticRole === source.semanticRole) return 3
  if (target.tag === source.tag) return 1
  return -10
}

function sequenceMatchIntentObjects(targets: IntentObject[], sources: IntentObject[]) {
  const targetSeq = [...targets].sort((a, b) => a.sourceIndex - b.sourceIndex)
  const sourceSeq = [...sources].sort((a, b) => a.sourceIndex - b.sourceIndex)
  const m = sourceSeq.length
  const n = targetSeq.length
  const gap = -4
  const dp = Array.from({ length: m + 1 }, () => new Float32Array(n + 1))
  const dir = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1))
  for (let i = 1; i <= m; i += 1) {
    dp[i][0] = dp[i - 1][0] + gap
    dir[i][0] = 2
  }
  for (let j = 1; j <= n; j += 1) {
    dp[0][j] = dp[0][j - 1] + gap
    dir[0][j] = 3
  }
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const score = pairScore(targetSeq[j - 1], sourceSeq[i - 1])
      const diagonal = dp[i - 1][j - 1] + score
      const skipSource = dp[i - 1][j] + gap
      const skipTarget = dp[i][j - 1] + gap
      if (diagonal >= skipSource && diagonal >= skipTarget) {
        dp[i][j] = diagonal
        dir[i][j] = 1
      } else if (skipSource >= skipTarget) {
        dp[i][j] = skipSource
        dir[i][j] = 2
      } else {
        dp[i][j] = skipTarget
        dir[i][j] = 3
      }
    }
  }

  const mapping = new Map<string, { source: IntentObject; reason: string }>()
  const unmatchedTargets = new Set(targetSeq.map((target) => target.id))
  let i = m
  let j = n
  while (i > 0 || j > 0) {
    const direction = dir[i]?.[j] || (i > 0 ? 2 : 3)
    if (direction === 1 && i > 0 && j > 0) {
      const source = sourceSeq[i - 1]
      const target = targetSeq[j - 1]
      const score = pairScore(target, source)
      if (score > 0) {
        const shared = sharedIdentityKey(target, source)
        const reason = target.sourceId && source.sourceId === target.sourceId
          ? 'sourceId'
          : identityStrength(shared) >= 7
            ? 'sequence-identity'
            : 'sequence'
        mapping.set(target.id, { source, reason })
        unmatchedTargets.delete(target.id)
      }
      i -= 1
      j -= 1
    } else if (direction === 2 && i > 0) {
      i -= 1
    } else if (j > 0) {
      j -= 1
    } else {
      break
    }
  }
  return { mapping, unmatched: Array.from(unmatchedTargets), ambiguous: [] as string[] }
}

function greedyMatchIntentObjects(targets: IntentObject[], sources: IntentObject[]) {
  const used = new Set<string>()
  const mapping = new Map<string, { source: IntentObject; reason: string }>()
  const ambiguous: string[] = []
  const unmatched: string[] = []

  for (const target of targets) {
    const sourceIdMatches = target.sourceId
      ? sources.filter((source) => !used.has(source.id) && source.sourceId === target.sourceId)
      : []
    if (sourceIdMatches.length === 1) {
      const source = sourceIdMatches[0]
      used.add(source.id)
      mapping.set(target.id, { source, reason: 'sourceId' })
      continue
    }

    const identityMatches = sources.filter((source) => !used.has(source.id) && Boolean(sharedIdentityKey(target, source)))
    if (identityMatches.length === 1) {
      const source = identityMatches[0]
      used.add(source.id)
      mapping.set(target.id, { source, reason: 'identity' })
      continue
    }
    if (identityMatches.length > 1 && target.identityKeys?.[0]) {
      const exactPrimary = identityMatches.filter((source) => source.identityKeys?.[0] === target.identityKeys?.[0])
      if (exactPrimary.length === 1) {
        const source = exactPrimary[0]
        used.add(source.id)
        mapping.set(target.id, { source, reason: 'identity-primary' })
        continue
      }
    }

    const labelMatches = sources.filter((source) => !used.has(source.id) && source.label === target.label && source.tag === target.tag)
    if (labelMatches.length === 1) {
      const source = labelMatches[0]
      used.add(source.id)
      mapping.set(target.id, { source, reason: 'label' })
      continue
    }

    const indexMatches = sources.filter((source) => !used.has(source.id) && source.sourceIndex === target.sourceIndex && source.tag === target.tag)
    if (indexMatches.length === 1) {
      const source = indexMatches[0]
      used.add(source.id)
      mapping.set(target.id, { source, reason: 'index' })
      continue
    }

    if (identityMatches.length > 1 || labelMatches.length > 1 || indexMatches.length > 1) ambiguous.push(target.id)
    else unmatched.push(target.id)
  }

  return { mapping, unmatched, ambiguous }
}

export function matchIntentObjects(targets: IntentObject[], sources: IntentObject[]) {
  const strongTargets = targets.filter((object) => object.identityKeys?.some((key) => identityStrength(key) >= 7)).length
  const strongSources = sources.filter((object) => object.identityKeys?.some((key) => identityStrength(key) >= 7)).length
  const enoughIdentity = strongTargets >= Math.min(8, Math.ceil(targets.length * 0.1)) && strongSources >= Math.min(8, Math.ceil(sources.length * 0.1))
  return enoughIdentity ? sequenceMatchIntentObjects(targets, sources) : greedyMatchIntentObjects(targets, sources)
}

export function applyIntentSnapshot(targets: IntentObject[], sources: IntentObject[], options?: { copyStyle?: boolean }) {
  const matched = matchIntentObjects(targets, sources)
  const groupMap = new Map<string, string>()
  let hiddenApplied = 0
  let identityMatched = 0
  const objects = targets.map((target) => {
    const found = matched.mapping.get(target.id)
    if (!found) return target
    const source = found.source
    if (found.reason.includes('identity')) identityMatched += 1
    if (source.hidden) hiddenApplied += 1
    let groupId: string | undefined
    if (source.groupId) {
      if (!groupMap.has(source.groupId)) groupMap.set(source.groupId, `group-${crypto.randomUUID()}`)
      groupId = groupMap.get(source.groupId)
    }
    return {
      ...target,
      matrix: { ...source.matrix },
      stackOrder: source.stackOrder ?? target.stackOrder,
      hidden: source.hidden,
      locked: source.locked,
      groupId,
      style: options?.copyStyle && source.style ? { ...source.style } : target.style,
      geometry: options?.copyStyle && source.geometry ? { ...source.geometry } : target.geometry,
    }
  })
  const existingIds = new Set(objects.map((object) => object.id))
  const syntheticToRestore = sources.filter((source) => source.synthetic && !existingIds.has(source.id)).map((source) => cloneObjects([source])[0])
  if (syntheticToRestore.length) objects.push(...syntheticToRestore)
  return {
    objects,
    report: {
      matched: matched.mapping.size,
      unmatched: matched.unmatched,
      ambiguous: matched.ambiguous,
      groupsRebuilt: groupMap.size,
      hiddenApplied,
      identityMatched,
    },
  }
}

export function createTemplate(name: string, intent: VisualIntentDocument, objects: IntentObject[]): VisualIntentTemplate {
  const detachedByOwner = new Map<string, number[]>()
  objects.forEach((object) => {
    if (object.aggregateKind !== 'detached-member' || !object.aggregateOwnerId) return
    detachedByOwner.set(object.aggregateOwnerId, [...(detachedByOwner.get(object.aggregateOwnerId) || []), object.sourceIndex])
  })
  const templateObjects = objects
    .filter((object) => object.aggregateKind !== 'detached-member')
    .map((object) => {
      if (object.aggregateKind !== 'data-layer') return { ...object, memberOverrides: undefined }
      const sourceIndices = Array.from(new Set([...(object.sourceIndices || []), ...(detachedByOwner.get(object.id) || [])])).sort((a, b) => a - b)
      return {
        ...object,
        sourceIndices,
        aggregateCount: sourceIndices.length || object.aggregateCount,
        label: sourceIndices.length ? `数据图层 · ${sourceIndices.length} 个对象` : object.label,
        memberOverrides: undefined,
      }
    })
  const groupMap = new Map<string, string[]>()
  templateObjects.forEach((object) => {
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
    objects: cloneObjects(templateObjects),
    preferences: intent.preferences,
    structure: {
      groups: Array.from(groupMap.entries()).map(([id, memberObjectIds]) => ({ id, memberObjectIds })),
      hiddenObjectIds: templateObjects.filter((object) => object.hidden).map((object) => object.id),
    },
  }
}

export function applyTemplate(objects: IntentObject[], template: VisualIntentTemplate): { objects: IntentObject[]; report: TemplateApplyReport } {
  const copied: TemplateApplyReport['copied'] = []
  const templateToTarget = new Map<string, string>()
  const matched = matchIntentObjects(objects, template.objects)
  let identityMatched = 0

  const next = objects.map((object) => {
    const found = matched.mapping.get(object.id)
    if (!found) return object
    if (found.reason.includes('identity')) identityMatched += 1
    templateToTarget.set(found.source.id, object.id)
    copied.push({ objectId: object.id, templateObjectId: found.source.id, reason: found.reason, transform: found.source.matrix })
    return {
      ...object,
      matrix: { ...found.source.matrix },
      stackOrder: found.source.stackOrder ?? object.stackOrder,
      hidden: found.source.hidden,
      locked: found.source.locked,
      geometry: found.source.geometry ? { ...found.source.geometry } : object.geometry,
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
      unmatched: matched.unmatched,
      ambiguous: matched.ambiguous,
      copied,
      groupsRebuilt,
      hiddenApplied,
      identityMatched,
    },
  }
}
