import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AggregateMemberOverride, Bounds, GeometryOverride, IntentEdit, IntentObject, Matrix6, ObjectStyle, VisualIntentDocument } from '../lib/visualIntent'
import { applyIntentSnapshot, createEdit, identityMatrix, matrixToString, selectedMatrices } from '../lib/visualIntent'
import { collectEditableSvgNodes, identityForNode } from '../lib/svgIdentity'

export type CanvasCommand =
  | { id: number; type: 'align'; kind: 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' }
  | { id: number; type: 'distribute'; axis: 'horizontal' | 'vertical' }
  | { id: number; type: 'group' | 'ungroup' | 'split-series' | 'lock' | 'unlock' | 'hide' | 'show' | 'undo' | 'redo' | 'duplicate' }
  | { id: number; type: 'z-order'; kind: 'forward' | 'backward' | 'front' | 'back' }
  | { id: number; type: 'style'; patch: StylePatch; reset?: boolean }
  | { id: number; type: 'set-bounds'; bounds: Partial<Bounds>; keepRatio: boolean }
  | { id: number; type: 'insert-text'; text?: string; x?: number; y?: number; fontSize?: number }
  | { id: number; type: 'insert-shape'; shape: 'rect' | 'round-rect' | 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow'; x?: number; y?: number; width?: number; height?: number }
  | { id: number; type: 'apply-intent'; objects: IntentObject[] }
  | { id: number; type: 'ai-actions'; actions: AiCanvasAction[]; targetIds?: string[] }

type AiCanvasActionBase =
  | { type: 'move'; dx: number; dy: number }
  | { type: 'resize'; x?: number; y?: number; width?: number; height?: number; keepRatio?: boolean }
  | { type: 'style'; patch: StylePatch }
  | { type: 'shape'; shape: 'circle' }
  | { type: 'add-text'; text: string; x?: number; y?: number; fontSize?: number }
  | { type: 'set-text'; text: string }
  | { type: 'add-shape'; shape: 'rect' | 'round-rect' | 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow'; x?: number; y?: number; width?: number; height?: number; text?: string; fontSize?: number }
  | { type: 'group' | 'ungroup' | 'split-series' | 'hide' | 'show' | 'lock' | 'unlock' | 'undo' | 'redo' | 'duplicate' }
  | { type: 'align'; kind: 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' }
  | { type: 'distribute'; axis: 'horizontal' | 'vertical' }
  | { type: 'z-order'; kind: 'forward' | 'backward' | 'front' | 'back' }

export type AiCanvasAction = AiCanvasActionBase & { targetIds?: string[] }

export type StylePatch = { [K in keyof ObjectStyle]?: ObjectStyle[K] | null }

type Props = {
  svgText: string
  filePath?: string
  loadToken?: number
  selectedIds: string[]
  onSelectionChange: (ids: string[]) => void
  onObjectsChange: (objects: IntentObject[]) => void
  onCanvasReady?: (loadToken: number, objects: IntentObject[]) => void
  onCommandComplete?: (commandId: number) => void
  onSelectionMetricsChange: (bounds: Bounds | null) => void
  onEdit: (edit: IntentEdit) => void
  onRequestInspector?: () => void
  onRequestAI?: () => void
  hasLinkedData?: boolean
  onRequestData?: () => void
  zoom: number
  onZoomChange: (zoom: number) => void
  fitSignal: number
  command?: CanvasCommand
  intent: VisualIntentDocument
}

type Point = { x: number; y: number }
type ClientBox = { left: number; top: number; right: number; bottom: number; width: number; height: number }
type SvgBox = { x: number; y: number; width: number; height: number }
type TextEditor = { id: string; value: string; left: number; top: number; width: number; height: number }
type Snapshot = IntentObject[]
type AggregateSpatialGroup = {
  parent: Element
  family: string
  ownerIds: string[]
  sourceIndices: number[]
  xs: number[]
  ys: number[]
}
type AggregateSpatialIndex = {
  groups: AggregateSpatialGroup[]
  byParent: WeakMap<Element, Map<string, AggregateSpatialGroup>>
  nodesBySource: Array<SVGElement | undefined>
}

type MoveAction = {
  type: 'move'
  pointerId: number
  start: Point
  ids: string[]
  before: Record<string, Matrix6>
  beforeBounds: Record<string, Bounds>
}

type ResizeAction = {
  type: 'resize'
  pointerId: number
  handle: ResizeHandle
  box: SvgBox
  ids: string[]
  before: Record<string, Matrix6>
  beforeBounds: Record<string, Bounds>
  keepRatio: boolean
}

type PanAction = {
  type: 'pan'
  pointerId: number
  x: number
  y: number
  scrollLeft: number
  scrollTop: number
}

type MarqueeAction = {
  type: 'marquee'
  pointerId: number
  startX: number
  startY: number
  additive: boolean
  base: string[]
}

type CanvasAction = MoveAction | ResizeAction | PanAction | MarqueeAction
type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

const NS = 'http://www.w3.org/2000/svg'
// Color-only grouping is only a fallback heuristic. Keep it intentionally
// conservative so network edges, contour lines and other repeated same-color
// primitives do not collapse into one giant pseudo-series.
const MAX_SEMANTIC_SERIES_MEMBERS = 64
const DENSE_POINT_THRESHOLD = 320
const LARGE_FIGURE_THRESHOLD = 4000
const LARGE_LAYER_MIN_MEMBERS = 2
const LARGE_LAYER_CHUNK_SIZE = 800

function classify(node: Element, i: number) {
  const tag = node.tagName.toLowerCase()
  const id = node.getAttribute('id')
  if (id) return id
  if (tag === 'g' && node.querySelector('text')) return `文字 / 标签组 ${i + 1}`
  if (tag === 'g') return `图形组 ${i + 1}`
  if (tag === 'path') return `路径 ${i + 1}`
  if (tag === 'rect') return `矩形 ${i + 1}`
  if (tag === 'text') return `文字 ${i + 1}`
  return `${tag} ${i + 1}`
}

function svgNumber(node: Element, name: string, fallback = 0) {
  const value = Number.parseFloat(node.getAttribute(name) || '')
  return Number.isFinite(value) ? value : fallback
}

function styleValue(node: Element, property: string) {
  const direct = node.getAttribute(property)
  if (direct) return direct
  const style = node.getAttribute('style') || ''
  const match = style.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'i'))
  return match?.[1]?.trim() || ''
}

function colorChannels(value?: string | null) {
  const text = (value || '').trim().toLowerCase()
  if (!text || text === 'none' || text === 'transparent') return null
  if (text === 'white') return [255, 255, 255]
  if (text === 'black') return [0, 0, 0]
  const rgb = text.match(/rgba?\(([^)]+)\)/)
  if (rgb) {
    const parts = rgb[1].split(',').slice(0, 3).map((part) => {
      const trimmed = part.trim()
      const number = Number.parseFloat(trimmed)
      return trimmed.includes('%') ? number * 2.55 : number
    })
    if (parts.every(Number.isFinite)) return parts as [number, number, number]
  }
  const hex = text.match(/^#([0-9a-f]{6})$/i)
  if (hex) return [0, 2, 4].map((i) => Number.parseInt(hex[1].slice(i, i + 2), 16)) as [number, number, number]
  const shortHex = text.match(/^#([0-9a-f]{3})$/i)
  if (shortHex) return shortHex[1].split('').map((part) => Number.parseInt(part + part, 16)) as [number, number, number]
  return null
}

function isNeutralColor(value?: string | null) {
  const channels = colorChannels(value)
  if (!channels) return true
  return Math.max(...channels) - Math.min(...channels) < 18
}

function dataColorKey(node: Element) {
  const tag = node.tagName.toLowerCase()
  if (!['path', 'line', 'polyline', 'circle', 'ellipse', 'polygon', 'rect', 'use'].includes(tag)) return ''
  const stroke = styleValue(node, 'stroke')
  const fill = styleValue(node, 'fill')
  if (stroke && stroke !== 'none' && !isNeutralColor(stroke)) return stroke.trim().toLowerCase()
  if (fill && fill !== 'none' && !isNeutralColor(fill)) return fill.trim().toLowerCase()
  return ''
}

function isVisibleLightFill(node: Element) {
  const fill = styleValue(node, 'fill')
  const channels = colorChannels(fill)
  if (!channels) return false
  return channels.every((value) => value >= 238)
}

function coverageBounds(node: Element): SvgBox | null {
  const tag = node.tagName.toLowerCase()
  if (tag === 'rect') {
    const widthAttr = node.getAttribute('width') || ''
    const heightAttr = node.getAttribute('height') || ''
    if (widthAttr.trim() === '100%' && heightAttr.trim() === '100%') return { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY }
    const width = svgNumber(node, 'width')
    const height = svgNumber(node, 'height')
    return width > 0 && height > 0 ? { x: svgNumber(node, 'x'), y: svgNumber(node, 'y'), width, height } : null
  }
  if (tag === 'polygon') {
    const values = (node.getAttribute('points') || '').match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) || []
    if (values.length < 6) return null
    const xs = values.filter((_, index) => index % 2 === 0)
    const ys = values.filter((_, index) => index % 2 === 1)
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
  }
  if (tag === 'path') {
    const d = node.getAttribute('d') || ''
    if (/[AaCcQqSsTt]/.test(d)) return null
    const values = d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) || []
    if (values.length < 6) return null
    const xs = values.filter((_, index) => index % 2 === 0)
    const ys = values.filter((_, index) => index % 2 === 1)
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
  }
  return null
}

function coverageRole(node: Element, viewX: number, viewY: number, viewWidth: number, viewHeight: number) {
  if (!isVisibleLightFill(node)) return null
  const box = coverageBounds(node)
  if (!box) return null
  if (!Number.isFinite(box.width) || !Number.isFinite(box.height)) return 'canvas'
  const coversCanvas =
    box.x <= viewX + viewWidth * 0.03 &&
    box.y <= viewY + viewHeight * 0.03 &&
    box.x + box.width >= viewX + viewWidth * 0.97 &&
    box.y + box.height >= viewY + viewHeight * 0.97
  if (coversCanvas) return 'canvas'
  const ratio = (box.width * box.height) / Math.max(1, viewWidth * viewHeight)
  return ratio >= 0.22 ? 'panel' : null
}

function quickNodeBounds(node: Element): SvgBox | null {
  const tag = node.tagName.toLowerCase()
  if (tag === 'circle') {
    const r = svgNumber(node, 'r')
    return { x: svgNumber(node, 'cx') - r, y: svgNumber(node, 'cy') - r, width: r * 2, height: r * 2 }
  }
  if (tag === 'ellipse') {
    const rx = svgNumber(node, 'rx')
    const ry = svgNumber(node, 'ry')
    return { x: svgNumber(node, 'cx') - rx, y: svgNumber(node, 'cy') - ry, width: rx * 2, height: ry * 2 }
  }
  if (tag === 'line') {
    const x1 = svgNumber(node, 'x1')
    const x2 = svgNumber(node, 'x2')
    const y1 = svgNumber(node, 'y1')
    const y2 = svgNumber(node, 'y2')
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
  }
  if (tag === 'use') {
    const x = svgNumber(node, 'x')
    const y = svgNumber(node, 'y')
    return { x: x - 3, y: y - 3, width: 6, height: 6 }
  }
  return coverageBounds(node)
}

function unionQuickBounds(nodes: Element[], fallback: SvgBox): SvgBox {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const node of nodes) {
    const box = quickNodeBounds(node)
    if (!box) continue
    left = Math.min(left, box.x)
    top = Math.min(top, box.y)
    right = Math.max(right, box.x + box.width)
    bottom = Math.max(bottom, box.y + box.height)
  }
  if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(right) || !Number.isFinite(bottom)) return fallback
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }
}

