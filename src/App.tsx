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
import type { Bounds, IntentEdit, IntentObject, ObjectStyle, PreferenceRule, VisualIntentDocument, VisualIntentTemplate } from './lib/visualIntent'
import { applyIntentSnapshot, applyTemplate, createEmptyIntent, createTemplate, matrixToString, selectedMatrices } from './lib/visualIntent'
import { collectEditableSvgNodes, enrichObjectsWithSvgIdentity, nodeAtSourcePath } from './lib/svgIdentity'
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
type AiFigureAction = {
  type: 'generate-figure'
  backend: 'r' | 'python'
  code: string
  filename?: string
  title?: string
}
type AiProposal = {
  summary: string
  actions: (AiCanvasAction | { type: 'replay-r' } | AiFigureAction)[]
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
  const [aiMode, setAiMode] = useState<'fast' | 'deep'>('fast')
  const [aiStage, setAiStage] = useState('')
  const [savedPreferences, setSavedPreferences] = useState<PreferenceRule[]>([])
  const [rPackages, setRPackages] = useState<Record<string, boolean> | null>(null)
  const [visionStatus, setVisionStatus] = useState<{ configured: boolean; provider?: string; baseUrl: string; model: string; duhaiInstalled?: boolean; paddleConfigured?: boolean; qwenConfigured?: boolean }>({ configured: false, baseUrl: '', model: '' })
  const [referenceImage, setReferenceImage] = useState<{ filePath: string; name: string; observation?: string; provider?: string; model?: string } | null>(null)
  const [messages, setMessages] = useState<Message[]>([
    { role: 'assistant', content: '你可以直接让我用 R / Python 先生成科研图，也可以打开已有 SVG 后让我调整当前选中的对象。图生成后会自动进入右侧画布。' },
  ])
  const [prompt, setPrompt] = useState('')
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const [asking, setAsking] = useState(false)
  const [applyingProposal, setApplyingProposal] = useState(false)
  const proposalBusyRef = useRef(false)
  const [aiProposal, setAiProposal] = useState<AiProposal | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [toast, setToast] = useState('')
  const objectsRef = useRef<IntentObject[]>([])
  const preferenceScannedEditIdsRef = useRef<Set<string>>(new Set())
  const selectedObjects = useMemo(() => objects.filter((object) => selectedIds.includes(object.id)), [objects, selectedIds])
  const selectedStyle = selectedObjects[0]?.style
  const glyphTextSelected = selectedObjects.some((object) => object.textMode === 'glyph')

  const fileStem = useMemo(() => {
    if (!filePath) return '未命名图'
    return (filePath.split(/[\\/]/).pop() || '未命名图').replace(/\.svg$/i, '')
  }, [filePath])

  useEffect(() => {
    window.vib?.discoverTools?.().then(setTools).catch(() => setTools([]))
    window.vib?.checkPackages?.({ backend: 'r', packages: ['svglite', 'ggplot2'] }).then(setRPackages).catch(() => setRPackages(null))
    window.vib?.readPreferences?.().then((store) => setSavedPreferences(store.rules || [])).catch(() => setSavedPreferences([]))
    window.vib?.visionStatus?.().then(setVisionStatus).catch(() => setVisionStatus({ configured: false, baseUrl: '', model: '' }))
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

  async function attachReferenceImage() {
    if (!window.vib?.openReferenceImage) return
    const picked = await window.vib.openReferenceImage()
    if (!picked) return
    const base = { filePath: picked.filePath, name: picked.name }
    setReferenceImage(base)
    setAiOpen(true)
    if (!visionStatus.configured || !window.vib.inspectReferenceImage) {
      setMessages((current) => [...current, {
        role: 'assistant',
        content: `已附加参考图：${picked.name}\n当前还没有配置视觉模型，所以我不会假装已经看过它。后面配置 Qwen / Duhai Vision 后可以直接分析。`,
      }])
      return
    }
    setAiStage(`正在用 ${visionStatus.model || '视觉模型'} 观察参考图…`)
    try {
      const result = await window.vib.inspectReferenceImage({
        filePath: picked.filePath,
        prompt: '请观察这张科研图或参考图。重点提取：整体布局、面板结构、数据图形类型、颜色、字体层级、图例位置、坐标轴、标注、留白，以及哪些视觉规则值得在另一张科研图中复用。不要猜测图片外的信息。',
      })
      setReferenceImage({ ...base, observation: result.observation, provider: result.provider, model: result.model })
      setMessages((current) => [...current, {
        role: 'assistant',
        content: `已经观察参考图 ${picked.name}（${result.provider} / ${result.model}，${(result.elapsedMs / 1000).toFixed(1)} 秒）。后续讨论和出图会把这份观察作为参考，而不是让 DeepSeek 假装直接看图。`,
      }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `参考图已附加，但视觉分析失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAiStage('')
    }
  }

  const packageDescriptions: Record<string, string> = {
    svglite: '让 R 输出更适合后续编辑的 SVG，文字通常能保留为真正的文本对象，方便继续改字体、字号和颜色。',
    ggplot2: 'R 最常用的统计绘图库，适合论文折线图、散点图、系数图等。',
    showtext: '用于更稳定地控制中文和其他字体。',
    dplyr: '用于整理和转换数据。',
    matplotlib: 'Python 常用绘图库。',
    pandas: 'Python 常用表格与数据处理库。',
  }

  function packagesUsedByCode(action: AiFigureAction) {
    const names = new Set<string>()
    if (action.backend === 'r') {
      for (const match of action.code.matchAll(/(?:library|require)\s*\(\s*["']?([A-Za-z0-9._-]+)/g)) names.add(match[1])
      for (const match of action.code.matchAll(/\b([A-Za-z][A-Za-z0-9._-]*)::/g)) names.add(match[1])
    } else {
      for (const match of action.code.matchAll(/^\s*(?:from|import)\s+([A-Za-z0-9._-]+)/gm)) names.add(match[1].split('.')[0])
    }
    return Array.from(names)
  }

  async function ensurePackagesFor(action: AiFigureAction) {
    if (!window.vib?.checkPackages || !window.vib?.installPackages) return true
    const used = packagesUsedByCode(action)
    if (!used.length) return true
    const status = await window.vib.checkPackages({ backend: action.backend, packages: used })
    const missing = used.filter((name) => !status[name])
    if (!missing.length) return true
    const descriptions = missing.map((name) => `• ${name}：${packageDescriptions[name] || '这段绘图代码需要这个扩展包。'}`).join('\n')
    const approved = window.confirm(`这次出图需要安装 ${missing.join('、')}。\n\n${descriptions}\n\n是否由 Visual Intent Bridge 自动安装后继续？`)
    if (!approved) return false
    setAiStage(`正在安装 ${missing.join('、')}…`)
    const installed = await window.vib.installPackages({ backend: action.backend, packages: missing })
    if (installed.code !== 0) throw new Error(`安装失败：${installed.stderr || installed.stdout}`)
    if (action.backend === 'r') {
      const refreshed = await window.vib.checkPackages({ backend: 'r', packages: ['svglite', 'ggplot2'] })
      setRPackages(refreshed)
    }
    setMessages((current) => [...current, { role: 'assistant', content: `已安装 ${missing.join('、')}，继续生成。` }])
    return true
  }

  async function persistPreferenceRules(rules: PreferenceRule[]) {
    const unique = savedPreferences.map((rule) => ({ ...rule }))
    for (const rule of rules) {
      const existing = unique.find((item) => item.rule.trim() === rule.rule.trim())
      if (existing) {
        existing.confidence = Math.min(0.98, Math.max(existing.confidence, rule.confidence) + 0.12)
        existing.sourceEditIds = Array.from(new Set([...existing.sourceEditIds, ...rule.sourceEditIds]))
      } else {
        unique.push(rule)
      }
    }
    setSavedPreferences(unique)
    await window.vib?.writePreferences?.({ rules: unique })
    return unique
  }

  async function removePreference(id: string) {
    const next = savedPreferences.filter((rule) => rule.id !== id)
    setSavedPreferences(next)
    await window.vib?.writePreferences?.({ rules: next })
  }

  async function clearPreferences() {
    if (!savedPreferences.length) return
    if (!window.confirm('清空全部个人视觉偏好？这不会删除项目或模板，只会让后续 AI 不再自动读取这些规则。')) return
    setSavedPreferences([])
    await window.vib?.writePreferences?.({ rules: [] })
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

  function loadSvgIntoCanvas(nextPath: string, content: string, notice?: string) {
    setSvgText(content)
    setFilePath(nextPath)
    objectsRef.current = []
    setIntent(createEmptyIntent(nextPath))
    setSelectedIds([])
    setAiProposal(null)
    preferenceScannedEditIdsRef.current = new Set()
    if (notice) notify(notice)
  }

  async function openSvg() {
    if (!window.vib) return
    const result = await window.vib.openSvg()
    if (!result) return
    loadSvgIntoCanvas(result.filePath, result.content, `已打开：${result.filePath.split(/[\\/]/).pop()}`)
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
      defaultPath: `${fileStem}_项目.vib-project.json`,
      title: '保存项目',
      buttonLabel: '保存项目',
    })
    if (saved) {
      notify(`项目已保存：${saved}`)
      void learnPreferencesFromCurrentWork(currentObjects)
    }
  }

  async function openIntent() {
    if (!window.vib) return
    const result = await window.vib.openJson({ title: '打开 Visual Intent Bridge 项目', buttonLabel: '打开项目' })
    if (!result) return
    const parsed = JSON.parse(result.content) as VisualIntentDocument
    const loaded = await upgradeLegacyIdentity(parsed)
    if (loaded.schema !== 'visual-intent/v0.1') throw new Error('不支持的 Visual Intent schema')
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const applied = applyIntentSnapshot(currentObjects, loaded.objects, { copyStyle: true })
    const crossFigure = Boolean(loaded.source.filePath && filePath && loaded.source.filePath !== filePath)
    if (crossFigure) {
      const lines = [
        '这个项目原本属于另一张图。普通“打开项目”用于继续同一张图；跨图复用更建议使用模板。',
        `已匹配对象：${applied.report.matched}`,
        `结构指纹匹配：${applied.report.identityMatched}`,
        `未匹配对象：${applied.report.unmatched.length}`,
        `匹配不确定：${applied.report.ambiguous.length}`,
        `重新建立组合：${applied.report.groupsRebuilt} 组`,
        `隐藏 / 删除对象：${applied.report.hiddenApplied} 个`,
      ]
      if (!window.confirm(`${lines.join('\n')}\n\n仍然要把这个项目强行对应到当前图吗？`)) return
    }
    setIntent({
      ...loaded,
      source: { kind: 'svg', filePath, importedAt: new Date().toISOString() },
      objects: applied.objects,
    })
    preferenceScannedEditIdsRef.current = new Set(loaded.edits.map((edit) => edit.id))
    issueCommand({ type: 'apply-intent', objects: applied.objects })
    notify(`项目已打开：匹配 ${applied.report.matched} 个对象，重建 ${applied.report.groupsRebuilt} 组`)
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

  async function learnPreferencesFromCurrentWork(currentObjects: IntentObject[]) {
    if (!window.vib?.chatAI || !intent.edits.length) return
    const newEdits = intent.edits.filter((edit) => !preferenceScannedEditIdsRef.current.has(edit.id))
    if (!newEdits.length) return
    const changedIds = new Set(newEdits.flatMap((edit) => edit.objectIds))
    const changed = currentObjects.filter((object) => changedIds.has(object.id)).map((object) => ({
      id: object.id,
      role: object.semanticRole,
      label: object.label,
      hidden: object.hidden,
      locked: object.locked,
      grouped: Boolean(object.groupId),
      matrix: object.matrix,
      style: object.style,
    }))
    const deterministic: PreferenceRule[] = []
    const hiddenTitleIds = new Set(currentObjects.filter((object) => object.semanticRole === '图内标题' && object.hidden).map((object) => object.id))
    const titleHideEdits = newEdits.filter((edit) => edit.action === 'hide' && edit.objectIds.some((id) => hiddenTitleIds.has(id)))
    if (titleHideEdits.length) {
      deterministic.push({
        id: crypto.randomUUID(),
        scope: 'chart',
        label: '科研图不放图内标题',
        rule: '科研图默认不在图内放 Figure/图号或整图标题；标题与图注交给论文正文，除非用户明确要求。',
        confidence: 0.72,
        sourceEditIds: titleHideEdits.map((edit) => edit.id),
      })
    }
    const highSignal = new Set<IntentEdit['action']>(['hide', 'show', 'style', 'group', 'ungroup', 'align', 'distribute', 'z-order'])
    const shouldAskAi = newEdits.length >= 3 || newEdits.filter((edit) => highSignal.has(edit.action)).length >= 2
    let aiRules: PreferenceRule[] = []
    if (shouldAskAi) {
      try {
        const response = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 900,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '你负责从用户真实的视觉编辑行为中提炼“以后仍可能复用”的偏好，不要把一次性的具体坐标、某张图的数据内容、误操作当成长期偏好。只返回 JSON：{"rules":[{"scope":"chart|map|global","label":"短名称","rule":"可直接交给下一位AI执行的中文规则","confidence":0到1}]}。最多3条，没有可靠规律就返回空数组。',
            },
            { role: 'user', content: `本次新增修改记录：${JSON.stringify(newEdits)}\n涉及对象最终状态：${JSON.stringify(changed)}` },
          ],
        })
        const parsed = JSON.parse(response.content || '{"rules":[]}') as { rules?: Array<{ scope?: string; label?: string; rule?: string; confidence?: number }> }
        aiRules = (parsed.rules || [])
          .filter((rule) => rule.label && rule.rule)
          .map((rule) => ({
            id: crypto.randomUUID(),
            scope: rule.scope === 'map' ? 'map' : rule.scope === 'global' ? 'global' : 'chart',
            label: String(rule.label),
            rule: String(rule.rule),
            confidence: Math.min(0.85, Math.max(0.35, Number(rule.confidence) || 0.55)),
            sourceEditIds: newEdits.map((edit) => edit.id),
          }))
      } catch {
        // Deterministic candidates can still be offered without AI inference.
      }
    }
    newEdits.forEach((edit) => preferenceScannedEditIdsRef.current.add(edit.id))
    const candidates = [...deterministic, ...aiRules].filter((rule, index, all) => all.findIndex((item) => item.rule === rule.rule) === index)
    if (!candidates.length) return
    const novel = candidates.filter((rule) => !savedPreferences.some((item) => item.rule === rule.rule))
    if (!novel.length) {
      await persistPreferenceRules(candidates)
      return
    }
    const text = novel.map((rule, index) => `${index + 1}. ${rule.label}\n   ${rule.rule}`).join('\n\n')
    if (window.confirm(`我从这次实际修改里提炼出这些可复用偏好：\n\n${text}\n\n保存到本地“个人偏好库”，以后换别的AI也先读取吗？`)) {
      await persistPreferenceRules(candidates)
      setMessages((current) => [...current, { role: 'assistant', content: `已记住 ${novel.length} 条视觉偏好。以后生成和修改图时，我会先读取本地偏好库。` }])
    }
  }

  async function saveTemplate() {
    if (!window.vib) return
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const name = `${fileStem}_版式`
    const template = createTemplate(name, { ...intent, preferences: savedPreferences, objects: currentObjects }, currentObjects)
    const saved = await window.vib.saveJson({
      content: JSON.stringify(template, null, 2),
      defaultPath: `${name}.vib-template.json`,
      title: '保存版式模板（可在保存窗口里改文件名）',
      buttonLabel: '保存版式',
    })
    if (saved) {
      notify(`版式模板已保存：${saved}`)
      void learnPreferencesFromCurrentWork(currentObjects)
    }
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
    const useNodes = [
      ...(node.matches('use') ? [node as unknown as SVGElement] : []),
      ...Array.from(node.querySelectorAll<SVGElement>('use')),
    ]
    textNodes.forEach((item) => {
      if (style.fontFamily) item.style.fontFamily = style.fontFamily
      if (style.fontSize) item.style.fontSize = `${style.fontSize}px`
      if (style.textColor) item.style.fill = style.textColor
    })
    if (!textNodes.length && useNodes.length && style.textColor) {
      ;(node as SVGElement).style.fill = style.textColor
    }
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
    const editable = collectEditableSvgNodes(root)
    currentObjects.forEach((object, i) => {
      const node = object.sourcePath?.length
        ? nodeAtSourcePath(root, object.sourcePath)
        : editable[object.sourceIndex]?.node || editable[i]?.node
      if (!object) return
      if (!node) return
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
      const parsed = JSON.parse(candidate) as { summary?: string; reply?: string; actions?: unknown[] }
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
        } else if (type === 'align' && ['left', 'right', 'top', 'bottom', 'cx', 'cy'].includes(String(action.kind || ''))) {
          actions.push({ type: 'align', kind: String(action.kind) as 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' })
        } else if (type === 'distribute' && ['horizontal', 'vertical'].includes(String(action.axis || ''))) {
          actions.push({ type: 'distribute', axis: String(action.axis) as 'horizontal' | 'vertical' })
        } else if (type === 'z-order' && ['forward', 'backward', 'front', 'back'].includes(String(action.kind || ''))) {
          actions.push({ type: 'z-order', kind: String(action.kind) as 'forward' | 'backward' | 'front' | 'back' })
        } else if (type === 'replay-r') {
          actions.push({ type: 'replay-r' })
        } else if (type === 'generate-figure') {
          const backend = String(action.backend || '').toLowerCase()
          const code = typeof action.code === 'string' ? action.code : ''
          if ((backend === 'r' || backend === 'python') && code.trim()) {
            actions.push({
              type: 'generate-figure',
              backend,
              code,
              filename: typeof action.filename === 'string' ? action.filename : undefined,
              title: typeof action.title === 'string' ? action.title : undefined,
            })
          }
        }
      }
      const summary = parsed.reply || parsed.summary
      if (!summary && !actions.length) return null
      return { summary: summary || 'AI 已生成可执行方案。', actions, targetIds }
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

  async function runGenerationWithRepair(generation: AiFigureAction) {
    if (!window.vib?.runGeneratedFigure) throw new Error('本地绘图接口不可用')
    let runnable = generation
    const packagesReady = await ensurePackagesFor(runnable)
    if (!packagesReady) {
      setAiStage('你选择不安装缺失依赖，AI 正在改写为当前环境可运行的代码…')
      const repair = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 1800,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你负责把科研绘图代码改写成当前环境可以直接运行的版本。用户已经明确选择“不安装缺失包”，因此必须移除这些未安装依赖。只返回合法 JSON：{"reply":"简短说明改写了什么","actions":[{"type":"generate-figure","backend":"r|python","filename":"...svg","code":"改写后的完整代码"}]}。R 输出必须写入 Sys.getenv("VIB_OUTPUT_PATH")；Python 输出必须写入 os.environ["VIB_OUTPUT_PATH"]。不要添加图内 Figure/图号/总标题，除非用户明确要求。',
          },
          { role: 'user', content: `原始后端：${runnable.backend}\n原始代码：\n${runnable.code}\n\n请去掉当前未安装的依赖并保持图意不变。` },
        ],
      })
      const fixed = parseAiProposal(repair.content, [])
      const fixedGeneration = fixed?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (!fixed || !fixedGeneration) throw new Error('用户拒绝安装依赖后，AI 未能给出可执行的替代代码')
      runnable = fixedGeneration
      setMessages((current) => [...current, { role: 'assistant', content: fixed.summary }])
    }
    try {
      return await window.vib.runGeneratedFigure(runnable)
    } catch (firstError) {
      const errorText = firstError instanceof Error ? firstError.message : String(firstError)
      setAiStage(`${runnable.backend === 'r' ? 'R' : 'Python'} 第一次运行失败，AI 正在根据真实报错修复代码…`)
      const repair = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 1800,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你负责根据真实运行错误修复科研绘图代码。只返回合法 JSON：{"reply":"简短说明修了什么","actions":[{"type":"generate-figure","backend":"r|python","filename":"...svg","code":"修复后的完整代码"}]}。R 输出必须写入 Sys.getenv("VIB_OUTPUT_PATH")；Python 输出必须写入 os.environ["VIB_OUTPUT_PATH"]。不要添加图内 Figure/图号/整图标题，除非用户明确要求。若错误不是缺包，不要无故删除已有依赖；若 svglite 已可用，优先保留它以获得更可编辑的 SVG 文本结构。',
          },
          {
            role: 'user',
            content: `后端：${runnable.backend}\n原始代码：\n${runnable.code}\n\n真实运行错误：\n${errorText}`,
          },
        ],
      })
      const fixed = parseAiProposal(repair.content, [])
      const fixedGeneration = fixed?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (!fixed || !fixedGeneration) throw firstError
      setMessages((current) => [...current, { role: 'assistant', content: fixed.summary }])
      setAiStage(`代码已修复，正在重新调用本机 ${fixedGeneration.backend === 'r' ? 'R' : 'Python'}…`)
      return window.vib.runGeneratedFigure(fixedGeneration)
    }
  }

  async function applyAiProposal() {
    if (!aiProposal || proposalBusyRef.current) return
    proposalBusyRef.current = true
    setApplyingProposal(true)
    try {
      const canvasActions = aiProposal.actions.filter((action): action is AiCanvasAction => action.type !== 'replay-r' && action.type !== 'generate-figure')
      const wantsR = aiProposal.actions.some((action) => action.type === 'replay-r')
      const generation = aiProposal.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (canvasActions.length) issueCommand({ type: 'ai-actions', actions: canvasActions, targetIds: aiProposal.targetIds })
      if (generation && window.vib?.runGeneratedFigure) {
        setAiStage(`正在检查本机 ${generation.backend === 'r' ? 'R' : 'Python'} 环境…`)
        try {
          const result = await runGenerationWithRepair(generation)
          if (result.code !== 0) throw new Error(result.stderr || result.stdout || '绘图进程失败')
          loadSvgIntoCanvas(result.outputPath, result.content, `新图已生成并加载：${result.outputPath}`)
          setMessages((current) => [...current, {
            role: 'assistant',
            content: `图已经生成并加载到右侧画布。\nSVG：${result.outputPath}\n脚本：${result.scriptPath}`,
          }])
        } catch (error) {
          setMessages((current) => [...current, { role: 'assistant', content: `本地出图失败：${error instanceof Error ? error.message : String(error)}` }])
        } finally {
          setAiStage('')
        }
      } else {
        setMessages((current) => [...current, { role: 'assistant', content: `已应用：${aiProposal.summary}` }])
      }
      setAiProposal(null)
      if (wantsR && !generation) window.setTimeout(() => replayWithR(), 320)
    } finally {
      proposalBusyRef.current = false
      setApplyingProposal(false)
    }
  }

  async function askAi() {
    if (!prompt.trim() || asking) return
    if (!window.vib) return
    const userMessage: Message = { role: 'user', content: prompt.trim() }
    const targetIds = [...selectedIds]
    const packageState = (name: string) => rPackages === null ? '检测中/未知' : rPackages[name] ? '已安装' : '未安装'
    const context = `\n\n当前工作上下文：\n- 当前图：${filePath || '还没有打开本地图，可以直接生成新图'}\n- 当前选中对象：${JSON.stringify(selectedObjects.map((o) => ({ id: o.id, label: o.label, role: o.semanticRole, text: o.textContent, tag: o.tag, bounds: o.bounds, style: o.style, geometry: o.geometry, hidden: o.hidden, locked: o.locked, grouped: Boolean(o.groupId || o.semanticGroupId) })))}\n- 修改次数：${intent.edits.length}\n- 最近修改：${JSON.stringify(intent.edits.slice(-6))}\n- 本机可用工具：${tools.filter((t) => t.available).map((t) => `${t.name}${t.version ? `(${t.version})` : ''}`).join(', ')}\n- R常用包：svglite=${packageState('svglite')}，ggplot2=${packageState('ggplot2')}\n- 用户长期视觉偏好：${savedPreferences.length ? savedPreferences.map((rule) => rule.rule).join('；') : '暂无'}\n- 参考图：${referenceImage ? `${referenceImage.name}${referenceImage.observation ? `；视觉观察=${referenceImage.observation.slice(0, 8000)}` : '；尚未经过视觉模型分析，不能自行猜图中内容'}` : '无'}\n- 视觉观察器：${visionStatus.configured ? `已配置 ${visionStatus.provider || ''} / ${visionStatus.model}` : '尚未配置，不能假装看见参考图'}\n- AI生成的新图默认由软件保存到项目 outcome 目录，并在成功后自动加载到右侧画布。`
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    setPrompt('')
    setAsking(true)
    setAiStage(aiMode === 'deep' ? '正在深入分析任务与当前画布…' : '正在理解任务并准备下一步…')
    try {
      const result = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: aiMode === 'deep' ? 'enabled' : 'disabled',
        maxTokens: aiMode === 'deep' ? 2600 : 1600,
        temperature: 0,
        messages: [
          { role: 'system', content: `你是 Visual Intent Bridge 里的科研绘图协作助手。像正常 AI 一样先理解用户的研究目的和图形需求，再决定是回答、修改当前选择，还是调用本机 R / Python 生成新图。用户的直接拖动结果和“用户长期视觉偏好”都是权威反馈，不要擅自推翻。\n\n无论哪种任务都只返回一个合法 JSON 对象，不要 Markdown，不要代码围栏。必须包含给用户看的自然中文 reply：\n{"reply":"像正常AI一样给用户的回答、解释或下一步说明","actions":[]}\n\n允许的 actions：\n1. {"type":"move","dx":数字,"dy":数字}\n2. {"type":"resize","x":数字可选,"y":数字可选,"width":数字可选,"height":数字可选,"keepRatio":布尔可选}\n3. {"type":"style","patch":{"fontFamily":"...","fontSize":数字,"textColor":"#rrggbb","fill":"#rrggbb","stroke":"#rrggbb","strokeWidth":数字}}\n4. {"type":"shape","shape":"circle"}：仅用于单一矩形或单一边框路径。复杂地图路径禁止使用。\n5. {"type":"group"} / {"type":"ungroup"} / {"type":"hide"} / {"type":"show"} / {"type":"lock"} / {"type":"unlock"}\n6. {"type":"replay-r"}：让本机 R 按当前编辑状态重新输出。\n7. {"type":"generate-figure","backend":"r|python","filename":"简短英文或拼音文件名.svg","title":"任务名称，不等于图内标题","code":"完整可执行代码"}\n\n生成科研图时：\n- 有足够数据/要求才生成；信息不足先在 reply 里追问，actions 留空。\n- 默认不要在图内写“图1 / Figure 1 / Line Plot / 整图标题”这类文字，标题与图注留给论文正文；只有用户明确要求才放进图里。\n- 优先选择用户机器上可用且合适的 R 或 Python。\n- R 代码必须把最终 SVG 写到 Sys.getenv("VIB_OUTPUT_PATH")；Python 必须写到 os.environ["VIB_OUTPUT_PATH"]。不要自行决定其他最终输出路径。\n- 如果上下文显示 svglite 已安装，R 优先使用 svglite::svglite()，让文字保持为更容易编辑的文本对象；如果未安装但你确实需要它，可以生成依赖 svglite 的代码，软件会向用户解释用途并征求安装许可。\n- 不要把“检测中 / 未知”的包状态说成“未安装”；只有上下文明明确写未安装时才能这样判断。\n- 不要因为方便就额外放白色大矩形覆盖内容；背景应处于最底层。\n- 生成代码要完整可运行，图形留有适合后续人工编辑的矢量文字和对象。\n- 用户只是咨询时正常回答，actions 可以为空。\n- 用户要求修改当前对象时，只作用于当前选中对象。` },
          { role: 'system', content: '补充可执行动作：多选对象时可以使用 {"type":"align","kind":"left|right|top|bottom|cx|cy"} 调用确定性对齐；使用 {"type":"distribute","axis":"horizontal|vertical"} 调用确定性等距；使用 {"type":"z-order","kind":"forward|backward|front|back"} 调整层级。遇到这些明确版式操作时优先调用动作，不要自己估算坐标。' },
          ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
          { role: 'user', content: context },
        ],
      })
      const proposal = parseAiProposal(result.content, targetIds)
      if (proposal) {
        setAiProposal(proposal)
        setMessages((current) => [...current, { role: 'assistant', content: proposal.summary }])
      } else {
        setMessages((current) => [...current, { role: 'assistant', content: result.content || '这次模型没有返回有效正文，请再试一次快速模式。' }])
      }
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `API尚未连接：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAsking(false)
      setAiStage('')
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
          <div><strong>Visual Intent Bridge</strong><span>视觉意图编辑器 · v0.1.5</span></div>
        </div>
        <div className="toolbar">
          <button title="打开一张 SVG 图" onClick={openSvg}><FolderOpen size={14} /> 打开图</button>
          <button title="保存当前这张图的编辑项目，之后继续从这里工作" onClick={saveIntent}><Save size={14} /> 保存项目</button>
          <button title="打开以前保存的编辑项目，继续同一张图" onClick={openIntent}><Braces size={14} /> 打开项目</button>
          <button title="把当前布局做成可复用模板，给同系列图使用" onClick={saveTemplate}><Save size={14} /> 做成模板</button>
          <button title="把以前保存的模板套到当前同系列图，只迁移布局结构" onClick={openTemplate}><Braces size={14} /> 套用模板</button>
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
            <label>
              <span>响应方式</span>
              <select value={aiMode} onChange={(event) => setAiMode(event.target.value as 'fast' | 'deep')}>
                <option value="fast">快速 · 默认</option>
                <option value="deep">深度 · 复杂任务</option>
              </select>
            </label>
            <div className="provider-status">
              <strong>{activeAi?.configured ? '已配置' : '未配置'}</strong>
              <span>{activeAi?.model || '模型未知'} · {aiMode === 'fast' ? '关闭长思考' : '开启深度思考'}</span>
            </div>
            <button onClick={testAiConnection} disabled={asking || !activeAi?.configured}>测试连接</button>
            <button onClick={attachReferenceImage}>参考图</button>
            <button onClick={() => setPreferencesOpen((value) => !value)}>偏好</button>
            <div className="provider-status ai-context-status">
              <strong>上下文</strong>
              <span>偏好 {savedPreferences.length} 条 · 视觉{visionStatus.configured ? `已配置 ${visionStatus.model}` : '未配置'}{referenceImage ? ' · 已挂参考图' : ''}</span>
            </div>
            {preferencesOpen && (
              <div className="preference-panel">
                <div className="preference-panel-head"><strong>个人视觉偏好</strong>{savedPreferences.length > 0 && <button onClick={clearPreferences}>清空</button>}</div>
                {!savedPreferences.length && <p>还没有长期偏好。做成模板后，软件会从真实修改中提炼候选规则，并先征求你的确认。</p>}
                {savedPreferences.map((rule) => (
                  <div className="preference-rule" key={rule.id}>
                    <div><strong>{rule.label}</strong><span>{Math.round(rule.confidence * 100)}%</span></div>
                    <p>{rule.rule}</p>
                    <button onClick={() => removePreference(rule.id)}>删除这条</button>
                  </div>
                ))}
              </div>
            )}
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
                <small>{aiProposal.actions.some((action) => action.type === 'generate-figure') ? '将调用本机绘图工具，脚本和 SVG 会保存到 outcome 目录' : aiProposal.actions.length ? `准备执行 ${aiProposal.actions.length} 个动作` : '这次没有可直接执行的动作'}</small>
                <div className="ai-proposal-actions">
                  <button onClick={applyAiProposal} disabled={!aiProposal.actions.length || applyingProposal}>{applyingProposal ? '正在执行…' : aiProposal.actions.some((action) => action.type === 'generate-figure') ? '确认生成并加载' : '应用到当前选择'}</button>
                  <button className="secondary" onClick={() => setAiProposal(null)}>取消</button>
                </div>
              </div>
            )}
            {aiStage && <div className="ai-progress"><i /><span>{aiStage}</span></div>}
          </div>
          <div className="prompt-box">
            <textarea ref={promptRef} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例如：用 R 给我生成一张学术折线图；或选中对象后说，把这个框变圆并往右一点…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askAi() } }} />
            <button onClick={askAi} disabled={asking || !prompt.trim()}><Sparkles size={16} />{asking ? (aiMode === 'fast' ? '正在处理' : '深入分析中') : '发送'}</button>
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
              <label className="style-wide"><span>字体</span><select disabled={!selectedIds.length || glyphTextSelected} value={selectedStyle?.fontFamily || ''} onChange={(event) => applyStylePatch({ fontFamily: event.target.value || null })}>
                <option value="">跟随原图</option>
                <option value="Microsoft YaHei">微软雅黑</option>
                <option value="SimSun">宋体</option>
                <option value="SimHei">黑体</option>
                <option value="Arial">Arial</option>
                <option value="Times New Roman">Times New Roman</option>
              </select></label>
              <label><span>字号</span><input type="number" min="6" max="160" step="1" disabled={!selectedIds.length || glyphTextSelected} placeholder="原图" value={selectedStyle?.fontSize ?? ''} onChange={(event) => applyStylePatch({ fontSize: event.target.value ? Number(event.target.value) : null })} /></label>
              <label className="color-field"><span>文字色</span><input type="color" disabled={!selectedIds.length} value={selectedStyle?.textColor || '#222222'} onChange={(event) => applyStylePatch({ textColor: event.target.value })} /></label>
              <label className="color-field"><span>填充色</span><input type="color" disabled={!selectedIds.length} value={selectedStyle?.fill || '#ffffff'} onChange={(event) => applyStylePatch({ fill: event.target.value })} /></label>
              <label className="color-field"><span>线条色</span><input type="color" disabled={!selectedIds.length} value={selectedStyle?.stroke || '#333333'} onChange={(event) => applyStylePatch({ stroke: event.target.value })} /></label>
              <label><span>线宽</span><input type="number" min="0" max="30" step="0.25" disabled={!selectedIds.length} placeholder="原图" value={selectedStyle?.strokeWidth ?? ''} onChange={(event) => applyStylePatch({ strokeWidth: event.target.value ? Number(event.target.value) : null })} /></label>
            </div>
            {glyphTextSelected && <p className="text-edit-note">当前文字来自轮廓字形：颜色可以改，但字体/字号已经不再是文本属性。建议用 svglite 重新生成可编辑文字；软件会在需要时询问是否自动安装。</p>}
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
        <div><kbd>Tab</kbd> / <kbd>Shift+Tab</kbd><span>下一个 / 上一个可编辑对象</span></div>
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
