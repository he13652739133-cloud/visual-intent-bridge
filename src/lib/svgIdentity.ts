import type { IntentObject } from './visualIntent'

const NON_VISUAL_TAGS = new Set(['defs', 'title', 'desc', 'metadata', 'style', 'clippath', 'mask', 'lineargradient', 'radialgradient', 'pattern', 'symbol'])
const LEAF_VISUAL_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image', 'foreignobject'])

export type EditableSvgNode = {
  node: Element
  sourcePath: number[]
}

function hashString(input: string) {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

function normalized(value?: string | null) {
  return (value || '').replace(/\s+/g, ' ').trim()
}

function childIndex(node: Element) {
  const parent = node.parentElement
  if (!parent) return -1
  return Array.from(parent.children).indexOf(node)
}

function pathFromRoot(node: Element, root: Element) {
  const out: number[] = []
  let current: Element | null = node
  while (current && current !== root) {
    const index = childIndex(current)
    if (index < 0) return []
    out.unshift(index)
    current = current.parentElement
  }
  return current === root ? out : []
}

function isGlyphGroup(node: Element) {
  if (node.tagName.toLowerCase() !== 'g') return false
  const children = Array.from(node.children)
  return children.length > 0 && children.every((child) => child.tagName.toLowerCase() === 'use')
}

function isSingleClippedShapeGroup(node: Element) {
  if (node.tagName.toLowerCase() !== 'g' || !node.getAttribute('clip-path')) return false
  const visualChildren = Array.from(node.children).filter((child) => !NON_VISUAL_TAGS.has(child.tagName.toLowerCase()))
  return visualChildren.length === 1 && LEAF_VISUAL_TAGS.has(visualChildren[0].tagName.toLowerCase())
}

/**
 * Returns the objects a human should be able to select/edit.
 *
 * Base R svg() usually emits root-level paths and glyph <g><use/></g> blocks,
 * while svglite wraps most artwork in nested clipped groups.  Treating only
 * root children as objects makes svglite one giant uneditable object, so this
 * walker keeps glyph groups intact but descends through layout/container groups.
 */
export function collectEditableSvgNodes(root: Element): EditableSvgNode[] {
  const out: EditableSvgNode[] = []
  const visit = (node: Element) => {
    const tag = node.tagName.toLowerCase()
    if (NON_VISUAL_TAGS.has(tag)) return
    if (isGlyphGroup(node) || isSingleClippedShapeGroup(node)) {
      out.push({ node, sourcePath: pathFromRoot(node, root) })
      return
    }
    if (LEAF_VISUAL_TAGS.has(tag)) {
      out.push({ node, sourcePath: pathFromRoot(node, root) })
      return
    }
    Array.from(node.children).forEach(visit)
  }
  Array.from(root.children).forEach(visit)
  return out
}

export function nodeAtSourcePath(root: Element, sourcePath?: number[]) {
  if (!sourcePath?.length) return null
  let current: Element = root
  for (const index of sourcePath) {
    const next = current.children.item(index)
    if (!next) return null
    current = next
  }
  return current
}

function hrefOf(node: Element) {
  return node.getAttribute('href') || node.getAttribute('xlink:href') || node.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ''
}

function pathShapeKey(path: Element) {
  const d = normalized(path.getAttribute('d'))
  if (!d) return ''
  const nums = d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) || []
  if (nums.length < 4) return `raw:${hashString(d)}`
  const x0 = nums[0]
  const y0 = nums[1]
  const shifted = nums.map((value, index) => Number((value - (index % 2 === 0 ? x0 : y0)).toFixed(3)))
  return `shape:${hashString(shifted.join(','))}`
}