function parseAndWrap(svgText: string) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const root = doc.documentElement as unknown as SVGSVGElement
  if (root.querySelector('parsererror')) throw new Error('SVG parse failed')
  if (!root.getAttribute('viewBox')) {
    const width = Number.parseFloat(root.getAttribute('width') || '960')
    const height = Number.parseFloat(root.getAttribute('height') || '640')
    root.setAttribute('viewBox', `0 0 ${width || 960} ${height || 640}`)
  }
  const [viewX = 0, viewY = 0, viewWidth = 960, viewHeight = 640] = (root.getAttribute('viewBox') || '0 0 960 640').split(/\s+/).map(Number)
  const editable = collectEditableSvgNodes(root)
  const visual = editable.map((item) => item.node)
  const objects: IntentObject[] = []
  const largeFigureMode = visual.length >= LARGE_FIGURE_THRESHOLD
  const lineageSourceIdsForNode = (node: Element) => {
    const ids: string[] = []
    let current: Element | null = node
    while (current && current !== root) {
      const explicit = current.getAttribute('data-vib-lineage')
      const sourceId = current.getAttribute('id')
      if (explicit?.trim()) ids.push(explicit.trim())
      if (sourceId?.trim()) ids.push(sourceId.trim())
      current = current.parentElement
    }
    return Array.from(new Set(ids))
  }

  const nodeInfo = (node: Element) => {
    const tag = node.tagName.toLowerCase()
    const intrinsicMarker = tag === 'circle' || tag === 'ellipse' || tag === 'use'
    const backgroundKind = ['rect', 'polygon', 'path'].includes(tag)
      ? coverageRole(node, viewX, viewY, viewWidth, viewHeight)
      : null
    const fill = styleValue(node, 'fill')
    // Large marker clouds are already unambiguously data by structure. Avoid
    // doing stroke/fill colour parsing 50k–100k times merely to rediscover it.
    const color = largeFigureMode && intrinsicMarker ? '' : dataColorKey(node)
    const filledRect = tag === 'rect' && !backgroundKind && Boolean(fill && fill !== 'none' && fill !== 'transparent')
    const isData = Boolean(color) || intrinsicMarker || filledRect
    const mayContainChildren = tag === 'g' || tag === 'svg' || tag === 'a'
    const hasLiveText = tag === 'text' || (mayContainChildren && node.querySelector('text') !== null)
    const hasGlyphText = !hasLiveText && mayContainChildren && node.querySelector('use') !== null
    const isText = hasLiveText || hasGlyphText
    const isGrid = Boolean(node.getAttribute('clip-path')) && (() => {
      const candidate = tag === 'g' ? node.querySelector('path, line') : node
      const stroke = candidate ? styleValue(candidate, 'stroke') : ''
      return Boolean(stroke && isNeutralColor(stroke) && (candidate?.getAttribute('stroke-dasharray') || candidate?.getAttribute('style')?.includes('dash')))
    })()
    return { backgroundKind, color, tag, fill, isData, hasLiveText, hasGlyphText, isText, isGrid }
  }

  const wrapSingle = (node: Element, i: number, semanticGroupId?: string, seriesLabel?: number) => {
    const wrapper = doc.createElementNS(NS, 'g')
    const objectId = `obj-${i}`
    const label = classify(node, i)
    const identity = identityForNode(node, i)
    const info = nodeInfo(node)
    wrapper.setAttribute('data-vib-object', objectId)
    wrapper.setAttribute('data-vib-label', label)
    wrapper.setAttribute('class', 'vib-object')
    node.replaceWith(wrapper)
    wrapper.appendChild(node)
    const interactionRole: IntentObject['interactionRole'] = info.backgroundKind
      ? 'background'
      : info.isData
        ? 'data'
        : info.isText
          ? 'text'
          : info.isGrid
            ? 'grid'
            : 'other'
    wrapper.dataset.vibRole = interactionRole
    if (semanticGroupId) wrapper.dataset.vibSemanticGroup = semanticGroupId
    objects.push({
      id: objectId,
      sourceIndex: i,
      stackOrder: i,
      sourcePath: editable[i]?.sourcePath,
      sourceId: node.getAttribute('id') || undefined,
      lineageSourceIds: lineageSourceIdsForNode(node),
      label: info.backgroundKind === 'canvas' ? '画布背景' : info.backgroundKind === 'panel' ? '面板背景' : info.isData ? `数据系列 ${seriesLabel || 1} · ${label}` : label,
      tag: info.tag,
      matrix: identityMatrix(),
      hidden: false,
      locked: Boolean(info.backgroundKind),
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      identityKeys: identity.identityKeys,
      semanticRole: info.backgroundKind === 'canvas' ? '画布背景' : info.backgroundKind === 'panel' ? '面板背景' : info.isData ? '数据系列' : identity.semanticRole,
      semanticGroupId,
      interactionRole,
      textContent: node.textContent?.replace(/\s+/g, ' ').trim() || undefined,
      textMode: info.hasLiveText ? 'text' : info.hasGlyphText ? 'glyph' : undefined,
    })
  }

  if (largeFigureMode) {
    type PendingLayer = { parent: Element; family: string; indices: number[] }
    let pending: PendingLayer | null = null
    const flushPending = () => {
      if (!pending) return
      const { indices, parent } = pending
      if (indices.length < LARGE_LAYER_MIN_MEMBERS) {
        indices.forEach((index) => wrapSingle(visual[index], index))
        pending = null
        return
      }
      const firstIndex = indices[0]
      const wrapper = doc.createElementNS(NS, 'g')
      const objectId = `obj-${firstIndex}`
      wrapper.setAttribute('data-vib-object', objectId)
      wrapper.setAttribute('data-vib-label', `数据图层 · ${indices.length} 个对象`)
      wrapper.setAttribute('data-vib-role', 'data')
      wrapper.setAttribute('data-vib-aggregate-count', String(indices.length))
      wrapper.setAttribute('class', 'vib-object vib-aggregate-layer')
      const memberNodes = indices.map((index) => visual[index])
      memberNodes.forEach((node, memberOffset) => {
        const sourceIndex = indices[memberOffset]
        node.setAttribute('data-vib-owner', objectId)
        node.setAttribute('data-vib-source-index', String(sourceIndex))
      })
      const layerBounds = unionQuickBounds(memberNodes, { x: viewX, y: viewY, width: viewWidth, height: viewHeight })
      const boundsProxy = doc.createElementNS(NS, 'rect')
      boundsProxy.setAttribute('x', String(layerBounds.x))
      boundsProxy.setAttribute('y', String(layerBounds.y))
      boundsProxy.setAttribute('width', String(layerBounds.width))
      boundsProxy.setAttribute('height', String(layerBounds.height))
      boundsProxy.setAttribute('fill', 'none')
      boundsProxy.setAttribute('stroke', 'none')
      boundsProxy.setAttribute('pointer-events', 'none')
      wrapper.appendChild(boundsProxy)
      parent.appendChild(wrapper)
      objects.push({
        id: objectId,
        sourceIndex: firstIndex,
        stackOrder: firstIndex,
        sourceIndices: [...indices],
        aggregateCount: indices.length,
        aggregateKind: 'data-layer',
        lineageSourceIds: lineageSourceIdsForNode(parent),
        label: `数据图层 · ${indices.length} 个对象`,
        tag: 'g',
        matrix: identityMatrix(),
        hidden: false,
        locked: false,
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        identityKeys: [`aggregate:${firstIndex}:${indices.at(-1)}`],
        semanticRole: '数据图层',
        interactionRole: 'data',
      })
      pending = null
    }
    visual.forEach((node, index) => {
      const info = nodeInfo(node)
      const primitive = ['circle', 'ellipse', 'use', 'rect', 'path', 'polygon', 'line', 'polyline'].includes(info.tag)
      const candidate = primitive && !info.backgroundKind && !info.isText && !info.isGrid
      if (!candidate || !node.parentElement) {
        flushPending()
        wrapSingle(node, index)
        return
      }
      const family = info.tag === 'circle' || info.tag === 'ellipse' || info.tag === 'use'
        ? 'marker'
        : (info.fill && info.fill !== 'none' && info.fill !== 'transparent')
          ? 'filled'
          : 'stroke'
      if (!pending || pending.parent !== node.parentElement || pending.family !== family || pending.indices.length >= LARGE_LAYER_CHUNK_SIZE) {
        flushPending()
        pending = { parent: node.parentElement, family, indices: [index] }
      } else {
        pending.indices.push(index)
      }
    })
    flushPending()
  }

  const colorMembers = new Map<string, number[]>()
  if (!largeFigureMode) visual.forEach((node, index) => {
    const color = dataColorKey(node)
    if (!color) return
    colorMembers.set(color, [...(colorMembers.get(color) || []), index])
  })
  const seriesKeys = new Map<string, string>()
  const seriesLabels = new Map<string, number>()
  let seriesNo = 0
  if (!largeFigureMode) colorMembers.forEach((members, color) => {
    // Color-only grouping is only safe for the classic "one continuous line +
    // marker points" shape. Forest-plot confidence intervals, network edges,
    // contour lines and dense scatters commonly repeat one color but are not one
    // direct-manipulation unit.
    if (members.length < 2 || members.length > MAX_SEMANTIC_SERIES_MEMBERS) return
    const tags = members.map((index) => visual[index]?.tagName.toLowerCase())
    const continuous = tags.filter((tag) => tag === 'path' || tag === 'polyline').length
    const markers = tags.filter((tag) => tag === 'circle' || tag === 'ellipse' || tag === 'use').length
    const filledPaths = members.filter((index) => {
      const node = visual[index]
      if (node?.tagName.toLowerCase() !== 'path') return false
      const fill = styleValue(node, 'fill')
      return Boolean(fill && fill !== 'none' && fill !== 'transparent')
    }).length
    const openPaths = members.filter((index) => {
      const node = visual[index]
      if (!node || !['path', 'polyline'].includes(node.tagName.toLowerCase())) return false
      const fill = styleValue(node, 'fill')
      return !fill || fill === 'none' || fill === 'transparent'
    }).length
    const classicVectorSeries = continuous === 1 && markers === members.length - 1
    const baseRSegmentSeries = markers === 0 && filledPaths >= 2 && openPaths === filledPaths - 1 && filledPaths + openPaths === members.length
    if (!classicVectorSeries && !baseRSegmentSeries) return
    seriesNo += 1
    seriesKeys.set(color, `data-series-${seriesNo}`)
    seriesLabels.set(color, seriesNo)
  })

  if (!largeFigureMode) visual.forEach((node, i) => {
    const color = dataColorKey(node)
    wrapSingle(node, i, color ? seriesKeys.get(color) : undefined, color ? seriesLabels.get(color) : undefined)
  })

  const firstObject = Array.from(root.children).find((child) => child.hasAttribute('data-vib-object')) || null
  const backgroundWrappers = Array.from(root.children).filter((child) => child.getAttribute('data-vib-role') === 'background')
  if (firstObject) backgroundWrappers.reverse().forEach((wrapper) => root.insertBefore(wrapper, firstObject))

  const hitLayer = doc.createElementNS(NS, 'g')
  hitLayer.setAttribute('data-vib-hit-layer', 'true')
  const densePointCount = objects.filter((object) => object.interactionRole === 'data' && (object.tag === 'circle' || object.tag === 'ellipse' || object.tag === 'use')).length
  const densePointMode = densePointCount >= DENSE_POINT_THRESHOLD
  const denseFilledShapeCount = objects.filter((object) => object.interactionRole === 'data' && (object.tag === 'path' || object.tag === 'polygon' || object.tag === 'rect')).length
  const denseFilledShapeMode = denseFilledShapeCount >= 300
  objects.filter((object) => object.interactionRole === 'data').forEach((object) => {
    const wrapper = root.querySelector(`[data-vib-object="${object.id}"]`) as SVGGElement | null
    const source = wrapper?.firstElementChild as SVGElement | null
    if (!source || !['path', 'line', 'polyline', 'circle', 'ellipse', 'polygon', 'use'].includes(source.tagName.toLowerCase())) return
    if (densePointMode && ['circle', 'ellipse', 'use'].includes(source.tagName.toLowerCase())) return
    if (denseFilledShapeMode && ['path', 'polygon'].includes(source.tagName.toLowerCase())) {
      const fill = styleValue(source, 'fill')
      if (fill && fill !== 'none' && fill !== 'transparent') return
    }
    const proxyGroup = doc.createElementNS(NS, 'g')
    proxyGroup.setAttribute('data-vib-hit-target', object.id)
    proxyGroup.setAttribute('data-vib-hit-proxy', 'true')
    proxyGroup.setAttribute('data-vib-hit-kind', 'data')
    const proxy = source.cloneNode(false) as SVGElement
    proxy.removeAttribute('id')
    proxy.removeAttribute('style')
    proxy.setAttribute('fill', 'transparent')
    proxy.setAttribute('fill-opacity', '0')
    proxy.setAttribute('stroke', 'transparent')
    proxy.setAttribute('stroke-opacity', '0')
    const tag = proxy.tagName.toLowerCase()
    if (tag === 'circle') {
      proxy.setAttribute('r', String(Math.max(9, svgNumber(source, 'r', 0))))
      proxy.setAttribute('pointer-events', 'all')
    } else if (tag === 'ellipse') {
      proxy.setAttribute('rx', String(Math.max(9, svgNumber(source, 'rx', 0))))
      proxy.setAttribute('ry', String(Math.max(9, svgNumber(source, 'ry', 0))))
      proxy.setAttribute('pointer-events', 'all')
    } else if (tag === 'use') {
      const circle = doc.createElementNS(NS, 'circle')
      circle.setAttribute('cx', String(svgNumber(source, 'x', 0)))
      circle.setAttribute('cy', String(svgNumber(source, 'y', 0)))
      circle.setAttribute('r', '9')
      circle.setAttribute('fill', 'transparent')
      circle.setAttribute('fill-opacity', '0')
      circle.setAttribute('stroke', 'transparent')
      circle.setAttribute('stroke-opacity', '0')
      circle.setAttribute('pointer-events', 'all')
      proxyGroup.appendChild(circle)
      hitLayer.appendChild(proxyGroup)
      return
    } else if (tag === 'polygon') {
      proxy.setAttribute('stroke-width', String(Math.max(14, Number.parseFloat(styleValue(source, 'stroke-width') || '1') + 12)))
      proxy.setAttribute('pointer-events', 'all')
    } else if (tag === 'path' && styleValue(source, 'fill') && styleValue(source, 'fill') !== 'none' && styleValue(source, 'fill') !== 'transparent') {
      proxy.setAttribute('stroke-width', String(Math.max(8, Number.parseFloat(styleValue(source, 'stroke-width') || '1') + 6)))
      proxy.setAttribute('pointer-events', 'all')
    } else {
      proxy.setAttribute('stroke-width', String(Math.max(14, Number.parseFloat(styleValue(source, 'stroke-width') || '1') + 12)))
      proxy.setAttribute('pointer-events', 'stroke')
    }
    proxyGroup.appendChild(proxy)
    hitLayer.appendChild(proxyGroup)
  })
  if (hitLayer.childElementCount) root.appendChild(hitLayer)

  root.removeAttribute('width')
  root.removeAttribute('height')
  root.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  return {
    markup: new XMLSerializer().serializeToString(root),
    objects,
    sourcePaths: editable.map((item) => item.sourcePath),
    viewBox: root.getAttribute('viewBox') || '0 0 960 640',
  }
}

function cloneSnapshot(objects: IntentObject[]): Snapshot {
  // IntentObject updates in this component are immutable.  History therefore
  // only needs a new array shell: unchanged objects can be structurally shared
  // across snapshots instead of deep-cloning thousands of matrices/styles on
  // every small edit.
  return [...objects]
}

function circlePath(bounds: Bounds) {
  const radius = Math.max(0.5, Math.min(bounds.width, bounds.height) / 2)
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  const x1 = cx - radius
  const x2 = cx + radius
  return `M ${x1} ${cy} A ${radius} ${radius} 0 1 0 ${x2} ${cy} A ${radius} ${radius} 0 1 0 ${x1} ${cy} Z`
}

function rememberAttr(node: Element, name: string) {
  const key = `vibOriginal${name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())}`
  const dataset = (node as SVGElement).dataset as DOMStringMap
  if (dataset[key] === undefined) dataset[key] = node.hasAttribute(name) ? node.getAttribute(name) || '' : '__none__'
  return { key, value: dataset[key] }
}

function restoreAttr(node: Element, name: string) {
  const { value } = rememberAttr(node, name)
  if (value === '__none__') node.removeAttribute(name)
  else node.setAttribute(name, value || '')
}

function styleMemoryKey(property: string) {
  return `vibOriginalStyle${property.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())}`
}

function setRememberedStyle(node: SVGElement, property: string, value?: string | number) {
  const key = styleMemoryKey(property)
  const dataset = node.dataset as DOMStringMap
  if (dataset[key] === undefined) dataset[key] = node.style.getPropertyValue(property) || '__none__'
  if (value === undefined || value === null || value === '') {
    if (dataset[key] === '__none__') node.style.removeProperty(property)
    else node.style.setProperty(property, dataset[key] || '')
    return
  }
  node.style.setProperty(property, String(value))
}

function primaryShape(wrapper: SVGGElement) {
  const source = wrapper.firstElementChild as SVGElement | null
  if (!source) return null
  const tag = source.tagName.toLowerCase()
  if (tag === 'rect' || tag === 'path') return source
  const shapes = Array.from(source.querySelectorAll<SVGElement>('rect, path'))
  return shapes.length === 1 ? shapes[0] : null
}

function applyShapeGeometry(shape: SVGElement, geometry: GeometryOverride | undefined, bounds: Bounds) {
  const tag = shape.tagName.toLowerCase()
  if (tag === 'path') {
    if (geometry?.type === 'circle') {
      rememberAttr(shape, 'd')
      shape.setAttribute('d', circlePath(bounds))
    } else {
      restoreAttr(shape, 'd')
    }
    return
  }
  if (tag === 'rect') {
    ;['x', 'y', 'width', 'height', 'rx', 'ry'].forEach((name) => rememberAttr(shape, name))
    if (geometry?.type === 'circle') {
      const size = Math.max(1, Math.min(bounds.width, bounds.height))
      const x = bounds.x + (bounds.width - size) / 2
      const y = bounds.y + (bounds.height - size) / 2
      shape.setAttribute('x', String(x))
      shape.setAttribute('y', String(y))
      shape.setAttribute('width', String(size))
      shape.setAttribute('height', String(size))
      shape.setAttribute('rx', String(size / 2))
      shape.setAttribute('ry', String(size / 2))
    } else {
      ;['x', 'y', 'width', 'height', 'rx', 'ry'].forEach((name) => restoreAttr(shape, name))
    }
  }
}

function applyGeometryOverride(wrapper: SVGGElement, geometry: GeometryOverride | undefined, bounds: Bounds) {
  const shape = primaryShape(wrapper)
  if (!shape) return
  applyShapeGeometry(shape, geometry, bounds)
}

function hasRememberedGeometry(node: SVGElement) {
  return node.dataset.vibOriginalD !== undefined || node.dataset.vibOriginalX !== undefined
}

function applyAggregateMemberGeometry(node: SVGElement, geometry?: GeometryOverride, storedBounds?: Bounds) {
  const tag = node.tagName.toLowerCase()
  if (!['path', 'rect'].includes(tag)) return
  if (!geometry && !hasRememberedGeometry(node)) return
  if (tag === 'path') restoreAttr(node, 'd')
  else ['x', 'y', 'width', 'height', 'rx', 'ry'].forEach((name) => restoreAttr(node, name))
  const bounds = storedBounds || quickNodeBounds(node)
  if (!bounds) return
  applyShapeGeometry(node, geometry, bounds)
}

function matrixChanged(a?: Matrix6, b?: Matrix6) {
  if (!a || !b) return false
  return a.a !== b.a || a.b !== b.b || a.c !== b.c || a.d !== b.d || a.e !== b.e || a.f !== b.f
}

function editableStateChanged(a?: IntentObject, b?: IntentObject) {
  if (!a || !b) return a !== b
  if (matrixChanged(a.matrix, b.matrix)) return true
  if (a.hidden !== b.hidden || a.locked !== b.locked || a.groupId !== b.groupId || a.semanticGroupId !== b.semanticGroupId || a.stackOrder !== b.stackOrder) return true
  if (a.textContent !== b.textContent || a.textEdited !== b.textEdited) return true
  if (a.geometry?.type !== b.geometry?.type) return true
  const styleKeys: (keyof ObjectStyle)[] = ['fontFamily', 'fontSize', 'textColor', 'fill', 'stroke', 'strokeWidth']
  return styleKeys.some((key) => a.style?.[key] !== b.style?.[key])
}

function matrixFromDom(wrapper: SVGGElement): Matrix6 {
  const consolidated = wrapper.transform.baseVal.consolidate()
  const m = consolidated?.matrix
  if (!m) return identityMatrix()
  return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f }
}

function domMatrix(m: Matrix6) {
  return new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f])
}

function matrixFromDomMatrix(m: DOMMatrix): Matrix6 {
  return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f }
}

function multiplyMatrices(left: Matrix6, right: Matrix6) {
  return matrixFromDomMatrix(domMatrix(left).multiply(domMatrix(right)))
}

function cleanMatrixNumber(value: number) {
  if (Math.abs(value) < 1e-10) return 0
  const rounded = Math.round(value)
  return Math.abs(value - rounded) < 1e-10 ? rounded : value
}

function relativeMatrix(base: Matrix6, target: Matrix6) {
  try {
    const relative = matrixFromDomMatrix(domMatrix(base).inverse().multiply(domMatrix(target)))
    return {
      a: cleanMatrixNumber(relative.a),
      b: cleanMatrixNumber(relative.b),
      c: cleanMatrixNumber(relative.c),
      d: cleanMatrixNumber(relative.d),
      e: cleanMatrixNumber(relative.e),
      f: cleanMatrixNumber(relative.f),
    }
  } catch {
    return { ...target }
  }
}

const DATA_STYLE_KEYS = ['fill', 'stroke', 'strokeWidth'] as const

function dataStyleDifference(base?: ObjectStyle, target?: ObjectStyle) {
  const diff: ObjectStyle = {}
  const reset: Array<(typeof DATA_STYLE_KEYS)[number]> = []
  DATA_STYLE_KEYS.forEach((key) => {
    if (target?.[key] === base?.[key]) return
    if (target?.[key] === undefined && base?.[key] !== undefined) {
      reset.push(key)
      return
    }
    if (target?.[key] !== undefined) Object.assign(diff, { [key]: target[key] })
  })
  return {
    style: Object.keys(diff).length ? diff : undefined,
    styleReset: reset.length ? reset : undefined,
  }
}

function dataOverrideStyle(base?: ObjectStyle, override?: AggregateMemberOverride) {
  if (!base && !override?.style) return undefined
  const effective: ObjectStyle = { ...(base || {}) }
  override?.styleReset?.forEach((key) => delete effective[key])
  if (override?.style) Object.assign(effective, override.style)
  return Object.keys(effective).length ? effective : undefined
}

