import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  Bot,
  Braces,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  Group,
  Keyboard,
  Lock,
  Maximize2,
  Focus,
  PanelLeft,
  PanelRight,
  Save,
  Sparkles,
  Ungroup,
  Unlock,
  RotateCcw,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import VisualCanvas from './components/VisualCanvas'
import type { AiCanvasAction, CanvasCommand } from './components/VisualCanvas'
import type { Bounds, IntentEdit, IntentObject, ObjectStyle, VisualIntentDocument, VisualIntentTemplate } from './lib/visualIntent'
import { applyIntentSnapshot, applyTemplate, createEmptyIntent, createTemplate, matrixToString, selectedMatrices } from './lib/visualIntent'
import { enrichObjectsWithSvgIdentity } from './lib/svgIdentity'
import logoUrl from '../logo.jpg'

const DEMO_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 640">
  <rect width="960" height="640" fill="#ffffff"/>
  <g id="chart-title"><text x="70" y="74" font-family="Segoe UI, sans-serif" font-size="28" font-weight="600" fill="#111">Visual Intent Bridge</text><text x="70" y="106" font-family="Segoe UI, sans-serif" font-size="16" fill="#737373">Stop describing “a little left”. Just move it.</text></g>
  <g id="plot"><rect x="70" y="160" width="610" height="360" rx="14" fill="#f8f8f8" stroke="#e5e5e5"/><path d="M120 450 C210 420 245 330 330 350 S470 230 620 220" fill="none" stroke="#4f74d0" stroke-width="6"/><circle cx="120" cy="450" r="8" fill="#4f74d0"/><circle cx="330" cy="350" r="8" fill="#4f74d0"/><circle cx="620" cy="220" r="8" fill="#4f74d0"/></g>
  <g id="legend"><rect x="716" y="190" width="170" height="116" rx="12" fill="#ffffff" stroke="#e5e5e5"/><circle cx="744" cy="225" r="7" fill="#4f74d0"/><text x="765" y="231" font-family="Segoe UI, sans-serif" font-size="15" fill="#222">AI output</text><text x="738" y="272" font-family="Segoe UI, sans-serif" font-size="13" fill="#737373">Drag me directly</text></g>
  <g id="note"><rect x="716" y="342" width="170" height="132" rx="12" fill="#fff8f5" stroke="#f2d7ca"/><text x="738" y="378" font-family="Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#7b3215">Editing = Prompting</text><text x="738" y="406" font-family="Segoe UI, sans-serif" font-size="12" fill="#6c4d41">Your edits become</text><text x="738" y="428" font-family="Segoe UI, sans-serif" font-size="12" fill="#6c4d41">structured intent.</text></g>
