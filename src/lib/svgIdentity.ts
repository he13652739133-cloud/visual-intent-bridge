import type { IntentObject } from './visualIntent'

const IGNORED_ROOT_TAGS = new Set(['defs', 'title', 'desc', 'metadata'])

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

  return { identityKeys: Array.from(new Set(keys)), semanticRole }
}

export function enrichObjectsWithSvgIdentity(svgText: string, objects: IntentObject[]) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const root = doc.documentElement
  if (root.querySelector('parsererror')) return objects
  const visual = Array.from(root.children).filter((node) => !IGNORED_ROOT_TAGS.has(node.tagName.toLowerCase()))
  return objects.map((object) => {
    const node = visual[object.sourceIndex]
    if (!node) return object
    const identity = identityForNode(node, object.sourceIndex)
    return {
      ...object,
      identityKeys: object.identityKeys?.length ? object.identityKeys : identity.identityKeys,
      semanticRole: object.semanticRole || identity.semanticRole,
    }
  })
}