export default function VisualCanvas({
  svgText,
  loadToken = 0,
  selectedIds,
  onSelectionChange,
  onObjectsChange,
  onCanvasReady,
  onCommandComplete,
  onSelectionMetricsChange,
  onEdit,
  onRequestInspector,
  onRequestAI,
  hasLinkedData,
  onRequestData,
  zoom,
  onZoomChange,
  fitSignal,
  command,
  intent,
}: Props) {
  const parsed = useMemo(() => parseAndWrap(svgText), [svgText, loadToken])
  const scrollRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const svgHostRef = useRef<HTMLDivElement>(null)
  const actionRef = useRef<CanvasAction | null>(null)
  const objectsRef = useRef<IntentObject[]>(parsed.objects)
  const selectedRef = useRef<string[]>(selectedIds)
  const historyRef = useRef<Snapshot[]>([])
  const futureRef = useRef<Snapshot[]>([])
  const spaceDownRef = useRef(false)
  const wrapperCacheRef = useRef<Map<string, SVGGElement>>(new Map())
  const hitCacheRef = useRef<Map<string, SVGGElement>>(new Map())
  const aggregateDirtyRef = useRef<Set<string>>(new Set())
  const aggregateSpatialRef = useRef<AggregateSpatialIndex | null>(null)
  const selectionDomRef = useRef<Set<string>>(new Set())
  const textEditorRef = useRef<TextEditor | null>(null)
  const syntheticClickRef = useRef<{ id: string; at: number; x: number; y: number } | null>(null)
  const keyboardNudgeRef = useRef<{
    idsKey: string
    before: Record<string, Matrix6>
    beforeBounds: Record<string, Bounds>
    dx: number
    dy: number
    timer: number | null
  } | null>(null)
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  const [textEditor, setTextEditor] = useState<TextEditor | null>(null)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; id: string; ownerId?: string; sourceIndex?: number; memberLabel?: string } | null>(null)

  const viewBox = parsed.viewBox
  const [vbX = 0, vbY = 0, vbW = 960, vbH = 640] = viewBox.split(/\s+/).map(Number)
  const densePointMode = useMemo(
    () => parsed.objects.filter((object) => object.interactionRole === 'data' && (object.tag === 'circle' || object.tag === 'ellipse' || object.tag === 'use')).length >= DENSE_POINT_THRESHOLD,
    [parsed.objects],
  )

  useLayoutEffect(() => {
    if (svgHostRef.current) {
      svgHostRef.current.innerHTML = parsed.markup
      const svg = svgHostRef.current.querySelector('svg')
      wrapperCacheRef.current = new Map(Array.from(svg?.querySelectorAll<SVGGElement>('[data-vib-object]') || []).map((wrapper) => [wrapper.dataset.vibObject || '', wrapper]))
      hitCacheRef.current = new Map(Array.from(svg?.querySelectorAll<SVGGElement>('[data-vib-hit-target]') || []).map((wrapper) => [wrapper.dataset.vibHitTarget || '', wrapper]))
      aggregateDirtyRef.current = new Set()
      aggregateSpatialRef.current = null
      selectionDomRef.current = new Set()
    }
  }, [parsed.markup, loadToken])

  useLayoutEffect(() => {
    selectedRef.current = selectedIds
    applySelectionState(selectedIds)
    updateSelectionBox()
  }, [selectedIds])

  useLayoutEffect(() => {
    if (keyboardNudgeRef.current?.timer !== null && keyboardNudgeRef.current?.timer !== undefined) {
      window.clearTimeout(keyboardNudgeRef.current.timer)
    }
    keyboardNudgeRef.current = null
    selectedRef.current = []
    const initial = cloneSnapshot(parsed.objects)
    objectsRef.current = initial
    onSelectionChange([])
    applyDomState(initial, [])
    requestAnimationFrame(() => {
      const measured = measureObjects(initial)
      objectsRef.current = measured
      historyRef.current = [cloneSnapshot(measured)]
      futureRef.current = []
      onObjectsChange(measured)
      onCanvasReady?.(loadToken, measured)
      applyDomState(measured, [])
      centerCanvas()
    })
  }, [parsed.markup, loadToken])

  useEffect(() => {
    const onMove = (event: PointerEvent) => handlePointerMove(event)
    const onUp = (event: PointerEvent) => handlePointerUp(event)
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event)
    const onFlushCanvas = () => {
      flushKeyboardNudge()
      const editor = textEditorRef.current
      if (editor) commitTextEdit(editor)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        spaceDownRef.current = false
        scrollRef.current?.classList.remove('space-ready')
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('resize', onResize)
    window.addEventListener('vib:flush-canvas', onFlushCanvas)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('vib:flush-canvas', onFlushCanvas)
    }
  }, [])

  useEffect(() => updateSelectionBox(), [zoom, selectedIds])

  useEffect(() => {
    if (fitSignal > 0) fitCanvas()
  }, [fitSignal])

  useEffect(() => {
    if (!command) return
    runCommand(command)
    requestAnimationFrame(() => requestAnimationFrame(() => onCommandComplete?.(command.id)))
  }, [command])

  function getSvg() {
    return stageRef.current?.querySelector('svg') as SVGSVGElement | null
  }

  function getWrapper(id: string) {
    return wrapperCacheRef.current.get(id) || null
  }

  function createSyntheticChild(object: IntentObject) {
    const spec = object.synthetic
    if (!spec) return null
    const doc = getSvg()?.ownerDocument || document
    if (spec.kind === 'clone') {
      if (!spec.markup?.trim()) return null
      const parsed = new DOMParser().parseFromString(`<svg xmlns="${NS}" xmlns:xlink="http://www.w3.org/1999/xlink">${spec.markup}</svg>`, 'image/svg+xml')
      if (parsed.querySelector('parsererror')) return null
      const source = parsed.documentElement.firstElementChild
      return source ? doc.importNode(source, true) as SVGElement : null
    }
    let child: SVGElement
    if (spec.kind === 'text') {
      const text = doc.createElementNS(NS, 'text')
      text.setAttribute('x', String(spec.x))
      text.setAttribute('y', String(spec.y))
      text.textContent = object.textContent || spec.text || '文本'
      child = text
    } else if (spec.kind === 'rect' || spec.kind === 'round-rect') {
      const rect = doc.createElementNS(NS, 'rect')
      const width = spec.width || 120
      const height = spec.height || 70
      rect.setAttribute('x', String(spec.x))
      rect.setAttribute('y', String(spec.y))
      rect.setAttribute('width', String(width))
      rect.setAttribute('height', String(height))
      if (spec.kind === 'round-rect') {
        const radius = Math.min(width, height) * 0.18
        rect.setAttribute('rx', String(radius))
        rect.setAttribute('ry', String(radius))
      }
      child = rect
    } else if (spec.kind === 'ellipse') {
      const ellipse = doc.createElementNS(NS, 'ellipse')
      const width = spec.width || 120
      const height = spec.height || 70
      ellipse.setAttribute('cx', String(spec.x + width / 2))
      ellipse.setAttribute('cy', String(spec.y + height / 2))
      ellipse.setAttribute('rx', String(width / 2))
      ellipse.setAttribute('ry', String(height / 2))
      child = ellipse
    } else if (spec.kind === 'triangle' || spec.kind === 'diamond') {
      const polygon = doc.createElementNS(NS, 'polygon')
      const width = spec.width || 120
      const height = spec.height || 70
      const points = spec.kind === 'triangle'
        ? `${spec.x + width / 2},${spec.y} ${spec.x + width},${spec.y + height} ${spec.x},${spec.y + height}`
        : `${spec.x + width / 2},${spec.y} ${spec.x + width},${spec.y + height / 2} ${spec.x + width / 2},${spec.y + height} ${spec.x},${spec.y + height / 2}`
      polygon.setAttribute('points', points)
      child = polygon
    } else if (spec.kind === 'arrow') {
      const path = doc.createElementNS(NS, 'path')
      const x2 = spec.x + (spec.width || 140)
      const y2 = spec.y + (spec.height || 0)
      const angle = Math.atan2(y2 - spec.y, x2 - spec.x)
      const head = Math.max(8, Math.min(18, Math.hypot(x2 - spec.x, y2 - spec.y) * 0.12))
      const leftX = x2 - head * Math.cos(angle - Math.PI / 6)
      const leftY = y2 - head * Math.sin(angle - Math.PI / 6)
      const rightX = x2 - head * Math.cos(angle + Math.PI / 6)
      const rightY = y2 - head * Math.sin(angle + Math.PI / 6)
      path.setAttribute('d', `M ${spec.x} ${spec.y} L ${x2} ${y2} M ${x2} ${y2} L ${leftX} ${leftY} M ${x2} ${y2} L ${rightX} ${rightY}`)
      child = path
    } else {
      const line = doc.createElementNS(NS, 'line')
      line.setAttribute('x1', String(spec.x))
      line.setAttribute('y1', String(spec.y))
      line.setAttribute('x2', String(spec.x + (spec.width || 140)))
      line.setAttribute('y2', String(spec.y + (spec.height || 0)))
      child = line
    }
    if (!['text', 'line', 'arrow'].includes(spec.kind)) {
      const group = doc.createElementNS(NS, 'g')
      group.setAttribute('data-vib-shape-with-text', 'true')
      group.appendChild(child)
      const label = doc.createElementNS(NS, 'text')
      const width = spec.width || 120
      const height = spec.height || 70
      label.setAttribute('x', String(spec.x + width / 2))
      label.setAttribute('y', String(spec.y + height / 2))
      label.setAttribute('text-anchor', 'middle')
      label.setAttribute('dominant-baseline', 'middle')
      label.setAttribute('pointer-events', 'none')
      label.setAttribute('data-vib-shape-text', 'true')
      label.textContent = object.textContent || spec.text || ''
      group.appendChild(label)
      return group
    }
    return child
  }

  function standaloneCloneMarkup(object: IntentObject, wrapper: SVGGElement) {
    const svg = getSvg()
    const source = wrapper.firstElementChild as SVGElement | null
    if (!svg || !source || object.aggregateCount) return null
    const doc = source.ownerDocument
    let branch = source.cloneNode(true) as SVGElement
    const inherited = window.getComputedStyle(source)
    ;['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'color', 'text-anchor', 'dominant-baseline'].forEach((property) => {
      if (branch.style.getPropertyValue(property)) return
      const value = inherited.getPropertyValue(property)
      if (value) branch.style.setProperty(property, value)
    })
    const objectTransform = doc.createElementNS(NS, 'g')
    if (matrixChanged(object.matrix, identityMatrix())) objectTransform.setAttribute('transform', matrixToString(object.matrix))
    objectTransform.appendChild(branch)
    branch = objectTransform
    let ancestor = wrapper.parentElement as Element | null
    while (ancestor && ancestor !== (svg as Element)) {
      const shell = ancestor.cloneNode(false) as SVGElement
      Array.from(shell.attributes).forEach((attribute) => {
        if (attribute.name === 'id' || attribute.name.startsWith('data-vib-')) shell.removeAttribute(attribute.name)
      })
      const classes = (shell.getAttribute('class') || '').split(/\s+/).filter((name) => name && !name.startsWith('vib-'))
      if (classes.length) shell.setAttribute('class', classes.join(' '))
      else shell.removeAttribute('class')
      shell.appendChild(branch)
      branch = shell
      ancestor = ancestor.parentElement
    }
    return branch.outerHTML
  }

  function reconcileSyntheticDom(nextObjects: IntentObject[]) {
    const svg = getSvg()
    if (!svg) return
    const wanted = new Map(nextObjects.filter((object) => object.synthetic).map((object) => [object.id, object]))
    Array.from(svg.querySelectorAll<SVGGElement>('[data-vib-synthetic="true"]')).forEach((wrapper) => {
      const id = wrapper.dataset.vibObject || ''
      if (wanted.has(id)) return
      wrapper.remove()
      wrapperCacheRef.current.delete(id)
    })
    const hitLayer = Array.from(svg.children).find((child) => child.getAttribute('data-vib-hit-layer') === 'true') || null
    wanted.forEach((object, id) => {
      let wrapper = getWrapper(id)
      if (!wrapper) {
        wrapper = svg.ownerDocument.createElementNS(NS, 'g')
        wrapper.dataset.vibObject = id
        wrapper.dataset.vibLabel = object.label
        wrapper.dataset.vibRole = object.interactionRole || 'other'
        wrapper.dataset.vibSynthetic = 'true'
        wrapper.setAttribute('class', 'vib-object vib-user-object')
        const child = createSyntheticChild(object)
        if (child) wrapper.appendChild(child)
        svg.insertBefore(wrapper, hitLayer)
        wrapperCacheRef.current.set(id, wrapper)
      } else if (object.synthetic?.kind === 'text') {
        const text = wrapper.querySelector('text')
        if (text) text.textContent = object.textContent || object.synthetic.text || '文本'
      }
    })
  }

  function insertSyntheticObject(kind: 'text' | 'rect' | 'round-rect' | 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow', options: { text?: string; x?: number; y?: number; width?: number; height?: number; fontSize?: number } = {}) {
    const x = Number.isFinite(options.x) ? Number(options.x) : vbX + vbW * 0.42
    const y = Number.isFinite(options.y) ? Number(options.y) : vbY + vbH * 0.42
    const isLinear = kind === 'line' || kind === 'arrow'
    const width = Math.max(1, Number.isFinite(options.width) ? Number(options.width) : (isLinear ? vbW * 0.18 : vbW * 0.16))
    const height = isLinear ? (Number.isFinite(options.height) ? Number(options.height) : 0) : Math.max(1, Number.isFinite(options.height) ? Number(options.height) : vbH * 0.11)
    const id = `user-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const text = options.text?.trim() || '双击编辑文字'
    const shapeCanContainText = kind !== 'text' && !isLinear
    const shapeText = shapeCanContainText ? (options.text?.trim() || '') : undefined
    const object: IntentObject = {
      id,
      sourceIndex: -1,
      stackOrder: Math.max(0, ...objectsRef.current.map((item) => item.stackOrder ?? item.sourceIndex)) + 1,
      label: kind === 'text' ? '用户文字' : kind === 'rect' ? '用户矩形' : kind === 'round-rect' ? '用户圆角矩形' : kind === 'ellipse' ? '用户椭圆' : kind === 'triangle' ? '用户三角形' : kind === 'diamond' ? '用户菱形' : kind === 'arrow' ? '用户箭头' : '用户直线',
      tag: kind === 'text' ? 'text' : kind === 'round-rect' ? 'rect' : (kind === 'triangle' || kind === 'diamond') ? 'polygon' : kind === 'arrow' ? 'path' : kind,
      matrix: identityMatrix(),
      hidden: false,
      locked: false,
      bounds: kind === 'text' ? { x, y: y - (options.fontSize || 18), width: Math.max(80, text.length * (options.fontSize || 18) * 0.7), height: (options.fontSize || 18) * 1.25 } : { x, y, width, height: Math.max(1, height || 1) },
      style: kind === 'text'
        ? { fontFamily: 'Arial', fontSize: options.fontSize || 18, textColor: '#222222' }
        : isLinear
          ? { stroke: '#333333', strokeWidth: 1.5, fill: 'none' }
          : { fill: '#ffffff', stroke: '#333333', strokeWidth: 1, fontFamily: 'Arial', fontSize: options.fontSize || 16, textColor: '#222222' },
      semanticRole: kind === 'text' ? '用户文字' : '用户形状',
      interactionRole: kind === 'text' ? 'text' : 'other',
      textContent: kind === 'text' ? text : shapeText,
      textMode: kind === 'text' || shapeCanContainText ? 'text' : undefined,
      textEdited: kind === 'text' || Boolean(shapeText),
      synthetic: { kind, x, y, width, height, text: kind === 'text' ? text : shapeText },
      identityKeys: [`synthetic:${id}`],
    }
    const next = [...objectsRef.current, object]
    updateObjects(next)
    historyRef.current.push(cloneSnapshot(next))
    if (historyRef.current.length > 80) historyRef.current.shift()
    futureRef.current = []
    onEdit(createEdit('insert', [id], undefined, { [id]: identityMatrix() }, { kind }))
    requestAnimationFrame(() => {
      const measured = measureObjects(objectsRef.current)
      objectsRef.current = measured
      onObjectsChange(measured)
      setSelection([id])
    })
  }

  function duplicateSelection() {
    const selected = objectsRef.current.filter((object) => selectedRef.current.includes(object.id) && !object.locked && !object.aggregateCount)
    if (!selected.length) return
    const groupMap = new Map<string, string>()
    let nextStackOrder = Math.max(0, ...objectsRef.current.map((item) => item.stackOrder ?? item.sourceIndex))
    const duplicates: IntentObject[] = []
    selected.forEach((object) => {
      const wrapper = getWrapper(object.id)
      if (!wrapper) return
      const markup = standaloneCloneMarkup(object, wrapper)
      if (!markup) return
      const id = `user-clone-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      if (object.groupId && !groupMap.has(object.groupId)) groupMap.set(object.groupId, `group-copy-${Date.now()}-${groupMap.size}`)
      const duplicate: IntentObject = {
        ...cloneSnapshot([object])[0],
        id,
        sourceIndex: -1,
        sourcePath: undefined,
        sourceIndices: undefined,
        aggregateCount: undefined,
        aggregateKind: undefined,
        aggregateOwnerId: undefined,
        memberOverrides: undefined,
        sourceId: undefined,
        lineageSourceIds: undefined,
        stackOrder: ++nextStackOrder,
        groupId: object.groupId ? groupMap.get(object.groupId) : undefined,
        semanticGroupId: undefined,
        matrix: { ...identityMatrix(), e: 12, f: 12 },
        hidden: false,
        locked: false,
        style: undefined,
        geometry: undefined,
        label: `复制 · ${object.label}`,
        identityKeys: [`synthetic:${id}`],
        synthetic: { kind: 'clone', x: 0, y: 0, markup },
      }
      duplicates.push(duplicate)
    })
    if (!duplicates.length) return
    const next = [...objectsRef.current, ...duplicates]
    updateObjects(next)
    historyRef.current.push(cloneSnapshot(next))
    if (historyRef.current.length > 80) historyRef.current.shift()
    futureRef.current = []
    const duplicateIds = duplicates.map((object) => object.id)
    onEdit(createEdit('duplicate', duplicateIds, undefined, selectedMatrices(next, duplicateIds), { sourceObjectIds: selected.map((object) => object.id) }))
    requestAnimationFrame(() => {
      const measured = measureObjects(objectsRef.current)
      objectsRef.current = measured
      onObjectsChange(measured)
      setSelection(duplicateIds)
    })
  }

  function parentToRootMatrix(id: string) {
    const svg = getSvg()
    const wrapper = getWrapper(id)
    const parent = wrapper?.parentElement
    if (!svg || !parent || !(parent instanceof SVGGraphicsElement)) return new DOMMatrix()
    const rootCtm = svg.getCTM()
    const parentCtm = parent.getCTM()
    if (!rootCtm || !parentCtm) return new DOMMatrix()
    try {
      const root = new DOMMatrix([rootCtm.a, rootCtm.b, rootCtm.c, rootCtm.d, rootCtm.e, rootCtm.f])
      const local = new DOMMatrix([parentCtm.a, parentCtm.b, parentCtm.c, parentCtm.d, parentCtm.e, parentCtm.f])
      return root.inverse().multiply(local)
    } catch {
      return new DOMMatrix()
    }
  }

  function rootDeltaToLocal(id: string, dx: number, dy: number) {
    const parent = parentToRootMatrix(id)
    try {
      const inverse = parent.inverse()
      const origin = new DOMPoint(0, 0).matrixTransform(inverse)
      const delta = new DOMPoint(dx, dy).matrixTransform(inverse)
      return { x: delta.x - origin.x, y: delta.y - origin.y }
    } catch {
      return { x: dx, y: dy }
    }
  }

  function applyRootTransform(id: string, base: Matrix6, rootTransform: DOMMatrix) {
    const parent = parentToRootMatrix(id)
    try {
      const localTransform = parent.inverse().multiply(rootTransform).multiply(parent)
      const next = localTransform.multiply(domMatrix(base))
      return { a: next.a, b: next.b, c: next.c, d: next.d, e: next.e, f: next.f }
    } catch {
      const next = rootTransform.multiply(domMatrix(base))
      return { a: next.a, b: next.b, c: next.c, d: next.d, e: next.e, f: next.f }
    }
  }

  function aggregateOwnerId(target: Element) {
    return target.closest('[data-vib-owner]')?.getAttribute('data-vib-owner') || undefined
  }

  function aggregateMemberSourceIndex(target: Element) {
    const raw = target.closest('[data-vib-source-index]')?.getAttribute('data-vib-source-index')
    if (raw === null || raw === undefined || raw === '') return undefined
    const value = Number(raw)
    return Number.isInteger(value) ? value : undefined
  }

  function aggregateMemberFamily(node: Element) {
    const tag = node.tagName.toLowerCase()
    if (tag === 'circle' || tag === 'ellipse' || tag === 'use') return 'marker'
    const fill = styleValue(node, 'fill')
    return fill && fill !== 'none' && fill !== 'transparent' ? 'filled' : 'stroke'
  }

  function buildAggregateSpatialIndex() {
    const svg = getSvg()
    if (!svg) return null
    const groups: AggregateSpatialGroup[] = []
    const byParent = new WeakMap<Element, Map<string, AggregateSpatialGroup>>()
    const nodesBySource: Array<SVGElement | undefined> = []
    const members = svg.querySelectorAll<SVGElement>('[data-vib-owner][data-vib-source-index]')
    for (const member of members) {
      const parent = member.parentElement
      if (!parent) continue
      const box = quickNodeBounds(member)
      if (!box) continue
      const family = aggregateMemberFamily(member)
      let familyMap = byParent.get(parent)
      if (!familyMap) {
        familyMap = new Map()
        byParent.set(parent, familyMap)
      }
      let group = familyMap.get(family)
      if (!group) {
        group = { parent, family, ownerIds: [], sourceIndices: [], xs: [], ys: [] }
        familyMap.set(family, group)
        groups.push(group)
      }
      let x = box.x + box.width / 2
      let y = box.y + box.height / 2
      const localTransform = (member as SVGGraphicsElement).transform?.baseVal?.consolidate()?.matrix
      if (localTransform) {
        const nextX = localTransform.a * x + localTransform.c * y + localTransform.e
        const nextY = localTransform.b * x + localTransform.d * y + localTransform.f
        x = nextX
        y = nextY
      }
      const ownerId = member.getAttribute('data-vib-owner') || ''
      const sourceIndex = Number(member.getAttribute('data-vib-source-index'))
      if (!ownerId || !Number.isInteger(sourceIndex)) continue
      nodesBySource[sourceIndex] = member
      group.ownerIds.push(ownerId)
      group.sourceIndices.push(sourceIndex)
      group.xs.push(x)
      group.ys.push(y)
    }
    const index = { groups, byParent, nodesBySource }
    aggregateSpatialRef.current = index
    return index
  }

  function aggregateSpatialIndex() {
    return aggregateSpatialRef.current || buildAggregateSpatialIndex()
  }

  function nearestAggregateMembers(ownerId: string, anchorSourceIndex: number, count: number) {
    const svg = getSvg()
    if (!svg) return []
    const anchor = svg.querySelector<SVGElement>(`[data-vib-owner="${ownerId}"][data-vib-source-index="${anchorSourceIndex}"]`)
    if (!anchor) return []
    const parent = anchor.parentElement
    if (!parent) return []
    const family = aggregateMemberFamily(anchor)
    const index = aggregateSpatialIndex()
    const group = index?.byParent.get(parent)?.get(family)
    if (!group) return []
    const anchorOffset = group.sourceIndices.indexOf(anchorSourceIndex)
    if (anchorOffset < 0) return []
    const parentCtm = parent instanceof SVGGraphicsElement ? parent.getScreenCTM() : null
    if (!parentCtm) return []
    const anchorX = parentCtm.a * group.xs[anchorOffset] + parentCtm.c * group.ys[anchorOffset] + parentCtm.e
    const anchorY = parentCtm.b * group.xs[anchorOffset] + parentCtm.d * group.ys[anchorOffset] + parentCtm.f
    const ownerById = new Map(objectsRef.current.filter((object) => object.aggregateKind === 'data-layer').map((object) => [object.id, object]))
    const detached = new Set(objectsRef.current.filter((object) => object.aggregateKind === 'detached-member').map((object) => object.sourceIndex))
    const candidates: Array<{ ownerId: string; sourceIndex: number; distance: number }> = []
    for (let i = 0; i < group.sourceIndices.length; i += 1) {
      const memberOwnerId = group.ownerIds[i]
      const owner = ownerById.get(memberOwnerId)
      const sourceIndex = group.sourceIndices[i]
      if (!owner || owner.hidden || owner.locked || detached.has(sourceIndex)) continue
      const x = parentCtm.a * group.xs[i] + parentCtm.c * group.ys[i] + parentCtm.e
      const y = parentCtm.b * group.xs[i] + parentCtm.d * group.ys[i] + parentCtm.f
      candidates.push({ ownerId: memberOwnerId, sourceIndex, distance: Math.hypot(x - anchorX, y - anchorY) })
    }
    return candidates
      .sort((a, b) => a.distance - b.distance)
      .slice(0, Math.max(1, count))
      .map(({ ownerId: memberOwnerId, sourceIndex }) => ({ ownerId: memberOwnerId, sourceIndex }))
  }

  function detachAggregateMembers(
    members: Array<{ ownerId: string; sourceIndex: number }>,
    meta?: { anchorOwnerId?: string; anchorSourceIndex?: number; neighborhoodCount?: number },
  ) {
    const svg = getSvg()
    if (!svg) return

    const unique = new Map<string, { ownerId: string; sourceIndex: number }>()
    members.forEach((member) => unique.set(`${member.ownerId}:${member.sourceIndex}`, member))
    const requestedByOwner = new Map<string, number[]>()
    unique.forEach(({ ownerId, sourceIndex }) => {
      const owner = objectsRef.current.find((object) => object.id === ownerId && object.aggregateKind === 'data-layer')
      if (!owner?.sourceIndices?.includes(sourceIndex)) return
      requestedByOwner.set(ownerId, [...(requestedByOwner.get(ownerId) || []), sourceIndex])
    })
    if (!requestedByOwner.size) return

    const solos: IntentObject[] = []
    const nextOwners = new Map<string, IntentObject>()
    requestedByOwner.forEach((sourceIndices, ownerId) => {
      const owner = objectsRef.current.find((object) => object.id === ownerId && object.aggregateKind === 'data-layer')
      if (!owner?.sourceIndices?.length) return
      const detachedFromOwner = new Set<number>()
      sourceIndices.forEach((sourceIndex) => {
        const soloId = `obj-${sourceIndex}-solo`
        if (objectsRef.current.some((object) => object.id === soloId)) return
        const cachedMember = aggregateSpatialRef.current?.nodesBySource[sourceIndex]
        const member = cachedMember?.getAttribute('data-vib-owner') === ownerId
          ? cachedMember
          : svg.querySelector<SVGElement>(`[data-vib-owner="${ownerId}"][data-vib-source-index="${sourceIndex}"]`)
        if (!member) return

        const memberOverride = owner.memberOverrides?.[String(sourceIndex)]
        const soloMatrix = memberOverride?.matrix ? multiplyMatrices(owner.matrix, memberOverride.matrix) : { ...owner.matrix }
        const soloStyle = dataOverrideStyle(owner.style, memberOverride)
        const soloHidden = owner.hidden || Boolean(memberOverride?.hidden)
        const soloGeometry = memberOverride?.geometry ? { ...memberOverride.geometry } : undefined

        restoreAttr(member, 'transform')
        restoreAttr(member, 'display')
        setRememberedStyle(member, 'fill', undefined)
        setRememberedStyle(member, 'stroke', undefined)
        setRememberedStyle(member, 'stroke-width', undefined)
        const quickBounds = member.hasAttribute('transform') ? null : quickNodeBounds(member)
        member.removeAttribute('data-vib-owner')

        const wrapper = document.createElementNS(NS, 'g')
        wrapper.setAttribute('data-vib-object', soloId)
        wrapper.setAttribute('data-vib-label', `单点 · ${sourceIndex + 1}`)
        wrapper.setAttribute('data-vib-role', 'data')
        wrapper.setAttribute('class', 'vib-object vib-detached-member')
        member.replaceWith(wrapper)
        wrapper.appendChild(member)
        wrapperCacheRef.current.set(soloId, wrapper)

        const sourcePath = parsed.sourcePaths[sourceIndex]
        const identity = identityForNode(member, sourceIndex)
        let bounds: Bounds = quickBounds
          ? { x: quickBounds.x, y: quickBounds.y, width: quickBounds.width, height: quickBounds.height }
          : { x: 0, y: 0, width: 0, height: 0 }
        if (!quickBounds) {
          try {
            const box = wrapper.getBBox()
            bounds = { x: box.x, y: box.y, width: box.width, height: box.height }
          } catch {}
        }
        if (memberOverride?.bounds) bounds = { ...memberOverride.bounds }
        solos.push({
          id: soloId,
          sourceIndex,
          stackOrder: sourceIndex,
          sourcePath,
          sourceId: member.getAttribute('id') || undefined,
          lineageSourceIds: owner.lineageSourceIds ? [...owner.lineageSourceIds] : undefined,
          aggregateKind: 'detached-member',
          aggregateOwnerId: ownerId,
          label: `单点 · ${sourceIndex + 1}`,
          tag: member.tagName.toLowerCase(),
          matrix: soloMatrix,
          hidden: soloHidden,
          locked: false,
          bounds,
          style: soloStyle,
          geometry: soloGeometry,
          identityKeys: identity.identityKeys,
          semanticRole: '单点数据',
          interactionRole: 'data',
        })
        detachedFromOwner.add(sourceIndex)
      })
      if (!detachedFromOwner.size) return
      const remaining = owner.sourceIndices.filter((index) => !detachedFromOwner.has(index))
      const nextOverrides = owner.memberOverrides ? { ...owner.memberOverrides } : undefined
      detachedFromOwner.forEach((sourceIndex) => {
        if (nextOverrides) delete nextOverrides[String(sourceIndex)]
      })
      nextOwners.set(ownerId, {
        ...owner,
        sourceIndices: remaining,
        aggregateCount: remaining.length,
        label: `数据图层 · ${remaining.length} 个对象`,
        memberOverrides: nextOverrides && Object.keys(nextOverrides).length ? nextOverrides : undefined,
      })
    })

    if (!solos.length) return
    aggregateSpatialRef.current = null
    const next = objectsRef.current.map((object) => nextOwners.get(object.id) || object).concat(solos)
    objectsRef.current = next
    onObjectsChange(next)
    const preferredSolo = meta?.anchorSourceIndex === undefined
      ? solos[0]
      : solos.find((object) => object.sourceIndex === meta.anchorSourceIndex) || solos[0]
    applyDomState([...nextOwners.values(), ...solos], preferredSolo ? [preferredSolo.id] : [])
    historyRef.current.push(cloneSnapshot(next))
    if (historyRef.current.length > 80) historyRef.current.shift()
    futureRef.current = []
    const ownerIds = Array.from(nextOwners.keys())
    onEdit(createEdit('drilldown', [...ownerIds, ...solos.map((object) => object.id)], undefined, undefined, {
      ownerId: meta?.anchorOwnerId || ownerIds[0],
      ownerIds,
      sourceIndices: solos.map((object) => object.sourceIndex),
      detached: true,
      ...meta,
    }))
    setSelection(preferredSolo ? [preferredSolo.id] : [])
    setContextMenu(null)
  }

  function detachAggregateNeighborhood(ownerId: string, anchorSourceIndex: number, count: number) {
    const members = nearestAggregateMembers(ownerId, anchorSourceIndex, count)
    detachAggregateMembers(members, { anchorOwnerId: ownerId, anchorSourceIndex, neighborhoodCount: count })
  }

  function detachAggregateMember(ownerId: string, sourceIndex: number) {
    const soloId = `obj-${sourceIndex}-solo`
    if (objectsRef.current.some((object) => object.id === soloId)) {
      setSelection([soloId])
      setContextMenu(null)
      return
    }
    detachAggregateMembers([{ ownerId, sourceIndex }], { anchorOwnerId: ownerId, anchorSourceIndex: sourceIndex, neighborhoodCount: 1 })
  }

  function detachedReattachBlock(object: IntentObject) {
    if (object.aggregateKind !== 'detached-member') return undefined
    if (object.locked) return 'locked' as const
    if (object.stackOrder !== undefined && object.stackOrder !== object.sourceIndex) return 'z-order' as const
    return undefined
  }

  function reattachDetachedMembers(ids: string[]) {
    const detached = objectsRef.current.filter((object) => ids.includes(object.id) && object.aggregateKind === 'detached-member' && object.aggregateOwnerId && !detachedReattachBlock(object))
    if (!detached.length) return
    const nextOwners = new Map<string, IntentObject>()
    const reattachedIds = new Set<string>()

    detached.forEach((solo) => {
      const ownerId = solo.aggregateOwnerId
      if (!ownerId) return
      const owner = nextOwners.get(ownerId) || objectsRef.current.find((object) => object.id === ownerId && object.aggregateKind === 'data-layer')
      if (!owner) return
      const relative = relativeMatrix(owner.matrix, solo.matrix)
      const styleDifference = dataStyleDifference(owner.style, solo.style)
      const hidden = solo.hidden ? true : undefined
      const override = {
        ...(matrixChanged(identityMatrix(), relative) ? { matrix: relative } : {}),
        ...(hidden ? { hidden: true } : {}),
        ...(styleDifference.style ? { style: styleDifference.style } : {}),
        ...(styleDifference.styleReset ? { styleReset: styleDifference.styleReset } : {}),
        ...(solo.geometry ? { geometry: { ...solo.geometry }, bounds: { ...solo.bounds } } : {}),
      }
      const overrides = { ...(owner.memberOverrides || {}) }
      if (Object.keys(override).length) overrides[String(solo.sourceIndex)] = override
      else delete overrides[String(solo.sourceIndex)]
      const sourceIndices = Array.from(new Set([...(owner.sourceIndices || []), solo.sourceIndex])).sort((a, b) => a - b)
      nextOwners.set(ownerId, {
        ...owner,
        sourceIndices,
        aggregateCount: sourceIndices.length,
        label: `数据图层 · ${sourceIndices.length} 个对象`,
        memberOverrides: Object.keys(overrides).length ? overrides : undefined,
      })
      reattachedIds.add(solo.id)
    })

    if (!reattachedIds.size) return
    aggregateSpatialRef.current = null
    const next = objectsRef.current
      .filter((object) => !reattachedIds.has(object.id))
      .map((object) => nextOwners.get(object.id) || object)
    updateObjects(next)
    historyRef.current.push(cloneSnapshot(next))
    if (historyRef.current.length > 80) historyRef.current.shift()
    futureRef.current = []
    const ownerIds = Array.from(nextOwners.keys())
    onEdit(createEdit('reattach', [...ownerIds, ...reattachedIds], undefined, undefined, {
      ownerIds,
      sourceIndices: detached.filter((solo) => reattachedIds.has(solo.id)).map((solo) => solo.sourceIndex),
      preservedOverrides: true,
    }))
    setSelection(ownerIds.slice(0, 1))
    setContextMenu(null)
  }

  function materializeDetachedSnapshot(snapshot: IntentObject) {
    if (snapshot.aggregateKind !== 'detached-member') return
    if (objectsRef.current.some((object) => object.id === snapshot.id)) return
    const svg = getSvg()
    if (!svg) return
    const owner = objectsRef.current.find((object) => object.aggregateKind === 'data-layer' && object.sourceIndices?.includes(snapshot.sourceIndex))
    if (!owner) return
    const member = svg.querySelector<SVGElement>(`[data-vib-owner="${owner.id}"][data-vib-source-index="${snapshot.sourceIndex}"]`)
    if (!member) return

    restoreAttr(member, 'transform')
    restoreAttr(member, 'display')
    setRememberedStyle(member, 'fill', undefined)
    setRememberedStyle(member, 'stroke', undefined)
    setRememberedStyle(member, 'stroke-width', undefined)
    member.removeAttribute('data-vib-owner')

    const wrapper = document.createElementNS(NS, 'g')
    wrapper.setAttribute('data-vib-object', snapshot.id)
    wrapper.setAttribute('data-vib-label', snapshot.label || `单点 · ${snapshot.sourceIndex + 1}`)
    wrapper.setAttribute('data-vib-role', 'data')
    wrapper.setAttribute('class', 'vib-object vib-detached-member')
    member.replaceWith(wrapper)
    wrapper.appendChild(member)
    wrapperCacheRef.current.set(snapshot.id, wrapper)

    let bounds: Bounds = { x: 0, y: 0, width: 0, height: 0 }
    try {
      const box = wrapper.getBBox()
      bounds = { x: box.x, y: box.y, width: box.width, height: box.height }
    } catch {}
    const currentSolo: IntentObject = {
      ...snapshot,
      matrix: identityMatrix(),
      hidden: false,
      locked: false,
      style: undefined,
      bounds,
      interactionRole: 'data',
      aggregateKind: 'detached-member',
    }
    const remaining = (owner.sourceIndices || []).filter((index) => index !== snapshot.sourceIndex)
    const nextOwner: IntentObject = {
      ...owner,
      sourceIndices: remaining,
      aggregateCount: remaining.length,
      label: `数据图层 · ${remaining.length} 个对象`,
    }
    objectsRef.current = objectsRef.current.map((object) => object.id === owner.id ? nextOwner : object).concat(currentSolo)
    aggregateSpatialRef.current = null
  }

  function reconcileDetachedDom(nextObjects: IntentObject[]) {
    const svg = getSvg()
    if (!svg) return
    const currentDetached = new Map(objectsRef.current.filter((object) => object.aggregateKind === 'detached-member').map((object) => [object.id, object]))
    const nextDetached = new Map(nextObjects.filter((object) => object.aggregateKind === 'detached-member').map((object) => [object.id, object]))

    currentDetached.forEach((detached, id) => {
      if (nextDetached.has(id)) return
      const owner = nextObjects.find((object) => object.aggregateKind === 'data-layer' && object.sourceIndices?.includes(detached.sourceIndex))
      const wrapper = getWrapper(id)
      const member = wrapper?.firstElementChild as SVGElement | null
      if (!owner || !wrapper || !member) return
      restoreAttr(member, 'transform')
      restoreAttr(member, 'display')
      setRememberedStyle(member, 'fill', undefined)
      setRememberedStyle(member, 'stroke', undefined)
      setRememberedStyle(member, 'stroke-width', undefined)
      wrapper.replaceWith(member)
      member.setAttribute('data-vib-owner', owner.id)
      wrapperCacheRef.current.delete(id)
      hitCacheRef.current.delete(id)
      aggregateSpatialRef.current = null
    })

    nextDetached.forEach((detached, id) => {
      if (currentDetached.has(id)) return
      const owner = objectsRef.current.find((object) => object.aggregateKind === 'data-layer' && object.sourceIndices?.includes(detached.sourceIndex))
      const member = owner
        ? svg.querySelector<SVGElement>(`[data-vib-owner="${owner.id}"][data-vib-source-index="${detached.sourceIndex}"]`)
        : null
      if (!owner || !member) return
      restoreAttr(member, 'transform')
      restoreAttr(member, 'display')
      setRememberedStyle(member, 'fill', undefined)
      setRememberedStyle(member, 'stroke', undefined)
      setRememberedStyle(member, 'stroke-width', undefined)
      member.removeAttribute('data-vib-owner')
      const wrapper = document.createElementNS(NS, 'g')
      wrapper.setAttribute('data-vib-object', detached.id)
      wrapper.setAttribute('data-vib-label', detached.label)
      wrapper.setAttribute('data-vib-role', 'data')
      wrapper.setAttribute('class', 'vib-object vib-detached-member')
      member.replaceWith(wrapper)
      wrapper.appendChild(member)
      wrapperCacheRef.current.set(detached.id, wrapper)
      aggregateSpatialRef.current = null
    })
  }

  function applySelectionState(ids: string[]) {
    const next = new Set(ids)
    const touched = new Set([...selectionDomRef.current, ...next])
    touched.forEach((id) => {
      const wrapper = wrapperCacheRef.current.get(id)
      if (wrapper) wrapper.dataset.selected = next.has(id) ? 'true' : 'false'
    })
    selectionDomRef.current = next
  }

  function syntheticShapeSupportsText(object?: IntentObject) {
    return Boolean(object?.synthetic && ['rect', 'round-rect', 'ellipse', 'triangle', 'diamond'].includes(object.synthetic.kind))
  }

  function editableTextNode(wrapper: SVGGElement) {
    const source = wrapper.firstElementChild as SVGElement | null
    if (!source) return null
    if (source.tagName.toLowerCase() === 'text') return source
    const textNodes = Array.from(source.querySelectorAll<SVGElement>('text'))
    return textNodes.length === 1 ? textNodes[0] : null
  }

  function syntheticWrapperAtClientPoint(clientX: number, clientY: number) {
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      const wrapper = element.closest('[data-vib-synthetic="true"][data-vib-object]') as SVGGElement | null
      if (!wrapper) continue
      const id = wrapper.dataset.vibObject
      const object = id ? objectsRef.current.find((item) => item.id === id) : undefined
      if (object && !object.hidden && !object.locked) return wrapper
    }
    return null
  }

  function textWrapperAtClientPoint(clientX: number, clientY: number) {
    const hits = objectsRef.current
      .filter((object) => !object.hidden && !object.locked && object.interactionRole === 'text')
      .map((object) => {
        const wrapper = getWrapper(object.id)
        if (!wrapper) return null
        const liveText = editableTextNode(wrapper)
        const hitNode: Element | null = liveText || (object.textMode === 'glyph' ? wrapper : null)
        if (!hitNode) return null
        const box = hitNode.getBoundingClientRect()
        const pad = Math.max(3, Math.min(8, box.height * 0.2))
        if (clientX < box.left - pad || clientX > box.right + pad || clientY < box.top - pad || clientY > box.bottom + pad) return null
        return { wrapper, area: Math.max(1, box.width * box.height) }
      })
      .filter((hit): hit is { wrapper: SVGGElement; area: number } => Boolean(hit))
      .sort((a, b) => a.area - b.area)
    return hits[0]?.wrapper || null
  }

  function applyTextContent(wrapper: SVGGElement, value: string) {
    const textNode = editableTextNode(wrapper)
    if (textNode) textNode.textContent = value
  }

  function floatingPreviewLayer(svg: SVGSVGElement) {
    let layer = svg.querySelector<SVGGElement>(':scope > g[data-vib-floating-layer="true"]')
    if (!layer) {
      layer = document.createElementNS(NS, 'g')
      layer.setAttribute('data-vib-floating-layer', 'true')
      svg.appendChild(layer)
    }
    return layer
  }

  function hasClippedAncestor(wrapper: SVGGElement, svg: SVGSVGElement) {
    let node: Element | null = wrapper.parentElement
    while (node && node !== svg) {
      const clip = node.getAttribute('clip-path') || (node as SVGElement).style?.clipPath || ''
      if (clip && clip !== 'none') return true
      node = node.parentElement
    }
    return false
  }

  function syncFloatingPreview(svg: SVGSVGElement, object: IntentObject, wrapper: SVGGElement, selected: boolean) {
    const layer = floatingPreviewLayer(svg)
    layer.querySelectorAll(`[data-vib-floating-owner="${object.id}"]`).forEach((node) => node.remove())
    if (object.hidden || object.locked || object.aggregateCount || !matrixChanged(identityMatrix(), object.matrix)) return
    if (!hasClippedAncestor(wrapper, svg)) return
    const box = wrapper.getBoundingClientRect()
    const rootBox = svg.getBoundingClientRect()
    const outsideRoot = box.left < rootBox.left - 0.5 || box.top < rootBox.top - 0.5 || box.right > rootBox.right + 0.5 || box.bottom > rootBox.bottom + 0.5
    if (!outsideRoot) return
    const clone = wrapper.cloneNode(true) as SVGGElement
    const rootMatrix = parentToRootMatrix(object.id).multiply(domMatrix(object.matrix))
    clone.setAttribute('transform', matrixToString(matrixFromDomMatrix(rootMatrix)))
    clone.setAttribute('data-vib-floating-owner', object.id)
    clone.setAttribute('data-selected', selected ? 'true' : 'false')
    clone.style.pointerEvents = 'visiblePainted'
    layer.appendChild(clone)
  }

  function applyObjectStyle(wrapper: SVGGElement, style?: ObjectStyle) {
    const textNodes = Array.from(wrapper.querySelectorAll<SVGElement>('text, tspan'))
    const useNodes = Array.from(wrapper.querySelectorAll<SVGElement>('use'))
    const shapeNodes = Array.from(wrapper.querySelectorAll<SVGElement>('path, rect, circle, ellipse, polygon, polyline, line'))
      .filter((node) => !node.hasAttribute('data-vib-hit-proxy'))
    const source = wrapper.firstElementChild as SVGElement | null
    textNodes.forEach((node) => {
      setRememberedStyle(node, 'font-family', style?.fontFamily)
      setRememberedStyle(node, 'font-size', style?.fontSize === undefined ? undefined : `${style.fontSize}px`)
      setRememberedStyle(node, 'fill', style?.textColor)
    })
    if (!textNodes.length && useNodes.length && source) {
      if (wrapper.dataset.vibRole === 'text') {
        // Base R svg() often converts text to glyph <use> nodes. The font face/size
        // cannot be reconstructed reliably, but color still inherits from the group.
        setRememberedStyle(source, 'fill', style?.textColor)
      } else if (wrapper.dataset.vibRole === 'data' && source.tagName.toLowerCase() === 'use') {
        setRememberedStyle(source, 'fill', style?.fill)
        setRememberedStyle(source, 'stroke', style?.stroke)
        setRememberedStyle(source, 'stroke-width', style?.strokeWidth)
      }
    }
    shapeNodes.forEach((node) => {
      if (node.getAttribute('fill') !== 'none') setRememberedStyle(node, 'fill', style?.fill)
      setRememberedStyle(node, 'stroke', style?.stroke)
      setRememberedStyle(node, 'stroke-width', style?.strokeWidth)
    })
  }

  function applyDomState(nextObjects: IntentObject[], ids = selectedRef.current) {
    const svg = getSvg()
    if (!svg) return
    const selected = new Set(ids)
    nextObjects.forEach((object) => {
      const wrapper = wrapperCacheRef.current.get(object.id) || null
      if (!wrapper) return
      wrapper.setAttribute('transform', matrixToString(object.matrix))
      wrapper.dataset.selected = selected.has(object.id) ? 'true' : 'false'
      wrapper.dataset.locked = object.locked ? 'true' : 'false'
      wrapper.dataset.hidden = object.hidden ? 'true' : 'false'
      if (object.aggregateKind === 'data-layer' && object.aggregateCount !== undefined) {
        wrapper.setAttribute('data-vib-aggregate-count', String(object.aggregateCount))
        wrapper.setAttribute('data-vib-label', object.label)
      }
      wrapper.style.display = object.hidden ? 'none' : ''
      const hitTarget = hitCacheRef.current.get(object.id) || null
      wrapper.style.pointerEvents = object.aggregateCount
        ? 'none'
        : object.hidden || object.locked
        ? 'none'
        : object.interactionRole === 'data' && hitTarget
          ? 'none'
          : object.interactionRole === 'text'
            ? 'bounding-box'
            : 'visiblePainted'
      if (hitTarget) {
        const parentToRoot = parentToRootMatrix(object.id)
        const rootMatrix = parentToRoot.multiply(domMatrix(object.matrix))
        hitTarget.setAttribute('transform', matrixToString(matrixFromDomMatrix(rootMatrix)))
        hitTarget.style.display = object.hidden ? 'none' : ''
        hitTarget.style.pointerEvents = object.hidden || object.locked ? 'none' : 'auto'
      }
      if (object.aggregateCount) {
        const moved = matrixChanged(identityMatrix(), object.matrix)
        const styled = object.style?.fill !== undefined || object.style?.stroke !== undefined || object.style?.strokeWidth !== undefined
        const dirty = aggregateDirtyRef.current.has(object.id)
        const hasOverrides = Boolean(object.memberOverrides && Object.keys(object.memberOverrides).length)
        if (!moved && !object.hidden && !styled && !dirty && !hasOverrides) return
        const members = Array.from(svg.querySelectorAll<SVGElement>(`[data-vib-owner="${object.id}"]`))
        members.forEach((member) => {
          const sourceIndex = Number(member.getAttribute('data-vib-source-index'))
          const override = Number.isInteger(sourceIndex) ? object.memberOverrides?.[String(sourceIndex)] : undefined
          const effectiveMatrix = override?.matrix ? multiplyMatrices(object.matrix, override.matrix) : object.matrix
          const effectiveMoved = matrixChanged(identityMatrix(), effectiveMatrix)
          const effectiveHidden = object.hidden || Boolean(override?.hidden)
          const effectiveStyle = dataOverrideStyle(object.style, override)
          const originalTransform = rememberAttr(member, 'transform').value
          if (effectiveMoved) {
            const base = originalTransform === '__none__' ? '' : originalTransform
            member.setAttribute('transform', `${base ? `${base} ` : ''}${matrixToString(effectiveMatrix)}`)
          } else {
            restoreAttr(member, 'transform')
          }
          rememberAttr(member, 'display')
          if (effectiveHidden) member.setAttribute('display', 'none')
          else restoreAttr(member, 'display')
          setRememberedStyle(member, 'fill', effectiveStyle?.fill)
          setRememberedStyle(member, 'stroke', effectiveStyle?.stroke)
          setRememberedStyle(member, 'stroke-width', effectiveStyle?.strokeWidth)
          applyAggregateMemberGeometry(member, override?.geometry, override?.bounds)
        })
        if (moved || dirty) aggregateSpatialRef.current = null
        if (moved || object.hidden || styled || hasOverrides) aggregateDirtyRef.current.add(object.id)
        else aggregateDirtyRef.current.delete(object.id)
        return
      }
      applyGeometryOverride(wrapper, object.geometry, object.bounds)
      applyObjectStyle(wrapper, object.style)
      if (object.textMode === 'text') applyTextContent(wrapper, object.textContent || '')
      syncFloatingPreview(svg, object, wrapper, selected.has(object.id))
    })
    selectionDomRef.current = selected
  }

  function measureObjects(base = objectsRef.current) {
    const svg = getSvg()
    if (!svg) return base
    return base.map((object) => {
      const wrapper = wrapperCacheRef.current.get(object.id) || null
      if (!wrapper) return object
      try {
        const box = wrapper.getBBox()
        let semanticRole = object.semanticRole
        if (object.interactionRole === 'text') {
          if (box.y < vbH * 0.16 && box.width > vbW * 0.045) semanticRole = '图内标题'
          else if (box.y > vbH * 0.82) semanticRole = '横轴文字'
          else if (box.x < vbW * 0.12) semanticRole = '纵轴文字'
          else semanticRole = semanticRole || '文字 / 标签'
        }
        return { ...object, semanticRole, bounds: { x: box.x, y: box.y, width: box.width, height: box.height } }
      } catch {
        return object
      }
    })
  }

  function toSvgPoint(clientX: number, clientY: number): Point {
    const svg = getSvg()
    if (!svg) return { x: 0, y: 0 }
    const point = svg.createSVGPoint()
    point.x = clientX
    point.y = clientY
    const ctm = svg.getScreenCTM()
    if (!ctm) return { x: 0, y: 0 }
    const result = point.matrixTransform(ctm.inverse())
    return { x: result.x, y: result.y }
  }

  function pointDataObjectAtClientPoint(clientX: number, clientY: number) {
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      const hitTarget = element.closest('[data-vib-hit-target]') as SVGGElement | null
      const hitId = hitTarget?.dataset.vibHitTarget
      if (hitId) {
        const object = objectsRef.current.find((item) => item.id === hitId)
        if (object && !object.hidden && !object.locked && object.interactionRole === 'data' && ['circle', 'ellipse', 'use'].includes(object.tag)) return object
      }
      const wrapper = element.closest('[data-vib-object]') as SVGGElement | null
      const wrapperId = wrapper?.dataset.vibObject
      if (wrapperId) {
        const object = objectsRef.current.find((item) => item.id === wrapperId)
        if (object && !object.hidden && !object.locked && object.interactionRole === 'data' && ['circle', 'ellipse', 'use'].includes(object.tag)) return object
      }
    }
    return nearestDenseDataPoint(clientX, clientY)
  }

  function nearestDenseDataPoint(clientX: number, clientY: number) {
    let best: { object: IntentObject; distance: number } | null = null
    for (const object of objectsRef.current) {
      if (object.hidden || object.locked || object.interactionRole !== 'data' || !['circle', 'ellipse', 'use'].includes(object.tag)) continue
      const wrapper = getWrapper(object.id)
      if (!wrapper) continue
      const box = wrapper.getBoundingClientRect()
      const cx = box.left + box.width / 2
      const cy = box.top + box.height / 2
      const distance = Math.hypot(clientX - cx, clientY - cy)
      const radius = Math.max(densePointMode ? 12 : 9, Math.min(15, Math.max(box.width, box.height) / 2 + 5))
      if (distance <= radius && (!best || distance < best.distance)) best = { object, distance }
    }
    return best?.object || null
  }

  function nearestDetachedDataObject(clientX: number, clientY: number) {
    let best: { object: IntentObject; distance: number } | null = null
    for (const object of objectsRef.current) {
      if (object.aggregateKind !== 'detached-member' || object.hidden || object.locked || object.interactionRole !== 'data') continue
      const wrapper = getWrapper(object.id)
      if (!wrapper) continue
      const box = wrapper.getBoundingClientRect()
      const cx = box.left + box.width / 2
      const cy = box.top + box.height / 2
      const distance = Math.hypot(clientX - cx, clientY - cy)
      if (distance <= 12 && (!best || distance < best.distance)) best = { object, distance }
    }
    return best?.object || null
  }

  function nearestLargeFigureMember(clientX: number, clientY: number) {
    if (!objectsRef.current.some((object) => object.aggregateKind === 'data-layer')) return null
    const index = aggregateSpatialIndex()
    if (!index) return null
    const radius = 12
    const ownerById = new Map(objectsRef.current.filter((object) => object.aggregateKind === 'data-layer').map((object) => [object.id, object]))
    const detached = new Set(objectsRef.current.filter((object) => object.aggregateKind === 'detached-member').map((object) => object.sourceIndex))
    let best: { ownerId: string; sourceIndex: number; distance: number } | null = null
    for (const group of index.groups) {
      const ctm = (group.parent as SVGGraphicsElement).getScreenCTM?.()
      if (!ctm) continue
      for (let i = 0; i < group.sourceIndices.length; i += 1) {
        const ownerId = group.ownerIds[i]
        const owner = ownerById.get(ownerId)
        const sourceIndex = group.sourceIndices[i]
        if (!owner || owner.hidden || owner.locked || detached.has(sourceIndex)) continue
        const x = ctm.a * group.xs[i] + ctm.c * group.ys[i] + ctm.e
        const y = ctm.b * group.xs[i] + ctm.d * group.ys[i] + ctm.f
        const distance = Math.hypot(clientX - x, clientY - y)
        if (distance <= radius && (!best || distance < best.distance)) best = { ownerId, sourceIndex, distance }
      }
    }
    return best
  }

  function clientBox(ids: string[]): ClientBox | null {
    const rects = ids
      .map(getWrapper)
      .filter((wrapper): wrapper is SVGGElement => Boolean(wrapper))
      .filter((wrapper) => wrapper.dataset.hidden !== 'true')
      .map((wrapper) => wrapper.getBoundingClientRect())
      .filter((rect) => rect.width || rect.height)
    if (!rects.length) return null
    const left = Math.min(...rects.map((rect) => rect.left))
    const top = Math.min(...rects.map((rect) => rect.top))
    const right = Math.max(...rects.map((rect) => rect.right))
    const bottom = Math.max(...rects.map((rect) => rect.bottom))
    return { left, top, right, bottom, width: right - left, height: bottom - top }
  }

  function svgBox(ids: string[]): SvgBox | null {
    const box = clientBox(ids)
    if (!box) return null
    const topLeft = toSvgPoint(box.left, box.top)
    const bottomRight = toSvgPoint(box.right, box.bottom)
    return { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y }
  }

  function collectSvgBoxes(ids: string[]) {
    const out: Record<string, Bounds> = {}
    ids.forEach((id) => {
      const box = svgBox([id])
      if (box) out[id] = box
    })
    return out
  }

  function usesSemanticPointGrouping(object: IntentObject) {
    return Boolean(object.semanticGroupId)
      && !(densePointMode && (object.tag === 'circle' || object.tag === 'ellipse' || object.tag === 'use'))
  }

  function selectionUnits(ids = selectedRef.current) {
    const units = new Map<string, string[]>()
    ids.forEach((id) => {
      const object = objectsRef.current.find((item) => item.id === id)
      if (!object || object.hidden) return
      const key = object.groupId || (usesSemanticPointGrouping(object) ? object.semanticGroupId : undefined) || object.id
      units.set(key, [...(units.get(key) || []), id])
    })
    return Array.from(units.entries())
      .map(([key, unitIds]) => ({ key, ids: unitIds, box: svgBox(unitIds) }))
      .filter((unit): unit is { key: string; ids: string[]; box: SvgBox } => Boolean(unit.box))
  }

  function selectedWithGroup(id: string, additive: boolean) {
    const object = objectsRef.current.find((item) => item.id === id)
    if (!object) return selectedRef.current
    const groupIds = object.groupId
      ? objectsRef.current.filter((item) => item.groupId === object.groupId).map((item) => item.id)
      : usesSemanticPointGrouping(object)
        ? objectsRef.current.filter((item) => item.semanticGroupId === object.semanticGroupId && !item.hidden).map((item) => item.id)
        : [id]
    if (!additive) return groupIds
    const set = new Set(selectedRef.current)
    const removing = groupIds.every((groupId) => set.has(groupId))
    groupIds.forEach((groupId) => {
      if (removing) set.delete(groupId)
      else set.add(groupId)
    })
    return Array.from(set)
  }

  function setSelection(ids: string[]) {
    selectedRef.current = ids
    applySelectionState(ids)
    onSelectionChange(ids)
    updateSelectionBox(ids)
  }

  function cycleSelection(direction: 1 | -1) {
    const units: string[][] = []
    const seen = new Set<string>()
    objectsRef.current.forEach((object) => {
      if (object.hidden || object.locked) return
      const key = object.groupId || (usesSemanticPointGrouping(object) ? object.semanticGroupId : undefined) || object.id
      if (seen.has(key)) return
      seen.add(key)
      const ids = object.groupId
        ? objectsRef.current.filter((item) => item.groupId === object.groupId && !item.hidden && !item.locked).map((item) => item.id)
        : usesSemanticPointGrouping(object)
          ? objectsRef.current.filter((item) => item.semanticGroupId === object.semanticGroupId && !item.hidden && !item.locked).map((item) => item.id)
          : [object.id]
      if (ids.length) units.push(ids)
    })
    if (!units.length) return
    const currentIndex = units.findIndex((ids) => ids.some((id) => selectedRef.current.includes(id)))
    const nextIndex = currentIndex < 0
      ? direction === 1 ? 0 : units.length - 1
      : (currentIndex + direction + units.length) % units.length
    setSelection(units[nextIndex])
  }

  function commit(
    action: IntentEdit['action'],
    before: Record<string, Matrix6>,
    meta?: Record<string, unknown>,
    beforeBounds = collectSvgBoxes(Object.keys(before)),
    force = false,
  ) {
    const after = selectedMatrices(objectsRef.current, Object.keys(before))
    const changed = Object.keys(before).some((id) => matrixChanged(before[id], after[id]))
    if (!force && !changed && action !== 'hide' && action !== 'show' && action !== 'lock' && action !== 'unlock') return
    historyRef.current.push(cloneSnapshot(objectsRef.current))
    if (historyRef.current.length > 80) historyRef.current.shift()
    futureRef.current = []
    onEdit(createEdit(action, Object.keys(before), before, after, meta, beforeBounds, collectSvgBoxes(Object.keys(before))))
  }

  function updateObjects(next: IntentObject[], notifyParent = true, notifyMetrics = true) {
    reconcileDetachedDom(next)
    reconcileSyntheticDom(next)
    const previous = objectsRef.current
    const previousById = new Map(previous.map((object) => [object.id, object]))
    const changed = next.filter((object) => previousById.get(object.id) !== object)
    objectsRef.current = next
    if (notifyParent) onObjectsChange(next)
    if (changed.length) applyDomState(changed)
    requestAnimationFrame(() => updateSelectionBox(undefined, notifyMetrics))
  }

  function applyCommandUpdate(
    action: IntentEdit['action'],
    ids: string[],
    updater: (objects: IntentObject[]) => IntentObject[],
    meta?: Record<string, unknown>,
    force = false,
  ) {
    const before = selectedMatrices(objectsRef.current, ids)
    const beforeBounds = collectSvgBoxes(ids)
    const previous = objectsRef.current
    const next = updater(previous)
    const previousById = new Map(previous.map((object) => [object.id, object]))
    const nextById = new Map(next.map((object) => [object.id, object]))
    const actualChanged = ids.some((id) => editableStateChanged(previousById.get(id), nextById.get(id)))
    if (!actualChanged) return
    updateObjects(next)
    requestAnimationFrame(() => commit(action, before, meta, beforeBounds, force))
  }

  function translateIds(ids: string[], dx: number, dy: number) {
    if (!dx && !dy) return
    updateObjects(objectsRef.current.map((object) => {
      if (!ids.includes(object.id) || object.locked) return object
      const delta = rootDeltaToLocal(object.id, dx, dy)
      return { ...object, matrix: { ...object.matrix, e: object.matrix.e + delta.x, f: object.matrix.f + delta.y } }
    }))
  }

  function runCommand(nextCommand: CanvasCommand) {
    if (nextCommand.type === 'undo') {
      undo()
      return
    }
    if (nextCommand.type === 'redo') {
      redo()
      return
    }
    if (nextCommand.type === 'ai-actions') {
      if (nextCommand.targetIds?.length) setSelection(nextCommand.targetIds)
      const actions = [...nextCommand.actions].sort((a, b) => Number(a.type === 'hide') - Number(b.type === 'hide'))
      actions.forEach((action, index) => {
        if (action.targetIds?.length) setSelection(action.targetIds)
        if (action.type === 'move') {
          const ids = selectedRef.current
          applyCommandUpdate('move', ids, (items) => items.map((object) => (
            ids.includes(object.id) && !object.locked
              ? (() => {
                  const delta = rootDeltaToLocal(object.id, action.dx, action.dy)
                  return { ...object, matrix: { ...object.matrix, e: object.matrix.e + delta.x, f: object.matrix.f + delta.y } }
                })()
              : object
          )), { ai: true, dx: action.dx, dy: action.dy })
          return
        }
        if (action.type === 'resize') {
          setSelectionBounds({ x: action.x, y: action.y, width: action.width, height: action.height }, Boolean(action.keepRatio))
          return
        }
        if (action.type === 'style') {
          runCommand({ id: nextCommand.id + index + 1, type: 'style', patch: action.patch })
          return
        }
        if (action.type === 'shape') {
          const ids = selectedRef.current
          applyCommandUpdate('geometry', ids, (items) => items.map((object) => (
            ids.includes(object.id) && !object.locked
              ? { ...object, geometry: { type: action.shape } }
              : object
          )), { ai: true, shape: action.shape }, true)
          return
        }
        if (action.type === 'add-text') {
          insertSyntheticObject('text', { text: action.text, x: action.x, y: action.y, fontSize: action.fontSize })
          return
        }
        if (action.type === 'set-text') {
          const ids = selectedRef.current
          applyCommandUpdate('text', ids, (items) => items.map((object) => (
            ids.includes(object.id) && !object.locked && object.textMode === 'text'
              ? { ...object, textContent: action.text, textEdited: true }
              : object
          )), { ai: true, text: action.text }, true)
          return
        }
        if (action.type === 'add-shape') {
          insertSyntheticObject(action.shape, { x: action.x, y: action.y, width: action.width, height: action.height, text: action.text, fontSize: action.fontSize })
          return
        }
        if (action.type === 'align') {
          runCommand({ id: nextCommand.id + index + 1, type: 'align', kind: action.kind })
          return
        }
        if (action.type === 'distribute') {
          runCommand({ id: nextCommand.id + index + 1, type: 'distribute', axis: action.axis })
          return
        }
        if (action.type === 'z-order') {
          runCommand({ id: nextCommand.id + index + 1, type: 'z-order', kind: action.kind })
          return
        }
        runCommand({ id: nextCommand.id + index + 1, type: action.type })
      })
      return
    }
    if (nextCommand.type === 'apply-intent') {
      applyIntentObjects(nextCommand.objects)
      return
    }
    if (nextCommand.type === 'insert-text') {
      insertSyntheticObject('text', nextCommand)
      return
    }
    if (nextCommand.type === 'insert-shape') {
      insertSyntheticObject(nextCommand.shape, nextCommand)
      return
    }
    if (nextCommand.type === 'duplicate') {
      duplicateSelection()
      return
    }
    const ids = selectedRef.current
    if (!ids.length) return
    if (nextCommand.type === 'align') {
      alignSelection(nextCommand.kind)
      return
    }
    if (nextCommand.type === 'distribute') {
      distributeSelection(nextCommand.axis)
      return
    }
    if (nextCommand.type === 'set-bounds') {
      setSelectionBounds(nextCommand.bounds, nextCommand.keepRatio)
      return
    }
    if (nextCommand.type === 'z-order') {
      reorderSelection(nextCommand.kind)
      return
    }
    if (nextCommand.type === 'style') {
      applyCommandUpdate('style', ids, (items) => items.map((object) => {
        if (!ids.includes(object.id) || object.locked) return object
        if (nextCommand.reset) return { ...object, style: undefined }
        const style: ObjectStyle = { ...(object.style || {}) }
        Object.entries(nextCommand.patch).forEach(([key, value]) => {
          const styleKey = key as keyof ObjectStyle
          if (value === null || value === undefined || value === '') delete style[styleKey]
          else Object.assign(style, { [styleKey]: value })
        })
        return { ...object, style: Object.keys(style).length ? style : undefined }
      }), { patch: nextCommand.patch, reset: Boolean(nextCommand.reset) }, true)
      return
    }
    if (nextCommand.type === 'group') {
      if (ids.length < 2) return
      const groupId = `group-${Date.now()}`
      applyCommandUpdate('group', ids, (items) => items.map((object) => (ids.includes(object.id) ? { ...object, groupId } : object)), { groupId }, true)
      return
    }
    if (nextCommand.type === 'ungroup') {
      const groupIds = new Set(objectsRef.current.filter((object) => ids.includes(object.id)).map((object) => object.groupId).filter(Boolean))
      const affected = objectsRef.current.filter((object) => ids.includes(object.id) || (object.groupId && groupIds.has(object.groupId))).map((object) => object.id)
      applyCommandUpdate('ungroup', affected, (items) => items.map((object) => (affected.includes(object.id) ? { ...object, groupId: undefined } : object)), undefined, true)
      setSelection(affected)
      return
    }
    if (nextCommand.type === 'split-series') {
      const semanticGroups = new Set(objectsRef.current.filter((object) => ids.includes(object.id)).map((object) => object.semanticGroupId).filter(Boolean))
      const affectedObjects = objectsRef.current.filter((object) => ids.includes(object.id) || (object.semanticGroupId && semanticGroups.has(object.semanticGroupId)))
      const affected = affectedObjects.map((object) => object.id)
      if (!affectedObjects.some((object) => object.semanticGroupId)) return
      applyCommandUpdate('split-series', affected, (items) => items.map((object) => affected.includes(object.id)
        ? { ...object, semanticGroupId: undefined, label: object.label.replace(/^数据系列\s*\d+\s*·\s*/, '') }
        : object), { semanticGroups: Array.from(semanticGroups) }, true)
      const preferred = affectedObjects.find((object) => object.tag === 'path' || object.tag === 'polyline') || affectedObjects[0]
      if (preferred) setSelection([preferred.id])
      return
    }
    if (nextCommand.type === 'lock') {
      applyCommandUpdate('lock', ids, (items) => items.map((object) => (ids.includes(object.id) ? { ...object, locked: true } : object)), undefined, true)
      return
    }
    if (nextCommand.type === 'unlock') {
      applyCommandUpdate('unlock', ids, (items) => items.map((object) => (ids.includes(object.id) ? { ...object, locked: false } : object)), undefined, true)
      return
    }
    if (nextCommand.type === 'hide') {
      applyCommandUpdate('hide', ids, (items) => items.map((object) => (ids.includes(object.id) ? { ...object, hidden: true } : object)), undefined, true)
      setSelection([])
      return
    }
    if (nextCommand.type === 'show') {
      applyCommandUpdate('show', ids, (items) => items.map((object) => (ids.includes(object.id) ? { ...object, hidden: false } : object)), undefined, true)
      return
    }
  }

  function reconcileStackOrder(nextObjects: IntentObject[]) {
    const objectById = new Map(nextObjects.map((object) => [object.id, object]))
    const byParent = new Map<Element, IntentObject[]>()
    nextObjects.forEach((object) => {
      if (object.interactionRole === 'background') return
      const parent = getWrapper(object.id)?.parentElement
      if (!parent) return
      byParent.set(parent, [...(byParent.get(parent) || []), object])
    })

    const visualNodesFor = (parent: Element, id: string) => {
      const object = objectById.get(id)
      if (object?.aggregateKind === 'data-layer') {
        return Array.from(parent.children).filter((child) => child.getAttribute('data-vib-owner') === id)
      }
      const wrapper = getWrapper(id)
      return wrapper?.parentElement === parent ? [wrapper] : []
    }

    byParent.forEach((objects, parent) => {
      const desired = [...objects]
        .sort((a, b) => (a.stackOrder ?? a.sourceIndex) - (b.stackOrder ?? b.sourceIndex))
        .map((object) => object.id)
      const desiredSet = new Set(desired)
      const seen = new Set<string>()
      const current: string[] = []
      Array.from(parent.children).forEach((child) => {
        let id = child.getAttribute('data-vib-owner') || ''
        if (!id) {
          const candidate = child.getAttribute('data-vib-object') || ''
          if (candidate && objectById.get(candidate)?.aggregateKind !== 'data-layer') id = candidate
        }
        if (!id || !desiredSet.has(id) || seen.has(id)) return
        seen.add(id)
        current.push(id)
      })
      if (current.length === desired.length && current.every((id, index) => id === desired[index])) return
      const hitLayer = Array.from(parent.children).find((child) => child.getAttribute('data-vib-hit-layer') === 'true') || null
      desired.forEach((id) => visualNodesFor(parent, id).forEach((node) => parent.insertBefore(node, hitLayer)))
    })
  }

  function applyIntentObjects(intentObjects: IntentObject[]) {
    intentObjects.filter((object) => object.aggregateKind === 'detached-member').forEach(materializeDetachedSnapshot)
    const applied = applyIntentSnapshot(objectsRef.current, intentObjects, { copyStyle: true })
    const incomingById = new Map(intentObjects.map((object) => [object.id, object]))
    const restored = applied.objects.map((object) => {
      const incoming = incomingById.get(object.id)
      if (object.aggregateKind !== 'data-layer' || incoming?.aggregateKind !== 'data-layer') return object
      return {
        ...object,
        memberOverrides: incoming.memberOverrides
          ? Object.fromEntries(Object.entries(incoming.memberOverrides).map(([sourceIndex, override]) => [sourceIndex, {
              ...override,
              matrix: override.matrix ? { ...override.matrix } : undefined,
              style: override.style ? { ...override.style } : undefined,
              styleReset: override.styleReset ? [...override.styleReset] : undefined,
              geometry: override.geometry ? { ...override.geometry } : undefined,
              bounds: override.bounds ? { ...override.bounds } : undefined,
            }]))
          : undefined,
      }
    })
    updateObjects(restored)
    reconcileStackOrder(restored)
    historyRef.current.push(cloneSnapshot(restored))
    futureRef.current = []
  }

  function alignSelection(kind: Extract<CanvasCommand, { type: 'align' }>['kind']) {
    const units = selectionUnits()
    if (units.length < 2) return
    const target =
      kind === 'left' ? Math.min(...units.map((unit) => unit.box.x)) :
      kind === 'right' ? Math.max(...units.map((unit) => unit.box.x + unit.box.width)) :
      kind === 'top' ? Math.min(...units.map((unit) => unit.box.y)) :
      kind === 'bottom' ? Math.max(...units.map((unit) => unit.box.y + unit.box.height)) :
      kind === 'cx' ? units.reduce((sum, unit) => sum + unit.box.x + unit.box.width / 2, 0) / units.length :
      units.reduce((sum, unit) => sum + unit.box.y + unit.box.height / 2, 0) / units.length
    const deltas = new Map<string, Point>()
    units.forEach((unit) => {
      const dx = kind === 'left' ? target - unit.box.x : kind === 'right' ? target - (unit.box.x + unit.box.width) : kind === 'cx' ? target - (unit.box.x + unit.box.width / 2) : 0
      const dy = kind === 'top' ? target - unit.box.y : kind === 'bottom' ? target - (unit.box.y + unit.box.height) : kind === 'cy' ? target - (unit.box.y + unit.box.height / 2) : 0
      unit.ids.forEach((id) => deltas.set(id, { x: dx, y: dy }))
    })
    applyCommandUpdate('align', Array.from(deltas.keys()), (items) => items.map((object) => {
      const delta = deltas.get(object.id)
      if (!delta || object.locked) return object
      const local = rootDeltaToLocal(object.id, delta.x, delta.y)
      return { ...object, matrix: { ...object.matrix, e: object.matrix.e + local.x, f: object.matrix.f + local.y } }
    }), { kind })
  }

  function distributeSelection(axis: 'horizontal' | 'vertical') {
    const units = selectionUnits().sort((a, b) => axis === 'horizontal' ? a.box.x - b.box.x : a.box.y - b.box.y)
    if (units.length < 3) return
    const first = units[0]
    const last = units[units.length - 1]
    const spanStart = axis === 'horizontal' ? first.box.x : first.box.y
    const spanEnd = axis === 'horizontal' ? last.box.x + last.box.width : last.box.y + last.box.height
    const occupied = units.reduce((sum, unit) => sum + (axis === 'horizontal' ? unit.box.width : unit.box.height), 0)
    const gap = (spanEnd - spanStart - occupied) / (units.length - 1)
    let cursor = spanStart
    const deltas = new Map<string, Point>()
    units.forEach((unit) => {
      const current = axis === 'horizontal' ? unit.box.x : unit.box.y
      const delta = cursor - current
      unit.ids.forEach((id) => deltas.set(id, axis === 'horizontal' ? { x: delta, y: 0 } : { x: 0, y: delta }))
      cursor += (axis === 'horizontal' ? unit.box.width : unit.box.height) + gap
    })
    applyCommandUpdate('distribute', Array.from(deltas.keys()), (items) => items.map((object) => {
      const delta = deltas.get(object.id)
      if (!delta || object.locked) return object
      const local = rootDeltaToLocal(object.id, delta.x, delta.y)
      return { ...object, matrix: { ...object.matrix, e: object.matrix.e + local.x, f: object.matrix.f + local.y } }
    }), { axis })
  }

  function setSelectionBounds(patch: Partial<Bounds>, keepRatio: boolean) {
    const ids = selectedRef.current
    const box = svgBox(ids)
    if (!box || !box.width || !box.height) return
    let width = Math.max(1, patch.width ?? box.width)
    let height = Math.max(1, patch.height ?? box.height)
    if (keepRatio) {
      const ratio = box.width / box.height
      if (patch.width !== undefined && patch.height === undefined) height = width / ratio
      if (patch.height !== undefined && patch.width === undefined) width = height * ratio
    }
    const nextBox = {
      x: patch.x ?? box.x,
      y: patch.y ?? box.y,
      width,
      height,
    }
    const scaleX = nextBox.width / box.width
    const scaleY = nextBox.height / box.height
    const transform = new DOMMatrix()
      .translate(nextBox.x, nextBox.y)
      .scale(scaleX, scaleY)
      .translate(-box.x, -box.y)
    const before = selectedMatrices(objectsRef.current, ids)
    const beforeBounds = collectSvgBoxes(ids)
    updateObjects(objectsRef.current.map((object) => {
      const base = before[object.id]
      if (!base || object.locked) return object
      return { ...object, matrix: applyRootTransform(object.id, base, transform) }
    }))
    requestAnimationFrame(() => commit('resize', before, { numeric: true, bounds: nextBox, keepRatio }, beforeBounds))
  }

  function reorderSelection(kind: 'forward' | 'backward' | 'front' | 'back') {
    const ids = selectedRef.current
    const before = selectedMatrices(objectsRef.current, ids)
    const beforeBounds = collectSvgBoxes(ids)
    const set = new Set(ids)
    const order = [...objectsRef.current]
    if (kind === 'front') {
      order.sort((a, b) => Number(set.has(a.id)) - Number(set.has(b.id)))
    } else if (kind === 'back') {
      order.sort((a, b) => Number(set.has(b.id)) - Number(set.has(a.id)))
    } else if (kind === 'forward') {
      for (let i = order.length - 2; i >= 0; i -= 1) {
        if (set.has(order[i].id) && !set.has(order[i + 1].id)) [order[i], order[i + 1]] = [order[i + 1], order[i]]
      }
    } else {
      for (let i = 1; i < order.length; i += 1) {
        if (set.has(order[i].id) && !set.has(order[i - 1].id)) [order[i], order[i - 1]] = [order[i - 1], order[i]]
      }
    }
    const rankedOrder = order.map((object, index) => ({ ...object, stackOrder: index }))
    updateObjects(rankedOrder)
    requestAnimationFrame(() => {
      const objectById = new Map(rankedOrder.map((object) => [object.id, object]))
      const byParent = new Map<Element, string[]>()
      ids.forEach((id) => {
        const wrapper = getWrapper(id)
        const parent = wrapper?.parentElement
        if (!parent) return
        byParent.set(parent, [...(byParent.get(parent) || []), id])
      })

      const visualNodesFor = (parent: Element, id: string) => {
        const object = objectById.get(id)
        if (object?.aggregateKind === 'data-layer') {
          return Array.from(parent.children).filter((child) => child.getAttribute('data-vib-owner') === id)
        }
        const wrapper = getWrapper(id)
        return wrapper?.parentElement === parent ? [wrapper] : []
      }

      const unitOrderFor = (parent: Element) => {
        const seen = new Set<string>()
        const units: string[] = []
        Array.from(parent.children).forEach((child) => {
          let id = child.getAttribute('data-vib-owner') || ''
          if (!id) {
            const candidate = child.getAttribute('data-vib-object') || ''
            if (candidate && objectById.get(candidate)?.aggregateKind !== 'data-layer') id = candidate
          }
          if (!id || seen.has(id)) return
          const object = objectById.get(id)
          if (!object || object.interactionRole === 'background') return
          seen.add(id)
          units.push(id)
        })
        return units
      }

      byParent.forEach((selectedIds, parent) => {
        const selected = new Set(selectedIds)
        const working = unitOrderFor(parent)
        const selectedOrder = working.filter((id) => selected.has(id))
        if (!selectedOrder.length) return

        if (kind === 'front') {
          const hitLayer = Array.from(parent.children).find((child) => child.getAttribute('data-vib-hit-layer') === 'true') || null
          selectedOrder.forEach((id) => visualNodesFor(parent, id).forEach((node) => parent.insertBefore(node, hitLayer)))
          return
        }

        if (kind === 'back') {
          const firstUnselected = working.find((id) => !selected.has(id))
          const anchor = firstUnselected ? visualNodesFor(parent, firstUnselected)[0] || null : null
          if (!anchor) return
          selectedOrder.forEach((id) => visualNodesFor(parent, id).forEach((node) => parent.insertBefore(node, anchor)))
          return
        }

        if (kind === 'forward') {
          for (let i = working.length - 2; i >= 0; i -= 1) {
            if (!selected.has(working[i]) || selected.has(working[i + 1])) continue
            const currentId = working[i]
            const nextId = working[i + 1]
            const nextNodes = visualNodesFor(parent, nextId)
            const anchor = nextNodes.at(-1)?.nextSibling || null
            visualNodesFor(parent, currentId).forEach((node) => parent.insertBefore(node, anchor))
            ;[working[i], working[i + 1]] = [working[i + 1], working[i]]
          }
          return
        }

        for (let i = 1; i < working.length; i += 1) {
          if (!selected.has(working[i]) || selected.has(working[i - 1])) continue
          const currentId = working[i]
          const previousId = working[i - 1]
          const anchor = visualNodesFor(parent, previousId)[0] || null
          if (!anchor) continue
          visualNodesFor(parent, currentId).forEach((node) => parent.insertBefore(node, anchor))
          ;[working[i], working[i - 1]] = [working[i - 1], working[i]]
        }
      })
      commit('z-order', before, { kind }, beforeBounds, true)
    })
  }

  function onResize() {
    updateSelectionBox()
  }

  function openInlineTextEditor(id: string, wrapper: SVGGElement) {
    const object = objectsRef.current.find((item) => item.id === id)
    if (!object || object.locked || object.hidden || (object.textMode !== 'text' && !syntheticShapeSupportsText(object)) || !editableTextNode(wrapper)) return false
    setSelection([id])
    const stage = stageRef.current
    if (!stage) return false
    const box = wrapper.getBoundingClientRect()
    const stageBox = stage.getBoundingClientRect()
    const editor = {
      id,
      value: object.textContent || '',
      left: Math.max(0, box.left - stageBox.left - 4),
      top: Math.max(0, box.top - stageBox.top - 3),
      width: Math.max(80, box.width + 10),
      height: Math.max(30, box.height + 8),
    }
    textEditorRef.current = editor
    setTextEditor(editor)
    return true
  }

  function beginTextEdit(event: React.MouseEvent<HTMLDivElement>) {
    const prioritySynthetic = syntheticWrapperAtClientPoint(event.clientX, event.clientY)
    const priorityText = prioritySynthetic ? null : textWrapperAtClientPoint(event.clientX, event.clientY)
    const hitTarget = (event.target as Element).closest('[data-vib-hit-target]') as SVGGElement | null
    const directWrapper = hitTarget
      ? getWrapper(hitTarget.dataset.vibHitTarget || '')
      : (event.target as Element).closest('[data-vib-object]') as SVGGElement | null
    const selectionFallbackId = (event.target as Element).closest('.selection-box') && selectedRef.current.length === 1
      ? selectedRef.current[0]
      : undefined
    const fallbackWrapper = selectionFallbackId ? getWrapper(selectionFallbackId) : null
    const explicitWrapper = prioritySynthetic || directWrapper || fallbackWrapper
    const explicitObject = explicitWrapper
      ? objectsRef.current.find((item) => item.id === explicitWrapper.dataset.vibObject)
      : undefined
    const wrapper = explicitObject?.synthetic && explicitObject.textMode === 'text'
      ? explicitWrapper
      : priorityText || explicitWrapper
    if (!wrapper) return
    const id = wrapper.dataset.vibObject
    if (!id || !openInlineTextEditor(id, wrapper)) return
    event.preventDefault()
    event.stopPropagation()
  }

  function commitTextEdit(editor: TextEditor) {
    if (!textEditorRef.current || textEditorRef.current.id !== editor.id) return
    textEditorRef.current = null
    const current = objectsRef.current.find((object) => object.id === editor.id)
    if (!current) {
      setTextEditor(null)
      return
    }
    const nextText = editor.value
    const beforeText = current.textContent || ''
    if (nextText === beforeText) {
      setTextEditor(null)
      return
    }
    const before = selectedMatrices(objectsRef.current, [editor.id])
    const beforeBounds = collectSvgBoxes([editor.id])
    const next = objectsRef.current.map((object) => object.id === editor.id ? { ...object, textContent: nextText, textMode: syntheticShapeSupportsText(object) ? 'text' : object.textMode, textEdited: true } : object)
    updateObjects(next)
    historyRef.current.push(cloneSnapshot(next))
    if (historyRef.current.length > 80) historyRef.current.shift()
    futureRef.current = []
    onEdit(createEdit('text', [editor.id], before, before, { beforeText, afterText: nextText }, beforeBounds, beforeBounds))
    setTextEditor(null)
    requestAnimationFrame(() => updateSelectionBox([editor.id]))
  }

  function beginDrag(event: React.PointerEvent<HTMLDivElement>) {
    const scroll = scrollRef.current
    if (!scroll) return
    setContextMenu(null)
    const handleTarget = (event.target as Element).closest('.resize-handle') as HTMLElement | null
    const resizeHandle = handleTarget?.dataset.handle as ResizeHandle | undefined
    const pointUnderHandle = resizeHandle ? pointDataObjectAtClientPoint(event.clientX, event.clientY) : null
    if (resizeHandle && !pointUnderHandle) {
      event.preventDefault()
      startResize(event.pointerId, resizeHandle, event.shiftKey)
      return
    }
    if (event.button === 1 || (event.button === 0 && spaceDownRef.current)) {
      event.preventDefault()
      actionRef.current = {
        type: 'pan',
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        scrollLeft: scroll.scrollLeft,
        scrollTop: scroll.scrollTop,
      }
      scroll.classList.add('panning')
      return
    }
    if (event.button !== 0) return

    const prioritySynthetic = syntheticWrapperAtClientPoint(event.clientX, event.clientY)
    const priorityText = prioritySynthetic ? null : textWrapperAtClientPoint(event.clientX, event.clientY)
    const nearestDetachedPoint = prioritySynthetic || priorityText ? null : nearestDetachedDataObject(event.clientX, event.clientY)
    const nearestDensePoint = prioritySynthetic || priorityText || nearestDetachedPoint ? null : pointDataObjectAtClientPoint(event.clientX, event.clientY)
    const hitTarget = (event.target as Element).closest('[data-vib-hit-target]') as SVGGElement | null
    const directOwnerId = aggregateOwnerId(event.target as Element)
    const nearestAggregateMember = prioritySynthetic || priorityText || nearestDetachedPoint || nearestDensePoint || hitTarget || directOwnerId
      ? null
      : nearestLargeFigureMember(event.clientX, event.clientY)
    const ownerId = directOwnerId || nearestAggregateMember?.ownerId
    const target = prioritySynthetic || priorityText || (nearestDetachedPoint ? getWrapper(nearestDetachedPoint.id) : null) || (nearestDensePoint ? getWrapper(nearestDensePoint.id) : null) || (hitTarget
      ? getWrapper(hitTarget.dataset.vibHitTarget || '')
      : ownerId
        ? getWrapper(ownerId)
        : (event.target as Element).closest('[data-vib-object]') as SVGGElement | null)
    if (target) {
      const active = document.activeElement as HTMLElement | null
      if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) active.blur()
      event.preventDefault()
      const id = prioritySynthetic?.dataset.vibObject || priorityText?.dataset.vibObject || nearestDetachedPoint?.id || nearestDensePoint?.id || hitTarget?.dataset.vibHitTarget || ownerId || target.dataset.vibObject
      if (!id) return
      const object = objectsRef.current.find((item) => item.id === id)
      if (!object || object.locked) return
      const additive = event.ctrlKey || event.metaKey || event.shiftKey
      const previousSelection = selectedRef.current
      const nextSelection = !additive && previousSelection.length > 1 && previousSelection.includes(id)
        ? previousSelection
        : selectedWithGroup(id, additive)
      setSelection(nextSelection)
      const toggledOff = additive && previousSelection.includes(id) && !nextSelection.includes(id)
      if (toggledOff) {
        actionRef.current = null
        return
      }
      const before = selectedMatrices(objectsRef.current, nextSelection)
      actionRef.current = {
        type: 'move',
        pointerId: event.pointerId,
        start: toSvgPoint(event.clientX, event.clientY),
        ids: Object.keys(before),
        before,
        beforeBounds: collectSvgBoxes(Object.keys(before)),
      }
      return
    }

    const additive = event.ctrlKey || event.metaKey || event.shiftKey
    if (!additive) setSelection([])
    const rect = scroll.getBoundingClientRect()
    actionRef.current = {
      type: 'marquee',
      pointerId: event.pointerId,
      startX: event.clientX - rect.left + scroll.scrollLeft,
      startY: event.clientY - rect.top + scroll.scrollTop,
      additive,
      base: additive ? selectedRef.current : [],
    }
    setMarquee({ x: actionRef.current.startX, y: actionRef.current.startY, width: 0, height: 0 })
  }

  function beginResize(event: React.PointerEvent<HTMLButtonElement>, handle: ResizeHandle) {
    if (pointDataObjectAtClientPoint(event.clientX, event.clientY)) return
    event.preventDefault()
    event.stopPropagation()
    startResize(event.pointerId, handle, event.shiftKey)
  }

  function startResize(pointerId: number, handle: ResizeHandle, keepRatio: boolean) {
    const ids = selectedRef.current
    if (!ids.length) return
    const box = svgBox(ids)
    if (!box) return
    const before = selectedMatrices(objectsRef.current, ids)
    actionRef.current = {
      type: 'resize',
      pointerId,
      handle,
      box,
      ids: Object.keys(before),
      before,
      beforeBounds: collectSvgBoxes(Object.keys(before)),
      keepRatio,
    }
  }

  function openContextMenu(event: React.MouseEvent<HTMLDivElement>) {
    const scroll = scrollRef.current
    if (!scroll) return
    const selectionOverlay = (event.target as Element).closest('.selection-box')
    const overlaySelectedIds = selectionOverlay ? selectedRef.current : []
    const overlaySelectedId = overlaySelectedIds[0]
    const prioritySynthetic = syntheticWrapperAtClientPoint(event.clientX, event.clientY)
    const priorityText = prioritySynthetic ? null : textWrapperAtClientPoint(event.clientX, event.clientY)
    const nearestDetachedPoint = prioritySynthetic || priorityText ? null : nearestDetachedDataObject(event.clientX, event.clientY)
    const nearestDensePoint = prioritySynthetic || priorityText || nearestDetachedPoint ? null : pointDataObjectAtClientPoint(event.clientX, event.clientY)
    const hitTarget = (event.target as Element).closest('[data-vib-hit-target]') as SVGGElement | null
    const directOwnerId = aggregateOwnerId(event.target as Element)
    const nearestAggregateMember = prioritySynthetic || priorityText || nearestDensePoint || hitTarget || directOwnerId
      ? null
      : nearestLargeFigureMember(event.clientX, event.clientY)
    const ownerId = directOwnerId || nearestAggregateMember?.ownerId
    const sourceIndex = directOwnerId
      ? aggregateMemberSourceIndex(event.target as Element)
      : nearestAggregateMember?.sourceIndex
    const paintedId = document.elementsFromPoint(event.clientX, event.clientY)
      .map((element) => {
        const paintedHitTarget = element.closest('[data-vib-hit-target]') as SVGGElement | null
        if (paintedHitTarget?.dataset.vibHitTarget) return paintedHitTarget.dataset.vibHitTarget
        const paintedOwnerId = aggregateOwnerId(element)
        if (paintedOwnerId) return paintedOwnerId
        const wrapper = element.closest('[data-vib-object]') as SVGGElement | null
        return wrapper?.dataset.vibObject
      })
      .find((candidate): candidate is string => Boolean(candidate))
    const underlyingId = prioritySynthetic?.dataset.vibObject || priorityText?.dataset.vibObject || nearestDetachedPoint?.id || nearestDensePoint?.id || hitTarget?.dataset.vibHitTarget || ownerId || paintedId
    const overlayOwnsPoint = Boolean(overlaySelectedIds.length && (!underlyingId || overlaySelectedIds.includes(underlyingId)))
    const id = overlayOwnsPoint ? overlaySelectedId : underlyingId
    const target = id ? getWrapper(id) : null
    if (!id) {
      setContextMenu(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const object = objectsRef.current.find((item) => item.id === id)
    if (!object || object.hidden) return
    if (!overlayOwnsPoint) setSelection(selectedWithGroup(id, false))
    const rect = scroll.getBoundingClientRect()
    let memberLabel: string | undefined
    if (ownerId && sourceIndex !== undefined) {
      const member = getSvg()?.querySelector<SVGElement>(`[data-vib-owner="${ownerId}"][data-vib-source-index="${sourceIndex}"]`)
      const tag = member?.tagName.toLowerCase()
      memberLabel = tag === 'circle' || tag === 'ellipse' || tag === 'use'
        ? '点'
        : tag === 'rect'
          ? '单元格'
          : tag === 'path' || tag === 'polygon'
            ? '区域'
            : tag === 'line' || tag === 'polyline'
              ? '线段'
              : '元素'
    }
    setContextMenu({
      id,
      ownerId,
      sourceIndex,
      memberLabel,
      x: event.clientX - rect.left + scroll.scrollLeft,
      y: event.clientY - rect.top + scroll.scrollTop,
    })
  }

  function beginOverlayMove(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as Element).closest('.resize-handle')) return
    if (event.button === 1 || spaceDownRef.current) return
    const ids = selectedRef.current
    if (!ids.length || event.button !== 0) return
    if (event.detail >= 2 && ids.length === 1) {
      const object = objectsRef.current.find((item) => item.id === ids[0])
      const wrapper = getWrapper(ids[0])
      if (syntheticShapeSupportsText(object) && wrapper && openInlineTextEditor(ids[0], wrapper)) {
        event.preventDefault()
        event.stopPropagation()
        actionRef.current = null
        return
      }
    }
    if (ids.some((id) => objectsRef.current.find((item) => item.id === id)?.locked)) return
    const active = document.activeElement as HTMLElement | null
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) active.blur()

    // The HTML selection overlay sits above the SVG. In dense plots transparent
    // hit proxies overlap, so choose the geometrically nearest data point before
    // falling back to DOM paint order.
    const nearestDetachedPoint = nearestDetachedDataObject(event.clientX, event.clientY)
    const nearestDensePoint = nearestDetachedPoint ? null : pointDataObjectAtClientPoint(event.clientX, event.clientY)
    const nearestAggregateMember = nearestDetachedPoint || nearestDensePoint ? null : nearestLargeFigureMember(event.clientX, event.clientY)
    const paintedId = document.elementsFromPoint(event.clientX, event.clientY)
      .map((element) => {
        const hitTarget = element.closest('[data-vib-hit-target]') as SVGGElement | null
        if (hitTarget?.dataset.vibHitTarget) return hitTarget.dataset.vibHitTarget
        const ownerId = aggregateOwnerId(element)
        if (ownerId) return ownerId
        const wrapper = element.closest('[data-vib-object]') as SVGGElement | null
        return wrapper?.dataset.vibObject
      })
      .find((id): id is string => Boolean(id))
    const underlyingId = nearestDetachedPoint?.id || nearestDensePoint?.id || nearestAggregateMember?.ownerId || paintedId
    if (underlyingId && !ids.includes(underlyingId)) {
      const object = objectsRef.current.find((item) => item.id === underlyingId)
      if (object && !object.hidden && !object.locked) {
        event.preventDefault()
        event.stopPropagation()
        const additive = event.ctrlKey || event.metaKey || event.shiftKey
        const nextSelection = selectedWithGroup(underlyingId, additive)
        setSelection(nextSelection)
        const before = selectedMatrices(objectsRef.current, nextSelection)
        actionRef.current = {
          type: 'move',
          pointerId: event.pointerId,
          start: toSvgPoint(event.clientX, event.clientY),
          ids: Object.keys(before),
          before,
          beforeBounds: collectSvgBoxes(Object.keys(before)),
        }
        return
      }
    }
    event.preventDefault()
    event.stopPropagation()
    const before = selectedMatrices(objectsRef.current, ids)
    actionRef.current = {
      type: 'move',
      pointerId: event.pointerId,
      start: toSvgPoint(event.clientX, event.clientY),
      ids: Object.keys(before),
      before,
      beforeBounds: collectSvgBoxes(Object.keys(before)),
    }
  }

  function handlePointerMove(event: PointerEvent) {
    const action = actionRef.current
    if (!action) return
    if (action.type === 'pan') {
      const scroll = scrollRef.current
      if (!scroll) return
      scroll.scrollLeft = action.scrollLeft - (event.clientX - action.x)
      scroll.scrollTop = action.scrollTop - (event.clientY - action.y)
      return
    }
    if (action.type === 'marquee') {
      updateMarquee(event, action)
      return
    }
    if (action.type === 'move') {
      const point = toSvgPoint(event.clientX, event.clientY)
      const dx = point.x - action.start.x
      const dy = point.y - action.start.y
      updateObjects(objectsRef.current.map((object) => {
        const before = action.before[object.id]
        if (!before || object.locked) return object
        const delta = rootDeltaToLocal(object.id, dx, dy)
        return { ...object, matrix: { ...before, e: before.e + delta.x, f: before.f + delta.y } }
      }), false, false)
      return
    }
    if (action.type === 'resize') {
      resizeSelection(event, action)
    }
  }

  function handlePointerUp(event: PointerEvent) {
    const action = actionRef.current
    if (!action) return
    actionRef.current = null
    scrollRef.current?.classList.remove('panning')
    setMarquee(null)
    if (action.type === 'move' || action.type === 'resize') {
      onObjectsChange(objectsRef.current)
      updateSelectionBox()
    }
    if (action.type === 'move') {
      commit('move', action.before, undefined, action.beforeBounds)
      if (action.ids.length === 1) {
        const id = action.ids[0]
        const object = objectsRef.current.find((item) => item.id === id)
        const wrapper = getWrapper(id)
        const end = toSvgPoint(event.clientX, event.clientY)
        const moved = Math.hypot(end.x - action.start.x, end.y - action.start.y)
        if (syntheticShapeSupportsText(object) && wrapper && moved <= Math.max(1.5, 3 / Math.max(zoom, 0.2))) {
          const now = performance.now()
          const previous = syntheticClickRef.current
          const secondClick = Boolean(previous && previous.id === id && now - previous.at <= 450 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 8)
          if (secondClick) {
            syntheticClickRef.current = null
            openInlineTextEditor(id, wrapper)
          } else {
            syntheticClickRef.current = { id, at: now, x: event.clientX, y: event.clientY }
          }
        } else {
          syntheticClickRef.current = null
        }
      } else {
        syntheticClickRef.current = null
      }
    }
    if (action.type === 'resize') {
      syntheticClickRef.current = null
      commit('resize', action.before, { handle: action.handle, keepRatio: action.keepRatio }, action.beforeBounds)
    }
  }

  function updateMarquee(event: PointerEvent, action: MarqueeAction) {
    const scroll = scrollRef.current
    if (!scroll) return
    const rect = scroll.getBoundingClientRect()
    const x = event.clientX - rect.left + scroll.scrollLeft
    const y = event.clientY - rect.top + scroll.scrollTop
    const left = Math.min(action.startX, x)
    const top = Math.min(action.startY, y)
    const width = Math.abs(x - action.startX)
    const height = Math.abs(y - action.startY)
    setMarquee({ x: left, y: top, width, height })
    const client = {
      left: rect.left + left - scroll.scrollLeft,
      top: rect.top + top - scroll.scrollTop,
      right: rect.left + left + width - scroll.scrollLeft,
      bottom: rect.top + top + height - scroll.scrollTop,
    }
    const hits = objectsRef.current
      .filter((object) => !object.hidden && !object.locked)
      .filter((object) => {
        const wrapper = getWrapper(object.id)
        if (!wrapper) return false
        const box = wrapper.getBoundingClientRect()
        return box.right >= client.left && box.left <= client.right && box.bottom >= client.top && box.top <= client.bottom
      })
      .map((object) => object.id)
    setSelection(Array.from(new Set([...action.base, ...hits])))
  }

  function resizeSelection(event: PointerEvent, action: ResizeAction) {
    const point = toSvgPoint(event.clientX, event.clientY)
    const box = action.box
    let anchorX = box.x
    let anchorY = box.y
    let movingX = box.x + box.width
    let movingY = box.y + box.height
    if (action.handle.includes('w')) {
      anchorX = box.x + box.width
      movingX = point.x
    } else if (action.handle.includes('e')) {
      anchorX = box.x
      movingX = point.x
    }
    if (action.handle.includes('n')) {
      anchorY = box.y + box.height
      movingY = point.y
    } else if (action.handle.includes('s')) {
      anchorY = box.y
      movingY = point.y
    }

    let scaleX = action.handle === 'n' || action.handle === 's' ? 1 : (movingX - anchorX) / ((action.handle.includes('w') ? box.x : box.x + box.width) - anchorX)
    let scaleY = action.handle === 'e' || action.handle === 'w' ? 1 : (movingY - anchorY) / ((action.handle.includes('n') ? box.y : box.y + box.height) - anchorY)
    if (!Number.isFinite(scaleX) || Math.abs(scaleX) < 0.03) scaleX = scaleX < 0 ? -0.03 : 0.03
    if (!Number.isFinite(scaleY) || Math.abs(scaleY) < 0.03) scaleY = scaleY < 0 ? -0.03 : 0.03
    if (action.keepRatio) {
      const chosen = Math.abs(scaleX - 1) > Math.abs(scaleY - 1) ? scaleX : scaleY
      if (action.handle !== 'n' && action.handle !== 's') scaleX = chosen
      if (action.handle !== 'e' && action.handle !== 'w') scaleY = chosen
    }
    const transform = new DOMMatrix().translate(anchorX, anchorY).scale(scaleX, scaleY).translate(-anchorX, -anchorY)
    updateObjects(objectsRef.current.map((object) => {
      const before = action.before[object.id]
      if (!before || object.locked) return object
      return { ...object, matrix: applyRootTransform(object.id, before, transform) }
    }), false, false)
  }

  function handleKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null
    const editingText = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    if (event.code === 'Space' && !editingText) {
      spaceDownRef.current = true
      scrollRef.current?.classList.add('space-ready')
      event.preventDefault()
      return
    }
    if (editingText) return
    const key = event.key.toLowerCase()
    const isArrowNudge = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && selectedRef.current.length > 0
    if (!isArrowNudge) flushKeyboardNudge()
    if (event.key === 'Tab') {
      event.preventDefault()
      cycleSelection(event.shiftKey ? -1 : 1)
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'y') {
      event.preventDefault()
      redo()
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'a') {
      event.preventDefault()
      setSelection(objectsRef.current.filter((object) => !object.hidden && !object.locked).map((object) => object.id))
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'd' && selectedRef.current.length) {
      event.preventDefault()
      duplicateSelection()
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === 'g') {
      event.preventDefault()
      runCommand({ id: Date.now(), type: event.shiftKey ? 'ungroup' : 'group' })
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'f') {
      event.preventDefault()
      runCommand({ id: Date.now(), type: 'z-order', kind: 'front' })
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'b') {
      event.preventDefault()
      runCommand({ id: Date.now(), type: 'z-order', kind: 'back' })
      return
    }
    if ((event.ctrlKey || event.metaKey) && (key === '+' || key === '=')) {
      event.preventDefault()
      onZoomChange(Math.min(3, zoom + 0.1))
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === '-') {
      event.preventDefault()
      onZoomChange(Math.max(0.2, zoom - 0.1))
      return
    }
    if ((event.ctrlKey || event.metaKey) && key === '0') {
      event.preventDefault()
      fitCanvas()
      return
    }
    if (event.altKey && event.key === 'F10') {
      event.preventDefault()
      window.dispatchEvent(new CustomEvent('vib:toggle-inspector'))
      return
    }
    if ((event.key === 'Enter' || event.key === 'F2') && selectedRef.current.length === 1) {
      const id = selectedRef.current[0]
      const object = objectsRef.current.find((item) => item.id === id)
      const wrapper = getWrapper(id)
      if (syntheticShapeSupportsText(object) && wrapper && openInlineTextEditor(id, wrapper)) {
        event.preventDefault()
        return
      }
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      setSelection([])
      return
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedRef.current.length) {
      event.preventDefault()
      const ids = selectedRef.current
      applyCommandUpdate('hide', ids, (items) => items.map((object) => (ids.includes(object.id) ? { ...object, hidden: true } : object)), { keyboard: true }, true)
      setSelection([])
      return
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && selectedRef.current.length) {
      event.preventDefault()
      const step = event.altKey ? 0.25 : event.shiftKey ? 10 : 1
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      const idsKey = [...selectedRef.current].sort().join('|')
      let batch = keyboardNudgeRef.current
      if (!batch || batch.idsKey !== idsKey) {
        flushKeyboardNudge()
        batch = {
          idsKey,
          before: selectedMatrices(objectsRef.current, selectedRef.current),
          beforeBounds: collectSvgBoxes(selectedRef.current),
          dx: 0,
          dy: 0,
          timer: null,
        }
        keyboardNudgeRef.current = batch
      }
      batch.dx += dx
      batch.dy += dy
      updateObjects(objectsRef.current.map((object) => {
        if (!batch?.before[object.id] || object.locked) return object
        const delta = rootDeltaToLocal(object.id, dx, dy)
        return { ...object, matrix: { ...object.matrix, e: object.matrix.e + delta.x, f: object.matrix.f + delta.y } }
      }), false, false)
      if (batch.timer !== null) window.clearTimeout(batch.timer)
      batch.timer = window.setTimeout(() => flushKeyboardNudge(), 260)
    }
  }

  function flushKeyboardNudge() {
    const batch = keyboardNudgeRef.current
    if (!batch) return
    keyboardNudgeRef.current = null
    if (batch.timer !== null) window.clearTimeout(batch.timer)
    onObjectsChange(objectsRef.current)
    updateSelectionBox()
    commit('move', batch.before, { keyboard: true, dx: batch.dx, dy: batch.dy, batched: true }, batch.beforeBounds)
  }

  function selectionAfterHistoryJump(before: IntentObject[], after: IntentObject[]) {
    const afterById = new Map(after.map((object) => [object.id, object]))
    const retained = selectedRef.current.filter((id) => {
      const object = afterById.get(id)
      return Boolean(object && !object.hidden && !object.locked)
    })
    if (retained.length) return retained
    const beforeById = new Map(before.map((object) => [object.id, object]))
    return after
      .filter((object) => !object.hidden && !object.locked && editableStateChanged(beforeById.get(object.id), object))
      .map((object) => object.id)
  }

  function undo() {
    if (historyRef.current.length < 2) return
    const before = cloneSnapshot(objectsRef.current)
    const current = historyRef.current.pop()
    if (current) futureRef.current.push(cloneSnapshot(current))
    const previous = historyRef.current[historyRef.current.length - 1]
    const snapshot = cloneSnapshot(previous)
    const nextSelection = selectionAfterHistoryJump(before, snapshot)
    updateObjects(snapshot)
    reconcileStackOrder(snapshot)
    setSelection(nextSelection)
  }

  function redo() {
    const next = futureRef.current.pop()
    if (!next) return
    const before = cloneSnapshot(objectsRef.current)
    historyRef.current.push(cloneSnapshot(next))
    const snapshot = cloneSnapshot(next)
    const nextSelection = selectionAfterHistoryJump(before, snapshot)
    updateObjects(snapshot)
    reconcileStackOrder(snapshot)
    setSelection(nextSelection)
  }

  function centerCanvas() {
    const scroll = scrollRef.current
    const stage = stageRef.current
    if (!scroll || !stage) return
    scroll.scrollLeft = Math.max(0, stage.offsetLeft + stage.offsetWidth / 2 - scroll.clientWidth / 2)
    scroll.scrollTop = Math.max(0, stage.offsetTop + stage.offsetHeight / 2 - scroll.clientHeight / 2)
  }

  function fitCanvas() {
    const scroll = scrollRef.current
    if (!scroll) return
    const availableWidth = Math.max(220, scroll.clientWidth - 160)
    const availableHeight = Math.max(180, scroll.clientHeight - 160)
    const nextZoom = Math.min(3, Math.max(0.2, Math.min(availableWidth / vbW, availableHeight / vbH)))
    onZoomChange(nextZoom)
    requestAnimationFrame(() => requestAnimationFrame(centerCanvas))
  }

  function updateSelectionBox(ids = selectedRef.current, notifyMetrics = true) {
    const box = clientBox(ids)
    const stage = stageRef.current
    const selection = stage?.querySelector('.selection-box') as HTMLDivElement | null
    if (!selection || !stage) return
    if (!box) {
      selection.style.display = 'none'
      selection.classList.remove('compact-selection')
      selection.classList.remove('compact-data-selection')
      if (notifyMetrics) onSelectionMetricsChange(null)
      return
    }
    const stageRect = stage.getBoundingClientRect()
    selection.style.display = 'block'
    selection.style.left = `${box.left - stageRect.left}px`
    selection.style.top = `${box.top - stageRect.top}px`
    selection.style.width = `${box.width}px`
    selection.style.height = `${box.height}px`
    const compact = box.width < 34 || box.height < 34
    const compactData = compact && ids.length > 0 && ids.every((id) => objectsRef.current.find((object) => object.id === id)?.interactionRole === 'data')
    selection.classList.toggle('compact-selection', compact)
    selection.classList.toggle('compact-data-selection', compactData)
    selection.classList.toggle('toolbar-below', box.top - stageRect.top < 42)
    if (notifyMetrics) onSelectionMetricsChange(svgBox(ids))
  }

  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const scroll = scrollRef.current
    if (!scroll) return
    const rect = scroll.getBoundingClientRect()
    const localX = event.clientX - rect.left + scroll.scrollLeft
    const localY = event.clientY - rect.top + scroll.scrollTop
    const factor = event.deltaY < 0 ? 1.1 : 0.9
    const nextZoom = Math.min(3, Math.max(0.2, zoom * factor))
    const ratio = nextZoom / zoom
    onZoomChange(nextZoom)
    requestAnimationFrame(() => {
      scroll.scrollLeft = localX * ratio - (event.clientX - rect.left)
      scroll.scrollTop = localY * ratio - (event.clientY - rect.top)
    })
  }

  const handles: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const selectedSyntheticWrapper = selectedIds.length === 1 ? getWrapper(selectedIds[0]) : null
  const selectedSyntheticShapeId = selectedSyntheticWrapper?.dataset.vibSynthetic === 'true' && selectedSyntheticWrapper.querySelector('[data-vib-shape-with-text="true"]')
    ? selectedIds[0]
    : undefined
  const selectedSyntheticEditableTextId = selectedSyntheticWrapper?.dataset.vibSynthetic === 'true' && editableTextNode(selectedSyntheticWrapper)
    ? selectedIds[0]
    : undefined
  const contextObject = contextMenu ? objectsRef.current.find((object) => object.id === contextMenu.id) : undefined
  const contextReattachBlock = contextObject ? detachedReattachBlock(contextObject) : undefined
  const detachedObjects = objectsRef.current.filter((object) => object.aggregateKind === 'detached-member')
  const blockedDetachedCount = detachedObjects.filter((object) => Boolean(detachedReattachBlock(object))).length
  const reattachableDetachedIds = detachedObjects.filter((object) => !detachedReattachBlock(object)).map((object) => object.id)

  return (
    <div ref={scrollRef} className="canvas-scroll" onPointerDown={beginDrag} onDoubleClick={beginTextEdit} onContextMenu={openContextMenu} onWheel={handleWheel} onAuxClick={(event) => event.preventDefault()}>
      <div className="canvas-pasteboard">
        <div ref={stageRef} className="svg-stage-shell" style={{ width: vbW * zoom, height: vbH * zoom }}>
          <div ref={svgHostRef} className="svg-stage" />
          {textEditor && (
            <input
              autoFocus
              className="inline-text-editor"
              value={textEditor.value}
              style={{ left: textEditor.left, top: textEditor.top, width: textEditor.width, height: textEditor.height }}
              onChange={(event) => {
                const next = { ...textEditor, value: event.target.value }
                textEditorRef.current = next
                setTextEditor(next)
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  event.currentTarget.blur()
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  event.currentTarget.dataset.cancelled = 'true'
                  event.currentTarget.blur()
                }
              }}
              onBlur={(event) => {
                if (event.currentTarget.dataset.cancelled === 'true') {
                  textEditorRef.current = null
                  setTextEditor(null)
                }
                else commitTextEdit(textEditor)
              }}
              aria-label="编辑文字内容"
            />
          )}
          <div className={`selection-box${selectedSyntheticShapeId ? ' synthetic-text-shape-selection' : ''}`}>
            <div className="selection-hit-area" onPointerDown={beginOverlayMove} title="拖动所选对象" />
            <button
              type="button"
              className="selection-toolbar-trigger"
              aria-label="对象快捷操作"
              title="对象快捷操作"
              onPointerDown={(event) => event.stopPropagation()}
            >•••</button>
            <div className="selection-toolbar" onPointerDown={(event) => event.stopPropagation()}>
              {selectedIds.length > 1 && !selectedIds.some((id) => objectsRef.current.find((object) => object.id === id)?.groupId) && (
                <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'group' })}>组合</button>
              )}
              {selectedIds.some((id) => objectsRef.current.find((object) => object.id === id)?.groupId) && (
                <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'ungroup' })}>取消组合</button>
              )}
              {selectedIds.some((id) => objectsRef.current.find((object) => object.id === id)?.semanticGroupId) && (
                <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'split-series' })}>拆开数据系列</button>
              )}
              {selectedSyntheticEditableTextId && (
                <button type="button" onClick={() => {
                  const wrapper = getWrapper(selectedSyntheticEditableTextId)
                  if (wrapper) openInlineTextEditor(selectedSyntheticEditableTextId, wrapper)
                }}>编辑文字</button>
              )}
              <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'duplicate' })}>复制</button>
              <button type="button" onClick={onRequestInspector}>属性</button>
              <button type="button" onClick={onRequestAI}>问 AI</button>
              <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'hide' })}>隐藏</button>
            </div>
            {handles.map((handle) => (
              <button
                key={handle}
                type="button"
                className={`resize-handle ${handle}`}
                data-handle={handle}
                aria-label={`resize ${handle}`}
                onPointerDown={(event) => beginResize(event, handle)}
              />
            ))}
          </div>
        </div>
      </div>
      {marquee && <div className="marquee-box" style={{ left: marquee.x, top: marquee.y, width: marquee.width, height: marquee.height }} />}
      {contextMenu && (
        <div className="canvas-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} onPointerDown={(event) => event.stopPropagation()}>
          {contextMenu.ownerId && contextMenu.sourceIndex !== undefined && (
            <>
              <button type="button" onClick={() => detachAggregateMember(contextMenu.ownerId!, contextMenu.sourceIndex!)}>
                单独编辑这个{contextMenu.memberLabel || '元素'}
              </button>
              <button type="button" onClick={() => detachAggregateNeighborhood(contextMenu.ownerId!, contextMenu.sourceIndex!, 20)}>
                展开附近 20 个{contextMenu.memberLabel || '元素'}
              </button>
              <button type="button" onClick={() => detachAggregateNeighborhood(contextMenu.ownerId!, contextMenu.sourceIndex!, 100)}>
                展开附近 100 个{contextMenu.memberLabel || '元素'}
              </button>
            </>
          )}
          {contextObject?.aggregateKind === 'detached-member' && (
            <>
              {contextReattachBlock ? (
                <button type="button" disabled>{contextReattachBlock === 'locked' ? '已锁定，先解锁再收回' : '已单独调整层级，保持展开'}</button>
              ) : (
                <button type="button" onClick={() => reattachDetachedMembers([contextMenu.id])}>收回这个元素（保留修改）</button>
              )}
              {detachedObjects.length > 1 && reattachableDetachedIds.length > 0 && (
                <button type="button" onClick={() => reattachDetachedMembers(reattachableDetachedIds)}>
                  {blockedDetachedCount ? '收回可收回对象（保留修改）' : '收回全部已展开对象（保留修改）'}
                </button>
              )}
              {blockedDetachedCount > 0 && detachedObjects.length > 1 && (
                <button type="button" disabled>{blockedDetachedCount} 个锁定/独立层级对象保持展开</button>
              )}
            </>
          )}
          {contextObject?.semanticGroupId && (
            <button type="button" onClick={() => { setSelection([contextMenu.id]); runCommand({ id: Date.now(), type: 'split-series' }); setContextMenu(null) }}>拆开这个数据系列</button>
          )}
          <button type="button" disabled={!hasLinkedData || !onRequestData} onClick={() => { setContextMenu(null); onRequestData?.() }}>
            {hasLinkedData ? '查看关联数据' : '无关联数据'}
          </button>
          <button type="button" onClick={() => { setSelection([contextMenu.id]); runCommand({ id: Date.now(), type: 'duplicate' }); setContextMenu(null) }}>复制</button>
          <button type="button" onClick={() => { setContextMenu(null); onRequestInspector?.() }}>属性</button>
          <button type="button" onClick={() => { setContextMenu(null); onRequestAI?.() }}>问 AI</button>
        </div>
      )}
      <span className="canvas-schema-badge">{intent.schema}</span>
    </div>
  )
}