</svg>`

type Message = { role: 'user' | 'assistant'; content: string }
type AiProposal = {
  summary: string
  actions: (AiCanvasAction | { type: 'replay-r' })[]
  targetIds: string[]
}
type CanvasCommandInput = CanvasCommand extends infer Command
  ? Command extends { id: number }
    ? Omit<Command, 'id'>
    : never
  : never

export default function App() {
  const [svgText, setSvgText] = useState(DEMO_SVG)
  const [filePath, setFilePath] = useState<string | undefined>()
  const [objects, setObjects] = useState<IntentObject[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectionMetrics, setSelectionMetrics] = useState<Bounds | null>(null)
  const [command, setCommand] = useState<CanvasCommand | undefined>()
  const [keepRatio, setKeepRatio] = useState(false)
  const [layerQuery, setLayerQuery] = useState('')
  const [intent, setIntent] = useState<VisualIntentDocument>(() => createEmptyIntent())
  const [zoom, setZoom] = useState(0.92)
  const [fitSignal, setFitSignal] = useState(0)
  const [tools, setTools] = useState<ToolInfo[]>([])
  const [aiStatus, setAiStatus] = useState<AiProviderStatus[]>([])
  const [aiProvider, setAiProvider] = useState<'deepseek' | 'ark'>('deepseek')
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: '我是视觉协作助手。你可以先拖动画布里的对象，再让我分析你刚才真正改了什么。' },
  ])
  const [prompt, setPrompt] = useState('')
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const [asking, setAsking] = useState(false)
  const [aiProposal, setAiProposal] = useState<AiProposal | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [toast, setToast] = useState('')
  const objectsRef = useRef<IntentObject[]>([])
  const selectedObjects = useMemo(() => objects.filter((object) => selectedIds.includes(object.id)), [objects, selectedIds])
  const selectedStyle = selectedObjects[0]?.style

  const fileStem = useMemo(() => {
    if (!filePath) return '未命名图'
    return (filePath.split(/[\\/]/).pop() || '未命名图').replace(/\.svg$/i, '')
  }, [filePath])

  useEffect(() => {
    window.vib?.discoverTools?.().then(setTools).catch(() => setTools([]))
    window.vib?.aiStatus?.().then((status) => {
      setAiStatus(status.providers)
      if (status.defaultProvider === 'ark' || status.defaultProvider === 'deepseek') setAiProvider(status.defaultProvider)
    }).catch(() => setAiStatus([]))
  }, [])

  useEffect(() => {
    setIntent((current) => ({ ...current, objects }))
  }, [objects])

  useEffect(() => {
    function handleViewShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      const modifier = event.ctrlKey || event.metaKey
      if (modifier && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (event.shiftKey) saveTemplate()
        else saveIntent()
        return
      }
      if (target?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (event.key === 'Escape' && focusMode) {
        setFocusMode(false)
        return
      }
      if (event.key.toLowerCase() === 'h') {
        setFocusMode((value) => !value)
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', handleViewShortcut)
    return () => window.removeEventListener('keydown', handleViewShortcut)
  }, [focusMode, objects, intent, fileStem])

  useEffect(() => {
    const toggleInspector = () => setInspectorOpen((value) => !value)
    window.addEventListener('vib:toggle-inspector', toggleInspector)
    return () => window.removeEventListener('vib:toggle-inspector', toggleInspector)
  }, [])

  function notify(message: string) {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? '' : current)), 2600)
  }

  async function upgradeLegacyIdentity<T extends { source?: { filePath?: string }; objects: IntentObject[] }>(document: T): Promise<T> {
    if (document.objects.some((object) => object.identityKeys?.length)) return document
    const sourcePath = document.source?.filePath
    if (!sourcePath || !window.vib?.readSvgPath) return document
    try {
      const source = await window.vib.readSvgPath(sourcePath)
      return { ...document, objects: enrichObjectsWithSvgIdentity(source.content, document.objects) }
    } catch {
      return document
    }
  }

  function tagLabel(tag: string) {
    const labels: Record<string, string> = {
      g: '组', path: '路径', rect: '矩形', text: '文字', circle: '圆形', ellipse: '椭圆',
      polygon: '多边形', polyline: '折线', line: '线条', image: '图片', foreignobject: '嵌入对象',
    }
    return labels[tag.toLowerCase()] || tag
  }

  function editActionLabel(action: IntentEdit['action']) {
    const labels: Record<IntentEdit['action'], string> = {
      move: '移动', resize: '缩放', align: '对齐', distribute: '等距', group: '组合', ungroup: '取消组合',
      hide: '隐藏', show: '显示', lock: '锁定', unlock: '解锁', 'z-order': '调整层级', style: '样式', geometry: '几何形状', 'template-apply': '套用版式',
    }
    return labels[action]
  }

  function applyStylePatch(patch: { [K in keyof ObjectStyle]?: ObjectStyle[K] | null }, reset = false) {
    if (!selectedIds.length) return
    issueCommand({ type: 'style', patch, reset })
  }

  async function openSvg() {
    if (!window.vib) return
    const result = await window.vib.openSvg()
    if (!result) return
    setSvgText(result.content)
    setFilePath(result.filePath)
    objectsRef.current = []
    setIntent(createEmptyIntent(result.filePath))
    setSelectedIds([])
    notify(`已打开：${result.filePath.split(/[\\/]/).pop()}`)
  }

  function addEdit(edit: IntentEdit) {
    setIntent((current) => ({ ...current, edits: [...current.edits, edit] }))
  }

  function handleObjectsChange(next: IntentObject[]) {
    objectsRef.current = next
    setObjects(next)
  }

  function issueCommand(next: CanvasCommandInput) {
    setCommand({ ...next, id: Date.now() + Math.random() })
  }

  function updateBox(bounds: Partial<Bounds>) {
    if (!selectionMetrics) return
    issueCommand({ type: 'set-bounds', bounds, keepRatio })
  }

  async function saveIntent() {
    if (!window.vib) return
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const saved = await window.vib.saveJson({
      content: JSON.stringify({ ...intent, objects: currentObjects }, null, 2),
      defaultPath: `${fileStem}_调整记录.vib.json`,
      title: '保存这次调整',
    })
    if (saved) notify(`调整记录已保存：${saved}`)
  }

  async function openIntent() {
    if (!window.vib) return
    const result = await window.vib.openJson({ title: '载入之前保存的调整记录', buttonLabel: '载入调整' })
    if (!result) return
    const parsed = JSON.parse(result.content) as VisualIntentDocument
    const loaded = await upgradeLegacyIdentity(parsed)
    if (loaded.schema !== 'visual-intent/v0.1') throw new Error('不支持的 Visual Intent schema')
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const applied = applyIntentSnapshot(currentObjects, loaded.objects, { copyStyle: true })
    const crossFigure = Boolean(loaded.source.filePath && filePath && loaded.source.filePath !== filePath)
    if (crossFigure) {
      const lines = [
        '这份调整来自另一张图，将按结构对应到当前图。',
        `已匹配对象：${applied.report.matched}`,
        `结构指纹匹配：${applied.report.identityMatched}`,
        `未匹配对象：${applied.report.unmatched.length}`,
        `匹配不确定：${applied.report.ambiguous.length}`,
        `重新建立组合：${applied.report.groupsRebuilt} 组`,
        `隐藏 / 删除对象：${applied.report.hiddenApplied} 个`,
      ]
      if (!window.confirm(`${lines.join('\n')}\n\n确认套用到当前图？`)) return
    }
    setIntent({
      ...loaded,
      source: { kind: 'svg', filePath, importedAt: new Date().toISOString() },
      objects: applied.objects,
    })
    issueCommand({ type: 'apply-intent', objects: applied.objects })
    notify(`已载入调整：匹配 ${applied.report.matched} 个对象，重建 ${applied.report.groupsRebuilt} 组`)
  }

  async function replayWithR() {
    if (!window.vib) return
    if (!filePath) {
      setMessages((current) => [...current, { role: 'assistant', content: '请先打开本地 SVG，再执行 R replay。内置演示图没有源文件路径。' }])
      return
    }
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const result = await window.vib.replayR({ sourceSvgPath: filePath, intent: { ...intent, objects: currentObjects } })
    const status = result.code === 0 ? 'R replay 完成' : 'R replay 失败'
    if (result.code === 0) notify(`R 已重新出图：${result.outputPath}`)
    setMessages((current) => [...current, {
      role: 'assistant',
      content: `${status}\nsource: ${result.sourcePath}\nintent: ${result.intentPath}\noutput: ${result.outputPath}\n${result.stderr || result.stdout}`,
    }])
  }

  async function saveTemplate() {
    if (!window.vib) return
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const name = `${fileStem}_版式`
    const template = createTemplate(name, { ...intent, objects: currentObjects }, currentObjects)
    const saved = await window.vib.saveJson({
      content: JSON.stringify(template, null, 2),
      defaultPath: `${name}.vib-template.json`,
      title: '保存版式模板（可在保存窗口里改文件名）',
      buttonLabel: '保存版式',
    })
    if (saved) notify(`版式模板已保存：${saved}`)
  }

  async function openTemplate() {
    if (!window.vib) return
    const result = await window.vib.openJson({ title: '选择一个版式模板', buttonLabel: '套用这个版式' })
    if (!result) return
    const parsed = JSON.parse(result.content) as VisualIntentTemplate
    const template = await upgradeLegacyIdentity(parsed)
    if (template.schema !== 'visual-intent-template/v0.1') throw new Error('不支持的 Visual Intent Template schema')
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const beforeIds = currentObjects.map((object) => object.id)
    const before = selectedMatrices(currentObjects, beforeIds)
    const applied = applyTemplate(currentObjects, template)
    const lines = [
      `版式：${applied.report.templateName}`,
      `已匹配对象：${applied.report.matched}`,
      `未匹配对象：${applied.report.unmatched.length}`,
      `匹配不确定：${applied.report.ambiguous.length}`,
      `结构指纹匹配：${applied.report.identityMatched}`,
      `重新建立组合：${applied.report.groupsRebuilt} 组`,
      `隐藏 / 删除对象：${applied.report.hiddenApplied} 个`,
      `将修改：${applied.report.copied.map((item) => item.objectId).join(', ') || '无'}`,
    ]
    if (!window.confirm(`${lines.join('\n')}\n\n确认只套用位置、大小和组合关系，不替换当前图的数据、颜色和文字内容？`)) return
    issueCommand({ type: 'apply-intent', objects: applied.objects })
    const changedIds = applied.report.copied.map((item) => item.objectId)
    addEdit({
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      action: 'template-apply',
      objectIds: changedIds,
      before,
      after: selectedMatrices(applied.objects, beforeIds),
      meta: { report: applied.report, templatePath: result.filePath },
    })
    notify(`版式已套用：匹配 ${applied.report.matched} 个对象`)
  }

  function applyStyleToExportNode(node: Element, style?: ObjectStyle) {
    if (!style) return
    const textNodes = [
      ...(node.matches('text, tspan') ? [node as unknown as SVGElement] : []),
      ...Array.from(node.querySelectorAll<SVGElement>('text, tspan')),
    ]
    const shapeNodes = [
      ...(node.matches('path, rect, circle, ellipse, polygon, polyline, line') ? [node as unknown as SVGElement] : []),
      ...Array.from(node.querySelectorAll<SVGElement>('path, rect, circle, ellipse, polygon, polyline, line')),
    ]
    textNodes.forEach((item) => {
      if (style.fontFamily) item.style.fontFamily = style.fontFamily
      if (style.fontSize) item.style.fontSize = `${style.fontSize}px`
      if (style.textColor) item.style.fill = style.textColor
    })
    shapeNodes.forEach((item) => {
      if (style.fill && item.getAttribute('fill') !== 'none') item.style.fill = style.fill
      if (style.stroke) item.style.stroke = style.stroke
      if (style.strokeWidth !== undefined) item.style.strokeWidth = String(style.strokeWidth)
    })
  }

  function applyGeometryToExportNode(node: Element, object: IntentObject) {
    if (object.geometry?.type !== 'circle') return
    const tag = node.tagName.toLowerCase()
    let shape: Element | null = tag === 'path' || tag === 'rect' ? node : null
    if (!shape) {
      const shapes = Array.from(node.querySelectorAll('path, rect'))
      if (shapes.length === 1) shape = shapes[0]
    }
    if (!shape) return
    const bounds = object.bounds
    const size = Math.max(1, Math.min(bounds.width, bounds.height))
    const radius = size / 2
    const cx = bounds.x + bounds.width / 2
    const cy = bounds.y + bounds.height / 2
    if (shape.tagName.toLowerCase() === 'rect') {
      shape.setAttribute('x', String(cx - radius))
      shape.setAttribute('y', String(cy - radius))
      shape.setAttribute('width', String(size))
      shape.setAttribute('height', String(size))
      shape.setAttribute('rx', String(radius))
      shape.setAttribute('ry', String(radius))
      return
    }
    shape.setAttribute('d', `M ${cx - radius} ${cy} A ${radius} ${radius} 0 1 0 ${cx + radius} ${cy} A ${radius} ${radius} 0 1 0 ${cx - radius} ${cy} Z`)
  }

  async function exportSvg() {
    if (!window.vib) return
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
    const root = doc.documentElement
    const visual = Array.from(root.children).filter((node) => !['defs', 'title', 'desc', 'metadata'].includes(node.tagName.toLowerCase()))
    visual.forEach((node, i) => {
      const object = currentObjects[i]
      if (!object) return
      const wrapper = doc.createElementNS('http://www.w3.org/2000/svg', 'g')
      wrapper.setAttribute('transform', matrixToString(object.matrix))
      if (object.hidden) wrapper.setAttribute('display', 'none')
      applyGeometryToExportNode(node, object)
      applyStyleToExportNode(node, object.style)
      node.replaceWith(wrapper)
      wrapper.appendChild(node)
    })
    const saved = await window.vib.saveSvg({ content: new XMLSerializer().serializeToString(root), defaultPath: `${fileStem}_编辑版.svg` })
    if (saved) notify(`已导出：${saved}`)
  }

  function parseAiProposal(content: string, targetIds: string[]): AiProposal | null {
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)
    let candidate = fenced?.[1]?.trim() || content.trim()
    if (!candidate.startsWith('{')) {
      const first = candidate.indexOf('{')
      const last = candidate.lastIndexOf('}')
      if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
    }
    try {
      const parsed = JSON.parse(candidate) as { summary?: string; actions?: unknown[] }
      const actions: AiProposal['actions'] = []
      for (const raw of parsed.actions || []) {
        if (!raw || typeof raw !== 'object') continue
        const action = raw as Record<string, unknown>
        const type = String(action.type || action.op || '')
        if (type === 'move') {
          const dx = Number(action.dx || 0)
          const dy = Number(action.dy || 0)
          if (Number.isFinite(dx) && Number.isFinite(dy)) actions.push({ type: 'move', dx, dy })
        } else if (type === 'resize') {
          const resize: Extract<AiCanvasAction, { type: 'resize' }> = { type: 'resize' }
          ;(['x', 'y', 'width', 'height'] as const).forEach((key) => {
            if (action[key] === undefined || action[key] === null) return
            const value = Number(action[key])
            if (Number.isFinite(value)) resize[key] = value
          })
          if (typeof action.keepRatio === 'boolean') resize.keepRatio = action.keepRatio
          actions.push(resize)
        } else if (type === 'style' && action.patch && typeof action.patch === 'object') {
          const rawPatch = action.patch as Record<string, unknown>
          const patch: { [K in keyof ObjectStyle]?: ObjectStyle[K] | null } = {}
          if (typeof rawPatch.fontFamily === 'string') patch.fontFamily = rawPatch.fontFamily
          if (Number.isFinite(Number(rawPatch.fontSize))) patch.fontSize = Number(rawPatch.fontSize)
          if (typeof rawPatch.textColor === 'string') patch.textColor = rawPatch.textColor
          if (typeof rawPatch.fill === 'string') patch.fill = rawPatch.fill
          if (typeof rawPatch.stroke === 'string') patch.stroke = rawPatch.stroke
          if (Number.isFinite(Number(rawPatch.strokeWidth))) patch.strokeWidth = Number(rawPatch.strokeWidth)
          actions.push({ type: 'style', patch })
        } else if (type === 'shape' && String(action.shape || '') === 'circle') {
          actions.push({ type: 'shape', shape: 'circle' })
        } else if (['group', 'ungroup', 'hide', 'show', 'lock', 'unlock'].includes(type)) {
          actions.push({ type: type as 'group' | 'ungroup' | 'hide' | 'show' | 'lock' | 'unlock' })
        } else if (type === 'replay-r') {
          actions.push({ type: 'replay-r' })
        }
      }
      if (!parsed.summary && !actions.length) return null
      return { summary: parsed.summary || 'AI 已生成修改方案。', actions, targetIds }
    } catch {
      return null
    }
  }

  function requestAiForSelection() {
    setFocusMode(false)
    setAiOpen(true)
    if (selectedObjects.length && !prompt.trim()) {
      const names = selectedObjects.slice(0, 3).map((object) => object.semanticRole || object.label).join('、')
      setPrompt(`请调整我当前选中的${names ? `「${names}」` : '对象'}：`)
    }
    window.setTimeout(() => promptRef.current?.focus(), 80)
  }

  function applyAiProposal() {
    if (!aiProposal) return
    const canvasActions = aiProposal.actions.filter((action): action is AiCanvasAction => action.type !== 'replay-r')
    const wantsR = aiProposal.actions.some((action) => action.type === 'replay-r')
    if (canvasActions.length) issueCommand({ type: 'ai-actions', actions: canvasActions, targetIds: aiProposal.targetIds })
    setMessages((current) => [...current, { role: 'assistant', content: `已应用：${aiProposal.summary}` }])
    setAiProposal(null)
    if (wantsR) window.setTimeout(() => replayWithR(), 320)
  }

  async function askAi() {
    if (!prompt.trim() || asking) return
    if (!window.vib) return
    const userMessage: Message = { role: 'user', content: prompt.trim() }
    const targetIds = [...selectedIds]
    const context = `\n\n当前画布上下文：\n- 当前选中对象：${JSON.stringify(selectedObjects.map((o) => ({ id: o.id, label: o.label, role: o.semanticRole, tag: o.tag, bounds: o.bounds, style: o.style, geometry: o.geometry, hidden: o.hidden, locked: o.locked, grouped: Boolean(o.groupId) })))}\n- 修改次数：${intent.edits.length}\n- 最近修改：${JSON.stringify(intent.edits.slice(-6))}\n- 本机可用工具：${tools.filter((t) => t.available).map((t) => t.name).join(', ')}`
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    setPrompt('')
    setAsking(true)
    try {
      const result = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        maxTokens: 1200,
        temperature: 0,
        messages: [
          { role: 'system', content: `你是 Visual Intent Bridge 的视觉协作助手。用户当前选中的对象就是你的操作目标。直接操作结果优先于自然语言猜测。\n\n当用户要求修改图形时，只返回一个 JSON 对象，不要 Markdown，不要代码围栏：\n{"summary":"给用户看的简短说明","actions":[...]}\n允许的 actions：\n1. {"type":"move","dx":数字,"dy":数字}\n2. {"type":"resize","x":数字可选,"y":数字可选,"width":数字可选,"height":数字可选,"keepRatio":布尔可选}\n3. {"type":"style","patch":{"fontFamily":"...","fontSize":数字,"textColor":"#rrggbb","fill":"#rrggbb","stroke":"#rrggbb","strokeWidth":数字}}\n4. {"type":"shape","shape":"circle"}：仅把单一矩形或单一边框路径改成圆形。\n5. {"type":"group"} / {"type":"ungroup"} / {"type":"hide"} / {"type":"show"} / {"type":"lock"} / {"type":"unlock"}\n6. {"type":"replay-r"} 表示修改后让本机 R 重新出图。\n如果用户只是提问而不要求修改，也返回同一 JSON，actions 为空。对于复杂地图路径不要使用 shape。` },
          ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: context },
        ],
      })
      const proposal = parseAiProposal(result.content, targetIds)
      if (proposal) {
        setAiProposal(proposal)
        setMessages((current) => [...current, { role: 'assistant', content: proposal.summary }])
      } else {
        setMessages((current) => [...current, { role: 'assistant', content: result.content }])
      }
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `API尚未连接：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAsking(false)
    }
  }

  async function testAiConnection() {
    if (!window.vib) return
    setAsking(true)
    try {
      const result = await window.vib.testAI({ provider: aiProvider })
      setMessages((current) => [...current, { role: 'assistant', content: `${aiProvider} 连接测试成功：${result.content || 'OK'} (${result.model})` }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `${aiProvider} 连接测试失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAsking(false)
    }
  }

  const activeAi = aiStatus.find((provider) => provider.provider === aiProvider)

  return (
    <div className={`app-shell${focusMode ? ' focus-mode' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><img src={logoUrl} alt="Visual Intent Bridge logo" /></div>
          <div><strong>Visual Intent Bridge</strong><span>视觉意图编辑器 · v0.1.3</span></div>
        </div>
        <div className="toolbar">
          <button title="打开一张 SVG 图" onClick={openSvg}><FolderOpen size={14} /> 打开图</button>
          <button title="保存你刚才移动、缩放、分组等调整，之后可以继续编辑" onClick={saveIntent}><Save size={14} /> 保存调整</button>
          <button title="载入之前保存的调整记录" onClick={openIntent}><Braces size={14} /> 载入调整</button>
          <button title="把当前布局保存成可复用版式" onClick={saveTemplate}><Save size={14} /> 保存版式</button>
          <button title="把之前保存的版式套到当前图上，只改布局" onClick={openTemplate}><Braces size={14} /> 套用版式</button>
          <button title="让 R 根据当前调整重新输出正式 SVG" onClick={replayWithR}><Wrench size={14} /> R 出图</button>
          <button title="直接导出当前编辑后的 SVG" onClick={exportSvg}><Download size={14} /> 导出图</button>
          <span className="toolbar-separator" />
          <button title="缩小（Ctrl+-）" aria-label="缩小" onClick={() => setZoom((v) => Math.max(0.2, v - 0.1))}><ZoomOut size={14} /></button>
          <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
          <button title="放大（Ctrl++ / Ctrl+滚轮）" aria-label="放大" onClick={() => setZoom((v) => Math.min(3, v + 0.1))}><ZoomIn size={14} /></button>
          <button title="适合窗口（Ctrl+0）" aria-label="适合窗口" onClick={() => setFitSignal((value) => value + 1)}><Maximize2 size={14} /></button>
          <span className="toolbar-separator" />
          <button className={aiOpen ? 'view-toggle active' : 'view-toggle'} title="切换 AI 面板" aria-label="切换 AI 面板" onClick={() => setAiOpen((value) => !value)}><PanelLeft size={14} /> AI</button>
          <button className={inspectorOpen ? 'view-toggle active' : 'view-toggle'} title="切换属性面板（Alt+F10）" aria-label="切换属性面板" onClick={() => setInspectorOpen((value) => !value)}><PanelRight size={14} /> 属性</button>
          <button className="view-toggle" title="专注模式（H）" aria-label="专注模式" onClick={() => setFocusMode(true)}><Focus size={14} /> 专注</button>
          <button className="view-toggle" title="查看常用快捷键" onClick={() => setShortcutsOpen((value) => !value)}><Keyboard size={14} /> 快捷键</button>
        </div>
      </header>

      <main className={`workspace-grid${!aiOpen || focusMode ? ' ai-collapsed' : ''}${!inspectorOpen || focusMode ? ' inspector-collapsed' : ''}`}>
        <aside className={`ai-panel${!aiOpen || focusMode ? ' panel-hidden' : ''}`}>
          <div className="panel-heading"><Bot size={17} /><span>AI 协作</span></div>
          <div className="ai-provider-box">
            <label>
              <span>模型服务</span>
              <select value={aiProvider} onChange={(event) => setAiProvider(event.target.value as 'deepseek' | 'ark')}>
                <option value="deepseek">DeepSeek</option>
                <option value="ark">Ark / Doubao</option>
              </select>
            </label>
            <div className="provider-status">
              <strong>{activeAi?.configured ? '已配置' : '未配置'}</strong>
              <span>{activeAi?.model || '模型未知'}</span>
            </div>
            <button onClick={testAiConnection} disabled={asking || !activeAi?.configured}>测试连接</button>
          </div>
          <div className="message-list">
            {messages.map((message, i) => (
              <div key={i} className={`message ${message.role}`}>
                <span>{message.role === 'assistant' ? 'AI' : '你'}</span>
                <p>{message.content}</p>
              </div>
            ))}
            {aiProposal && (
              <div className="ai-proposal-card">
                <strong>AI 修改方案</strong>
                <p>{aiProposal.summary}</p>
                <small>{aiProposal.actions.length ? `准备执行 ${aiProposal.actions.length} 个动作` : '这次没有可直接执行的动作'}</small>
                <div className="ai-proposal-actions">
                  <button onClick={applyAiProposal} disabled={!aiProposal.actions.length}>应用到当前选择</button>
                  <button className="secondary" onClick={() => setAiProposal(null)}>取消</button>
                </div>
              </div>
            )}
          </div>
          <div className="prompt-box">
            <textarea ref={promptRef} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例如：把当前选中的图例向右移动 20，并让 R 重新出图…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askAi() } }} />
            <button onClick={askAi} disabled={asking || !prompt.trim()}><Sparkles size={16} />{asking ? '思考中' : '发送'}</button>
          </div>
        </aside>

        <section className="canvas-panel">
          <div className="canvas-head">
            <div><strong>{filePath ? filePath.split(/[\\/]/).pop() : '内置演示图'}</strong><span>{objects.length} 个可编辑对象 · {intent.edits.length} 次结构化修改</span></div>
            <span className="status-dot"><i /> 直接编辑已启用</span>
          </div>
          <VisualCanvas
            svgText={svgText}
            filePath={filePath}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            onObjectsChange={handleObjectsChange}
            onSelectionMetricsChange={setSelectionMetrics}
            onEdit={addEdit}
            onRequestInspector={() => { setFocusMode(false); setInspectorOpen(true) }}
            onRequestAI={requestAiForSelection}
            zoom={zoom}
            onZoomChange={setZoom}
            fitSignal={fitSignal}
            command={command}
            intent={intent}
          />
        </section>

        <aside className={`inspector-panel${!inspectorOpen || focusMode ? ' panel-hidden' : ''}`}>
          <div className="panel-heading"><Braces size={17} /><span>属性与图层</span></div>
          <section className="inspector-section">
            <div className="section-title">位置 / 大小</div>
            <div className="metric-grid">
              {(['x', 'y', 'width', 'height'] as const).map((key) => (
                <label key={key}>
                  <span>{key === 'width' ? 'W' : key === 'height' ? 'H' : key.toUpperCase()}</span>
                  <input
                    type="number"
                    step="1"
                    disabled={!selectionMetrics}
                    value={selectionMetrics ? Number(selectionMetrics[key].toFixed(1)) : ''}
                    onChange={(event) => {
                      const value = Number.parseFloat(event.target.value)
                      if (Number.isFinite(value)) updateBox({ [key]: value })
                    }}
                  />
                </label>
              ))}
            </div>
            <label className="inline-check">
              <input type="checkbox" checked={keepRatio} onChange={(event) => setKeepRatio(event.target.checked)} />
              <span>锁定比例</span>
            </label>
            <div className="selection-summary">
              {selectedObjects.length ? selectedObjects.map((o) => <div key={o.id}><strong>{o.label}</strong><code>{o.hidden ? '已隐藏' : '可见'} · {o.locked ? '已锁定' : '可编辑'}{o.groupId ? ' · 已组合' : ''}</code></div>) : <p>点击图中元素即可选择。Ctrl / Shift 可多选。</p>}
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-title">文字 / 颜色</div>
            <div className="style-controls">
              <label className="style-wide"><span>字体</span><select disabled={!selectedIds.length} value={selectedStyle?.fontFamily || ''} onChange={(event) => applyStylePatch({ fontFamily: event.target.value || null })}>
                <option value="">跟随原图</option>
                <option value="Microsoft YaHei">微软雅黑</option>
                <option value="SimSun">宋体</option>
                <option value="SimHei">黑体</option>
                <option value="Arial">Arial</option>
                <option value="Times New Roman">Times New Roman</option>
              </select></label>
              <label><span>字号</span><input type="number" min="6" max="160" step="1" disabled={!selectedIds.length} placeholder="原图" value={selectedStyle?.fontSize ?? ''} onChange={(event) => applyStylePatch({ fontSize: event.target.value ? Number(event.target.value) : null })} /></label>
              <label className="color-field"><span>文字色</span><input type="color" disabled={!selectedIds.length} value={selectedStyle?.textColor || '#222222'} onChange={(event) => applyStylePatch({ textColor: event.target.value })} /></label>
              <label className="color-field"><span>填充色</span><input type="color" disabled={!selectedIds.length} value={selectedStyle?.fill || '#ffffff'} onChange={(event) => applyStylePatch({ fill: event.target.value })} /></label>
              <label className="color-field"><span>线条色</span><input type="color" disabled={!selectedIds.length} value={selectedStyle?.stroke || '#333333'} onChange={(event) => applyStylePatch({ stroke: event.target.value })} /></label>
              <label><span>线宽</span><input type="number" min="0" max="30" step="0.25" disabled={!selectedIds.length} placeholder="原图" value={selectedStyle?.strokeWidth ?? ''} onChange={(event) => applyStylePatch({ strokeWidth: event.target.value ? Number(event.target.value) : null })} /></label>
            </div>
            <button className="reset-style" disabled={!selectedIds.length} onClick={() => applyStylePatch({}, true)}><RotateCcw size={13} /> 恢复原图样式</button>
          </section>

          <section className="inspector-section">
            <div className="section-title">对齐 / 等距</div>
            <div className="button-grid">
              <button title="左对齐" onClick={() => issueCommand({ type: 'align', kind: 'left' })}><AlignLeft size={16} /></button>
              <button title="水平中心" onClick={() => issueCommand({ type: 'align', kind: 'cx' })}><AlignCenterHorizontal size={16} /></button>
              <button title="右对齐" onClick={() => issueCommand({ type: 'align', kind: 'right' })}><AlignRight size={16} /></button>
              <button title="顶对齐" onClick={() => issueCommand({ type: 'align', kind: 'top' })}>顶</button>
              <button title="垂直中心" onClick={() => issueCommand({ type: 'align', kind: 'cy' })}><AlignCenterVertical size={16} /></button>
              <button title="底对齐" onClick={() => issueCommand({ type: 'align', kind: 'bottom' })}>底</button>
              <button title="水平等距" onClick={() => issueCommand({ type: 'distribute', axis: 'horizontal' })}>横等距</button>
              <button title="垂直等距" onClick={() => issueCommand({ type: 'distribute', axis: 'vertical' })}>纵等距</button>
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-title">组合 / 显示 / 层级</div>
            <div className="button-grid">
              <button title="成组" onClick={() => issueCommand({ type: 'group' })}><Group size={16} /></button>
              <button title="解组" onClick={() => issueCommand({ type: 'ungroup' })}><Ungroup size={16} /></button>
              <button title="锁定" onClick={() => issueCommand({ type: 'lock' })}><Lock size={16} /></button>
              <button title="解锁" onClick={() => issueCommand({ type: 'unlock' })}><Unlock size={16} /></button>
              <button title="隐藏" onClick={() => issueCommand({ type: 'hide' })}><EyeOff size={16} /></button>
              <button title="显示" onClick={() => issueCommand({ type: 'show' })}><Eye size={16} /></button>
              <button title="上移一层" onClick={() => issueCommand({ type: 'z-order', kind: 'forward' })}>上一层</button>
              <button title="下移一层" onClick={() => issueCommand({ type: 'z-order', kind: 'backward' })}>下一层</button>
              <button title="置顶" onClick={() => issueCommand({ type: 'z-order', kind: 'front' })}>置顶</button>
              <button title="置底" onClick={() => issueCommand({ type: 'z-order', kind: 'back' })}>置底</button>
            </div>
          </section>

          <section className="inspector-section layer-section">
            <div className="section-title">图层 <span>{objects.length}</span></div>
            <input
              className="layer-search"
              value={layerQuery}
              onChange={(event) => setLayerQuery(event.target.value)}
              placeholder="搜索图层"
            />
            <div className="layer-list">
              {[...objects].reverse().filter((object) => {
                const query = layerQuery.trim().toLowerCase()
                return !query || object.label.toLowerCase().includes(query) || object.tag.toLowerCase().includes(query) || object.id.toLowerCase().includes(query)
              }).map((object) => (
                <button key={object.id} className={selectedIds.includes(object.id) ? 'active' : ''} onClick={(e) => setSelectedIds(e.ctrlKey || e.shiftKey ? Array.from(new Set([...selectedIds, object.id])) : [object.id])}>
                  <span className="layer-type">{tagLabel(object.tag)}</span>
                  <span className="layer-name">{object.hidden ? '[隐藏] ' : ''}{object.locked ? '[锁定] ' : ''}{object.label}</span>
                  {object.groupId && <span className="group-chip">组</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-title">修改记录 <span>{intent.edits.length}</span></div>
            <div className="edit-list">
              {intent.edits.slice(-5).reverse().map((edit) => (
                <div key={edit.id}>
                  <strong>{editActionLabel(edit.action)}</strong>
                  <span>{edit.objectIds.join(', ')}</span>
                </div>
              ))}
              {!intent.edits.length && <p>直接编辑画布后会在这里记录结构化修改。</p>}
            </div>
          </section>

          <section className="inspector-section tools-section">
            <div className="section-title"><Wrench size={14} /> 本机工具</div>
            <div className="tool-list">
              {tools.map((tool) => <div key={tool.id}><i className={tool.available ? 'ok' : ''} /><span>{tool.name}</span><small>{tool.available ? '已发现' : '未发现'}</small></div>)}
            </div>
          </section>
        </aside>
      </main>
      {focusMode && <button className="focus-exit" onClick={() => setFocusMode(false)} title="退出专注模式（H / Esc）">H / Esc　退出专注</button>}
      {shortcutsOpen && <div className="shortcut-popover">
        <div className="shortcut-title"><strong>常用快捷键</strong><button onClick={() => setShortcutsOpen(false)}>×</button></div>
        <div><kbd>Ctrl</kbd> + <kbd>S</kbd><span>保存当前调整</span></div>
        <div><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd><span>保存为版式</span></div>
        <div><kbd>Ctrl</kbd> + 滚轮 <span>放大 / 缩小</span></div>
        <div><kbd>Ctrl</kbd> + <kbd>A</kbd><span>全选对象</span></div>
        <div><kbd>Ctrl</kbd> + <kbd>G</kbd><span>组合</span></div>
        <div><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>G</kbd><span>取消组合</span></div>
        <div><kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Y</kbd><span>撤销 / 重做</span></div>
        <div><kbd>Ctrl</kbd> + <kbd>0</kbd><span>适合窗口</span></div>
        <div><kbd>方向键</kbd><span>微调；Shift 大步，Alt 细调</span></div>
        <div><kbd>Alt</kbd> + <kbd>F10</kbd><span>显示 / 隐藏属性面板</span></div>
        <div><kbd>H</kbd><span>专注模式</span></div>
      </div>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