export function identityForNode(node: Element, index: number) {
  const tag = node.tagName.toLowerCase()
  const keys: string[] = []
  const sourceId = node.getAttribute('id') || ''
  if (sourceId) keys.push(`id:${sourceId}`)

  if (tag === 'path') {
    const d = normalized(node.getAttribute('d'))
    if (d) keys.push(`path:${hashString(d)}`)
    const shape = pathShapeKey(node)
    if (shape) {
      const fill = normalized(node.getAttribute('fill')).toLowerCase()
      const stroke = normalized(node.getAttribute('stroke')).toLowerCase()
      keys.push(`${shape}|fill:${fill}|stroke:${stroke}`)
      keys.push(shape)
    }
  }

  if (tag === 'rect') {
    const attrs = ['x', 'y', 'width', 'height', 'rx', 'ry'].map((name) => `${name}:${normalized(node.getAttribute(name))}`).join('|')
    keys.push(`rect:${hashString(attrs)}`)
  }

  if (tag === 'line') {
    const attrs = ['x1', 'y1', 'x2', 'y2'].map((name) => `${name}:${normalized(node.getAttribute(name))}`).join('|')
    keys.push(`line:${hashString(attrs)}`)
  }

  if (tag === 'circle') {
    const attrs = ['cx', 'cy', 'r'].map((name) => `${name}:${normalized(node.getAttribute(name))}`).join('|')
    keys.push(`circle:${hashString(attrs)}`)
  }

  if (tag === 'ellipse') {
    const attrs = ['cx', 'cy', 'rx', 'ry'].map((name) => `${name}:${normalized(node.getAttribute(name))}`).join('|')
    keys.push(`ellipse:${hashString(attrs)}`)
  }

  if (tag === 'polyline' || tag === 'polygon') {
    const points = normalized(node.getAttribute('points'))
    if (points) keys.push(`${tag}:${hashString(points)}`)
  }

  const descendantPaths = Array.from(node.querySelectorAll('path'))
  if (descendantPaths.length) {
    const pathDs = descendantPaths.map((path) => normalized(path.getAttribute('d'))).filter(Boolean)
    if (pathDs.length) keys.push(`group-paths:${hashString(pathDs.join('||'))}`)
  }

  const uses = Array.from(node.querySelectorAll('use')).map((use) => hrefOf(use)).filter(Boolean)
  if (uses.length) keys.push(`glyphs:${hashString(uses.join('|'))}`)

  const images = Array.from(node.querySelectorAll('image')).map((image) => hrefOf(image)).filter(Boolean)
  if (images.length) keys.push(`images:${hashString(images.join('|'))}`)

  const childTags = Array.from(node.children).map((child) => child.tagName.toLowerCase()).join(',')
  if (childTags) keys.push(`children:${tag}:${childTags}`)

  const text = normalized(node.textContent)
  if (text) keys.push(`text:${hashString(text)}`)
  if (!keys.length) keys.push(`fallback:${tag}:${index}`)

  let semanticRole = tag
  if (tag === 'g' && descendantPaths.length === 1 && /Z/i.test(descendantPaths[0].getAttribute('d') || '')) semanticRole = '框 / 插图边界'
  else if (tag === 'g' && uses.length) semanticRole = '文字 / 标签'
  else if (tag === 'path') semanticRole = '路径图形'
  else if (tag === 'rect') semanticRole = '矩形'
  else if (tag === 'line' || tag === 'polyline') semanticRole = '线条'
  else if (tag === 'circle' || tag === 'ellipse') semanticRole = '数据点 / 圆形'
  else if (tag === 'text') semanticRole = '文字 / 标签'

  return { identityKeys: Array.from(new Set(keys)), semanticRole }
}

export function enrichObjectsWithSvgIdentity(svgText: string, objects: IntentObject[]) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const root = doc.documentElement
  if (root.querySelector('parsererror')) return objects
  const editable = collectEditableSvgNodes(root)
  return objects.map((object) => {
    const node = object.sourcePath?.length
      ? nodeAtSourcePath(root, object.sourcePath)
      : editable[object.sourceIndex]?.node
    if (!node) return object
    const identity = identityForNode(node, object.sourceIndex)
    return {
      ...object,
      sourcePath: object.sourcePath?.length ? object.sourcePath : editable[object.sourceIndex]?.sourcePath,
      identityKeys: object.identityKeys?.length ? object.identityKeys : identity.identityKeys,
      semanticRole: object.semanticRole || identity.semanticRole,
      textContent: object.textContent || normalized(node.textContent) || undefined,
    }
  })
}

