import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Bounds, GeometryOverride, IntentEdit, IntentObject, Matrix6, ObjectStyle, VisualIntentDocument } from '../lib/visualIntent'
import { applyIntentSnapshot, createEdit, identityMatrix, matrixToString, selectedMatrices } from '../lib/visualIntent'
import { collectEditableSvgNodes, identityForNode } from '../lib/svgIdentity'

export type CanvasCommand =
  | { id: number; type: 'align'; kind: 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' }
  | { id: number; type: 'distribute'; axis: 'horizontal' | 'vertical' }
  | { id: number; type: 'group' | 'ungroup' | 'lock' | 'unlock' | 'hide' | 'show' }
  | { id: number; type: 'z-order'; kind: 'forward' | 'backward' | 'front' | 'back' }
  | { id: number; type: 'style'; patch: StylePatch; reset?: boolean }
  | { id: number; type: 'set-bounds'; bounds: Partial<Bounds>; keepRatio: boolean }
  | { id: number; type: 'apply-intent'; objects: IntentObject[] }
  | { id: number; type: 'ai-actions'; actions: AiCanvasAction[]; targetIds?: string[] }

export type AiCanvasAction =
  | { type: 'move'; dx: number; dy: number }
  | { type: 'resize'; x?: number; y?: number; width?: number; height?: number; keepRatio?: boolean }
  | { type: 'style'; patch: StylePatch }
  | { type: 'shape'; shape: 'circle' }
  | { type: 'group' | 'ungroup' | 'hide' | 'show' | 'lock' | 'unlock' }
  | { type: 'align'; kind: 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' }
  | { type: 'distribute'; axis: 'horizontal' | 'vertical' }
  | { type: 'z-order'; kind: 'forward' | 'backward' | 'front' | 'back' }

export type StylePatch = { [K in keyof ObjectStyle]?: ObjectStyle[K] | null }

type Props = {
  svgText: string
  filePath?: string
  selectedIds: string[]
  onSelectionChange: (ids: string[]) => void
  onObjectsChange: (objects: IntentObject[]) => void
  onSelectionMetricsChange: (bounds: Bounds | null) => void
  onEdit: (edit: IntentEdit) => void
  onRequestInspector?: () => void
  onRequestAI?: () => void
  zoom: number
  onZoomChange: (zoom: number) => void
  fitSignal: number
  command?: CanvasCommand
  intent: VisualIntentDocument
}

type Point = { x: number; y: number }
type ClientBox = { left: number; top: number; right: number; bottom: number; width: number; height: number }
type SvgBox = { x: number; y: number; width: number; height: number }
type Snapshot = IntentObject[]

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
  if (!['path', 'line', 'polyline', 'circle', 'ellipse', 'polygon'].includes(tag)) return ''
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

function rectCoverageRole(node: Element, viewX: number, viewY: number, viewWidth: number, viewHeight: number) {
  if (node.tagName.toLowerCase() !== 'rect') return null
  const widthAttr = node.getAttribute('width') || ''
  const heightAttr = node.getAttribute('height') || ''
  if (widthAttr.trim() === '100%' && heightAttr.trim() === '100%' && isVisibleLightFill(node)) return 'canvas'
  const x = svgNumber(node, 'x')
  const y = svgNumber(node, 'y')
  const width = svgNumber(node, 'width')
  const height = svgNumber(node, 'height')
  if (!width || !height || !isVisibleLightFill(node)) return null
  const coversCanvas =
    x <= viewX + viewWidth * 0.03 &&
    y <= viewY + viewHeight * 0.03 &&
    x + width >= viewX + viewWidth * 0.97 &&
    y + height >= viewY + viewHeight * 0.97
  if (coversCanvas) return 'canvas'
  const ratio = (width * height) / Math.max(1, viewWidth * viewHeight)
  return ratio >= 0.22 ? 'panel' : null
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

  const colorMembers = new Map<string, number[]>()
  visual.forEach((node, index) => {
    const color = dataColorKey(node)
    if (!color) return
    colorMembers.set(color, [...(colorMembers.get(color) || []), index])
  })
  const seriesKeys = new Map<string, string>()
  const seriesLabels = new Map<string, number>()
  let seriesNo = 0
  colorMembers.forEach((members, color) => {
    if (members.length < 2) return
    seriesNo += 1
    seriesKeys.set(color, `data-series-${seriesNo}`)
    seriesLabels.set(color, seriesNo)
  })

  visual.forEach((node, i) => {
    const wrapper = doc.createElementNS(NS, 'g')
    const objectId = `obj-${i}`
    const label = classify(node, i)
    const identity = identityForNode(node, i)
    wrapper.setAttribute('data-vib-object', objectId)
    wrapper.setAttribute('data-vib-label', label)
    wrapper.setAttribute('class', 'vib-object')
    node.replaceWith(wrapper)
    wrapper.appendChild(node)
    const backgroundKind = rectCoverageRole(node, viewX, viewY, viewWidth, viewHeight)
    const color = dataColorKey(node)
    const semanticGroupId = color ? seriesKeys.get(color) : undefined
    const isData = Boolean(semanticGroupId)
    const hasLiveText = node.tagName.toLowerCase() === 'text' || node.querySelector('text') !== null
    const hasGlyphText = !hasLiveText && node.querySelector('use') !== null
    const isText = hasLiveText || hasGlyphText
    const isGrid = Boolean(node.getAttribute('clip-path')) && (() => {
      const candidate = node.tagName.toLowerCase() === 'g' ? node.querySelector('path, line') : node
      const stroke = candidate ? styleValue(candidate, 'stroke') : ''
      return Boolean(stroke && isNeutralColor(stroke) && (candidate?.getAttribute('stroke-dasharray') || candidate?.getAttribute('style')?.includes('dash')))
    })()
    const interactionRole: IntentObject['interactionRole'] = backgroundKind
      ? 'background'
      : isData
        ? 'data'
        : isText
          ? 'text'
          : isGrid
            ? 'grid'
          : 'other'
    wrapper.dataset.vibRole = interactionRole
    if (semanticGroupId) wrapper.dataset.vibSemanticGroup = semanticGroupId

    if (isData && ['path', 'line', 'polyline', 'circle', 'ellipse', 'polygon'].includes(node.tagName.toLowerCase())) {
      const proxy = node.cloneNode(false) as SVGElement
      proxy.removeAttribute('id')
      proxy.removeAttribute('style')
      proxy.setAttribute('data-vib-hit-proxy', 'true')
      proxy.setAttribute('fill', 'transparent')
      proxy.setAttribute('fill-opacity', '0')
      proxy.setAttribute('stroke', 'transparent')
      proxy.setAttribute('stroke-opacity', '0')
      proxy.setAttribute('stroke-width', String(Math.max(12, Number.parseFloat(styleValue(node, 'stroke-width') || '1') + 10)))
      proxy.setAttribute('pointer-events', 'stroke')
      wrapper.appendChild(proxy)
    }

    objects.push({
      id: objectId,
      sourceIndex: i,
      sourcePath: editable[i]?.sourcePath,
      sourceId: node.getAttribute('id') || undefined,
      label: backgroundKind === 'canvas' ? '画布背景' : backgroundKind === 'panel' ? '面板背景' : isData ? `数据系列 ${seriesLabels.get(color) || 1} · ${label}` : label,
      tag: node.tagName.toLowerCase(),
      matrix: identityMatrix(),
      hidden: false,
      locked: Boolean(backgroundKind),
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      identityKeys: identity.identityKeys,
      semanticRole: backgroundKind === 'canvas' ? '画布背景' : backgroundKind === 'panel' ? '面板背景' : isData ? '数据系列' : identity.semanticRole,
      semanticGroupId,
      interactionRole,
      textContent: node.textContent?.replace(/\s+/g, ' ').trim() || undefined,
      textMode: hasLiveText ? 'text' : hasGlyphText ? 'glyph' : undefined,
    })
  })

  const firstObject = Array.from(root.children).find((child) => child.hasAttribute('data-vib-object')) || null
  const backgroundWrappers = Array.from(root.children).filter((child) => child.getAttribute('data-vib-role') === 'background')
  if (firstObject) backgroundWrappers.reverse().forEach((wrapper) => root.insertBefore(wrapper, firstObject))

  root.removeAttribute('width')
  root.removeAttribute('height')
  root.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  return { markup: new XMLSerializer().serializeToString(root), objects }
}

function cloneSnapshot(objects: IntentObject[]): Snapshot {
  return objects.map((object) => ({
    ...object,
    matrix: { ...object.matrix },
    bounds: { ...object.bounds },
    style: object.style ? { ...object.style } : undefined,
    geometry: object.geometry ? { ...object.geometry } : undefined,
    identityKeys: object.identityKeys ? [...object.identityKeys] : undefined,
    sourcePath: object.sourcePath ? [...object.sourcePath] : undefined,
  }))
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

function primaryShape(wrapper: SVGGElement) {
  const source = wrapper.firstElementChild as SVGElement | null
  if (!source) return null
  const tag = source.tagName.toLowerCase()
  if (tag === 'rect' || tag === 'path') return source
  const shapes = Array.from(source.querySelectorAll<SVGElement>('rect, path'))
  return shapes.length === 1 ? shapes[0] : null
}

function applyGeometryOverride(wrapper: SVGGElement, geometry: GeometryOverride | undefined, bounds: Bounds) {
  const shape = primaryShape(wrapper)
  if (!shape) return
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

function matrixChanged(a?: Matrix6, b?: Matrix6) {
  if (!a || !b) return false
  return a.a !== b.a || a.b !== b.b || a.c !== b.c || a.d !== b.d || a.e !== b.e || a.f !== b.f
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

export default function VisualCanvas({
  svgText,
  selectedIds,
  onSelectionChange,
  onObjectsChange,
  onSelectionMetricsChange,
  onEdit,
  onRequestInspector,
  onRequestAI,
  zoom,
  onZoomChange,
  fitSignal,
  command,
  intent,
}: Props) {
  const parsed = useMemo(() => parseAndWrap(svgText), [svgText])
  const scrollRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const svgHostRef = useRef<HTMLDivElement>(null)
  const actionRef = useRef<CanvasAction | null>(null)
  const objectsRef = useRef<IntentObject[]>(parsed.objects)
  const selectedRef = useRef<string[]>(selectedIds)
  const historyRef = useRef<Snapshot[]>([])
  const futureRef = useRef<Snapshot[]>([])
  const spaceDownRef = useRef(false)
  const [objects, setObjects] = useState<IntentObject[]>(parsed.objects)
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(null)

  const viewBox = useMemo(() => {
    const doc = new DOMParser().parseFromString(parsed.markup, 'image/svg+xml')
    return doc.documentElement.getAttribute('viewBox') || '0 0 960 640'
  }, [parsed.markup])
  const [, , vbW = 960, vbH = 640] = viewBox.split(/\s+/).map(Number)

  useLayoutEffect(() => {
    if (svgHostRef.current) svgHostRef.current.innerHTML = parsed.markup
  }, [parsed.markup])

  useLayoutEffect(() => {
    selectedRef.current = selectedIds
    applyDomState(objectsRef.current, selectedIds)
    updateSelectionBox()
  }, [selectedIds])

  useLayoutEffect(() => {
    objectsRef.current = objects
    onObjectsChange(objects)
    applyDomState(objects, selectedIds)
  }, [objects])

  useLayoutEffect(() => {
    selectedRef.current = []
    const initial = cloneSnapshot(parsed.objects)
    objectsRef.current = initial
    setObjects(initial)
    onSelectionChange([])
    requestAnimationFrame(() => {
      const measured = measureObjects(initial)
      objectsRef.current = measured
      historyRef.current = [cloneSnapshot(measured)]
      futureRef.current = []
      setObjects(measured)
      applyDomState(measured, [])
      centerCanvas()
    })
  }, [parsed.markup])

  useEffect(() => {
    const onMove = (event: PointerEvent) => handlePointerMove(event)
    const onUp = (event: PointerEvent) => handlePointerUp(event)
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event)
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
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  useEffect(() => updateSelectionBox(), [zoom, objects, selectedIds])

  useEffect(() => {
    if (fitSignal > 0) fitCanvas()
  }, [fitSignal])

  useEffect(() => {
    if (command) runCommand(command)
  }, [command])

  function getSvg() {
    return stageRef.current?.querySelector('svg') as SVGSVGElement | null
  }

  function getWrapper(id: string) {
    return getSvg()?.querySelector(`[data-vib-object="${CSS.escape(id)}"]`) as SVGGElement | null
  }

  function applyObjectStyle(wrapper: SVGGElement, style?: ObjectStyle) {
    const textNodes = Array.from(wrapper.querySelectorAll<SVGElement>('text, tspan'))
    const useNodes = Array.from(wrapper.querySelectorAll<SVGElement>('use'))
    const shapeNodes = Array.from(wrapper.querySelectorAll<SVGElement>('path, rect, circle, ellipse, polygon, polyline, line'))
      .filter((node) => !node.hasAttribute('data-vib-hit-proxy'))
    const source = wrapper.firstElementChild as SVGElement | null
    const setOrClear = (node: SVGElement, property: string, value?: string | number) => {
      if (value === undefined || value === null || value === '') node.style.removeProperty(property)
      else node.style.setProperty(property, String(value))
    }
    textNodes.forEach((node) => {
      setOrClear(node, 'font-family', style?.fontFamily)
      setOrClear(node, 'font-size', style?.fontSize === undefined ? undefined : `${style.fontSize}px`)
      setOrClear(node, 'fill', style?.textColor)
    })
    if (!textNodes.length && useNodes.length && source) {
      // Base R svg() often converts text to glyph <use> nodes. The font face/size
      // cannot be reconstructed reliably, but color still inherits from the group.
      setOrClear(source, 'fill', style?.textColor)
    }
    shapeNodes.forEach((node) => {
      if (node.getAttribute('fill') !== 'none') setOrClear(node, 'fill', style?.fill)
      setOrClear(node, 'stroke', style?.stroke)
      setOrClear(node, 'stroke-width', style?.strokeWidth)
    })
  }

  function applyDomState(nextObjects: IntentObject[], ids = selectedRef.current) {
    const svg = getSvg()
    if (!svg) return
    nextObjects.forEach((object) => {
      const wrapper = svg.querySelector(`[data-vib-object="${CSS.escape(object.id)}"]`) as SVGGElement | null
      if (!wrapper) return
      wrapper.setAttribute('transform', matrixToString(object.matrix))
      wrapper.dataset.selected = ids.includes(object.id) ? 'true' : 'false'
      wrapper.dataset.locked = object.locked ? 'true' : 'false'
      wrapper.dataset.hidden = object.hidden ? 'true' : 'false'
      wrapper.style.display = object.hidden ? 'none' : ''
      wrapper.style.pointerEvents = object.hidden || object.locked
        ? 'none'
        : object.interactionRole === 'text'
          ? 'bounding-box'
          : 'visiblePainted'
      applyGeometryOverride(wrapper, object.geometry, object.bounds)
      applyObjectStyle(wrapper, object.style)
    })
  }

  function measureObjects(base = objectsRef.current) {
    const svg = getSvg()
    if (!svg) return base
    return base.map((object) => {
      const wrapper = svg.querySelector(`[data-vib-object="${CSS.escape(object.id)}"]`) as SVGGElement | null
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

  function selectionUnits(ids = selectedRef.current) {
    const units = new Map<string, string[]>()
    ids.forEach((id) => {
      const object = objectsRef.current.find((item) => item.id === id)
      if (!object || object.hidden) return
      const key = object.groupId || object.semanticGroupId || object.id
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
      : object.semanticGroupId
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
    onSelectionChange(ids)
    applyDomState(objectsRef.current, ids)
    updateSelectionBox(ids)
  }

  function cycleSelection(direction: 1 | -1) {
    const units: string[][] = []
    const seen = new Set<string>()
    objectsRef.current.forEach((object) => {
      if (object.hidden || object.locked) return
      const key = object.groupId || object.semanticGroupId || object.id
      if (seen.has(key)) return
      seen.add(key)
      const ids = object.groupId
        ? objectsRef.current.filter((item) => item.groupId === object.groupId && !item.hidden && !item.locked).map((item) => item.id)
        : object.semanticGroupId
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

  function updateObjects(next: IntentObject[]) {
    objectsRef.current = next
    onObjectsChange(next)
    setObjects(next)
    applyDomState(next)
    requestAnimationFrame(() => updateSelectionBox())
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
    const next = updater(objectsRef.current)
    updateObjects(next)
    requestAnimationFrame(() => commit(action, before, meta, beforeBounds, force))
  }

  function translateIds(ids: string[], dx: number, dy: number) {
    if (!dx && !dy) return
    updateObjects(objectsRef.current.map((object) => {
      if (!ids.includes(object.id) || object.locked) return object
      return { ...object, matrix: { ...object.matrix, e: object.matrix.e + dx, f: object.matrix.f + dy } }
    }))
  }

  function runCommand(nextCommand: CanvasCommand) {
    if (nextCommand.type === 'ai-actions') {
      if (nextCommand.targetIds?.length) setSelection(nextCommand.targetIds)
      const actions = [...nextCommand.actions].sort((a, b) => Number(a.type === 'hide') - Number(b.type === 'hide'))
      actions.forEach((action, index) => {
        if (action.type === 'move') {
          const ids = selectedRef.current
          applyCommandUpdate('move', ids, (items) => items.map((object) => (
            ids.includes(object.id) && !object.locked
              ? { ...object, matrix: { ...object.matrix, e: object.matrix.e + action.dx, f: object.matrix.f + action.dy } }
              : object
          )), { ai: true, dx: action.dx, dy: action.dy }, true)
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

  function applyIntentObjects(intentObjects: IntentObject[]) {
    const applied = applyIntentSnapshot(objectsRef.current, intentObjects, { copyStyle: true })
    updateObjects(applied.objects)
    historyRef.current.push(cloneSnapshot(applied.objects))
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
      return { ...object, matrix: { ...object.matrix, e: object.matrix.e + delta.x, f: object.matrix.f + delta.y } }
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
      return { ...object, matrix: { ...object.matrix, e: object.matrix.e + delta.x, f: object.matrix.f + delta.y } }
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
      const next = transform.multiply(domMatrix(base))
      return { ...object, matrix: { a: next.a, b: next.b, c: next.c, d: next.d, e: next.e, f: next.f } }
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
    updateObjects(order)
    requestAnimationFrame(() => {
      const selectedWrappers = ids.map(getWrapper).filter((wrapper): wrapper is SVGGElement => Boolean(wrapper))
      const byParent = new Map<Element, SVGGElement[]>()
      selectedWrappers.forEach((wrapper) => {
        const parent = wrapper.parentElement
        if (!parent) return
        byParent.set(parent, [...(byParent.get(parent) || []), wrapper])
      })
      byParent.forEach((wrappers, parent) => {
        const selected = new Set(wrappers)
        if (kind === 'front') {
          wrappers.forEach((wrapper) => parent.appendChild(wrapper))
          return
        }
        if (kind === 'back') {
          const firstEditable = Array.from(parent.children).find((child) => child.hasAttribute('data-vib-object')) || null
          wrappers.slice().reverse().forEach((wrapper) => parent.insertBefore(wrapper, firstEditable))
          return
        }
        if (kind === 'forward') {
          wrappers.slice().reverse().forEach((wrapper) => {
            let next = wrapper.nextElementSibling
            while (next && selected.has(next as SVGGElement)) next = next.nextElementSibling
            if (next) parent.insertBefore(wrapper, next.nextElementSibling)
          })
          return
        }
        wrappers.forEach((wrapper) => {
          let previous = wrapper.previousElementSibling
          while (previous && selected.has(previous as SVGGElement)) previous = previous.previousElementSibling
          if (previous) parent.insertBefore(wrapper, previous)
        })
      })
      commit('z-order', before, { kind }, beforeBounds, true)
    })
  }

  function onResize() {
    updateSelectionBox()
  }

  function beginDrag(event: React.PointerEvent<HTMLDivElement>) {
    const scroll = scrollRef.current
    if (!scroll) return
    const handleTarget = (event.target as Element).closest('.resize-handle') as HTMLElement | null
    const resizeHandle = handleTarget?.dataset.handle as ResizeHandle | undefined
    if (resizeHandle) {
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

    const target = (event.target as Element).closest('[data-vib-object]') as SVGGElement | null
    if (target) {
      event.preventDefault()
      const id = target.dataset.vibObject
      if (!id) return
      const object = objectsRef.current.find((item) => item.id === id)
      if (!object || object.locked) return
      const additive = event.ctrlKey || event.metaKey || event.shiftKey
      const nextSelection = selectedWithGroup(id, additive)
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

  function beginOverlayMove(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as Element).closest('.resize-handle')) return
    if (event.button === 1 || spaceDownRef.current) return
    const ids = selectedRef.current
    if (!ids.length || event.button !== 0) return
    if (ids.some((id) => objectsRef.current.find((item) => item.id === id)?.locked)) return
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
        return { ...object, matrix: { ...before, e: before.e + dx, f: before.f + dy } }
      }))
      return
    }
    if (action.type === 'resize') {
      resizeSelection(event, action)
    }
  }

  function handlePointerUp(_event: PointerEvent) {
    const action = actionRef.current
    if (!action) return
    actionRef.current = null
    scrollRef.current?.classList.remove('panning')
    setMarquee(null)
    if (action.type === 'move') commit('move', action.before, undefined, action.beforeBounds)
    if (action.type === 'resize') commit('resize', action.before, { handle: action.handle, keepRatio: action.keepRatio }, action.beforeBounds)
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
      const next = transform.multiply(domMatrix(before))
      return { ...object, matrix: { a: next.a, b: next.b, c: next.c, d: next.d, e: next.e, f: next.f } }
    }))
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
      const before = selectedMatrices(objectsRef.current, selectedRef.current)
      const beforeBounds = collectSvgBoxes(selectedRef.current)
      updateObjects(objectsRef.current.map((object) => {
        if (!before[object.id] || object.locked) return object
        return { ...object, matrix: { ...object.matrix, e: object.matrix.e + dx, f: object.matrix.f + dy } }
      }))
      requestAnimationFrame(() => commit('move', before, { keyboard: true, dx, dy }, beforeBounds))
    }
  }

  function undo() {
    if (historyRef.current.length < 2) return
    const current = historyRef.current.pop()
    if (current) futureRef.current.push(cloneSnapshot(current))
    const previous = historyRef.current[historyRef.current.length - 1]
    updateObjects(cloneSnapshot(previous))
  }

  function redo() {
    const next = futureRef.current.pop()
    if (!next) return
    historyRef.current.push(cloneSnapshot(next))
    updateObjects(cloneSnapshot(next))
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

  function updateSelectionBox(ids = selectedRef.current) {
    const box = clientBox(ids)
    const stage = stageRef.current
    const selection = stage?.querySelector('.selection-box') as HTMLDivElement | null
    if (!selection || !stage) return
    if (!box) {
      selection.style.display = 'none'
      selection.classList.remove('compact-selection')
      onSelectionMetricsChange(null)
      return
    }
    const stageRect = stage.getBoundingClientRect()
    selection.style.display = 'block'
    selection.style.left = `${box.left - stageRect.left}px`
    selection.style.top = `${box.top - stageRect.top}px`
    selection.style.width = `${box.width}px`
    selection.style.height = `${box.height}px`
    selection.classList.toggle('compact-selection', box.width < 34 || box.height < 34)
    selection.classList.toggle('toolbar-below', box.top - stageRect.top < 42)
    onSelectionMetricsChange(svgBox(ids))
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

  return (
    <div ref={scrollRef} className="canvas-scroll" onPointerDown={beginDrag} onWheel={handleWheel} onAuxClick={(event) => event.preventDefault()}>
      <div className="canvas-pasteboard">
        <div ref={stageRef} className="svg-stage-shell" style={{ width: vbW * zoom, height: vbH * zoom }}>
          <div ref={svgHostRef} className="svg-stage" />
          <div className="selection-box">
            <div className="selection-hit-area" onPointerDown={beginOverlayMove} title="拖动所选对象" />
            <div className="selection-toolbar" onPointerDown={(event) => event.stopPropagation()}>
              {selectedIds.length > 1 && !selectedIds.some((id) => objectsRef.current.find((object) => object.id === id)?.groupId) && (
                <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'group' })}>组合</button>
              )}
              {selectedIds.some((id) => objectsRef.current.find((object) => object.id === id)?.groupId) && (
                <button type="button" onClick={() => runCommand({ id: Date.now(), type: 'ungroup' })}>取消组合</button>
              )}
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
      <span className="canvas-schema-badge">{intent.schema}</span>
    </div>
  )
}
