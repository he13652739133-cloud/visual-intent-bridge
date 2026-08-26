import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  Type,
  Square,
  Circle,
  Minus,
  Plus,
  ChevronDown,
  Ungroup,
  Unlock,
  RotateCcw,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import VisualCanvas from './components/VisualCanvas'
import type { AiCanvasAction, CanvasCommand } from './components/VisualCanvas'
import type { Bounds, IntentEdit, IntentObject, Matrix6, ObjectStyle, PreferenceRule, VisualIntentDocument, VisualIntentTemplate } from './lib/visualIntent'
import { applyIntentSnapshot, applyTemplate, createEmptyIntent, createTemplate, matrixToString, selectedMatrices } from './lib/visualIntent'
import { collectEditableSvgNodes, enrichObjectsWithSvgIdentity, nodeAtSourcePath } from './lib/svgIdentity'
import type { FigureDataLineage } from './lib/dataLineage'
import { sanitizeDataLineage } from './lib/dataLineage'
import { validateFigureCodeContract, type FigureSemanticContract } from './lib/semanticContract'
import { compileFigureSemanticWorkflow } from './lib/semanticExecution'
import { captureFigureInputRequirements, ensureFigureRuntimeContract, ensureSemanticRunId, preflightFigureRuntime, resolveFigureBuildStrategy, resolveFigureExecutionBindings, resolveFigureExecutionContext, splitActionsAtStepConfirmation } from './lib/semanticRuntime'
import type { FigureSpec } from './lib/figureSpec'
import { assessIntentGrill, createIntentResolutionSnapshot, formatIntentGrillQuestion, type IntentGrillSession, type IntentResolutionSnapshot } from './lib/intentGrill'
import { taskPlanJsonSchema } from './lib/agentSchemas'
import { buildFigureMessages, buildSyntheticDataMessages } from './lib/agentBuilders'
import { analysisArtifactsHaveYearCoefficientRows, analysisArtifactsMeetContract, parseCsvPreviewTable, type AnalysisArtifactContract } from './lib/analysisArtifacts'
import { genericOlsSpecForCurrentData, inferAnalysisModelSpecFromText, lockAnalysisModelSpec, lockAnalysisRepairAction, normalizeAnalysisAction, prepareAnalysisExecution, stableGenericOlsAction, stableYearCoefficientAnalysisAction, type AnalysisModelSpec } from './lib/analysisRuntime'
import {
  actionAllowedByTaskPlan,
  isCanvasActionType,
  orderActionsByTaskPlan,
  parseTaskPlan,
  plannerIntentForStep,
  summarizeTaskPlanRequirements,
  type PlannerStep as AiPlannerStep,
  type TaskPlan as AiTaskPlan,
} from './lib/agentWorkflow'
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
type ConversationMeta = { id: string; title: string; folder?: string; filePath?: string; createdAt?: string; updatedAt?: string; messageCount: number }
const INITIAL_MESSAGES: Message[] = [
  { role: 'assistant', content: '你可以直接让我用 R / Python 先生成科研图，也可以打开已有 SVG 后让我调整当前选中的对象。图生成后会自动进入右侧画布。' },
]

function normalizeChatDisplayText(content: string) {
  return content
    .replace(/&#x20;|&nbsp;/gi, ' ')
    .replace(/\\([_*\.\-])/g, '$1')
}

function renderChatInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean)
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>
    return part
  })
}

function renderChatMessage(content: string) {
  const lines = normalizeChatDisplayText(content).split(/\r?\n/)
  return <div className="chat-rich-text">{lines.map((line, index) => {
    const numbered = line.match(/^\s*(\d+)\.\s+(.*)$/)
    if (numbered) return <div className="chat-list-row" key={index}><span>{numbered[1]}.</span><div>{renderChatInline(numbered[2])}</div></div>
    const bullet = line.match(/^\s*[-•]\s+(.*)$/)
    if (bullet) return <div className="chat-list-row" key={index}><span>•</span><div>{renderChatInline(bullet[1])}</div></div>
    if (!line.trim()) return <div className="chat-spacer" key={index} />
    return <div className="chat-paragraph" key={index}>{renderChatInline(line)}</div>
  })}</div>
}

type AiFigureAction = {
  type: 'generate-figure'
  backend: 'r' | 'python'
  code: string
  filename?: string
  title?: string
  emitterId?: string
  dataLineage?: FigureDataLineage
  semanticContract?: FigureSemanticContract
  figureSpec?: FigureSpec
  intentResolution?: IntentResolutionSnapshot
}
type AiDataTransformAction = {
  type: 'transform-data'
  backend: 'r' | 'python'
  code: string
  dataMode?: 'attached' | 'synthetic'
  filename?: string
  title?: string
  outputFormat?: 'csv' | 'xlsx'
  outputSheet?: string
}
type AiAnalysisAction = {
  type: 'run-analysis'
  backend: 'r' | 'python' | 'stata'
  code: string
  title?: string
  analysisKind?: 'descriptive' | 'correlation' | 'ols' | 'fixed-effects' | 'custom'
  dataMode?: 'attached' | 'synthetic'
  modelSpec?: AnalysisModelSpec
  artifactContract?: AnalysisArtifactContract
  artifactCompletion?: 'year-fixed-effects-coefficients'
}
type AiAppAction = { type: 'save-project' | 'save-template' | 'open-project' | 'apply-template' | 'open-svg' | 'attach-data' | 'attach-reference' | 'visual-review' | 'export-svg' }
type AiProposal = {
  summary: string
  actions: (AiCanvasAction | { type: 'replay-r' } | AiFigureAction | AiDataTransformAction | AiAnalysisAction | AiAppAction)[]
  targetIds: string[]
  dataOverride?: { filePath: string; sheetName?: string }
  runId?: string
}
type AiIntentRoute = {
  intent: 'chat' | 'edit_current' | 'generate_new' | 'figure_from_analysis' | 'analysis' | 'data_transform' | 'synthetic_data' | 'app_action' | 'unknown'
  confidence: number
  reason?: string
  useRecentAnalysis?: boolean
  useCurrentData?: boolean
  preserveCanvas?: boolean
}
type VisualReviewIssue = {
  severity: 'high' | 'medium' | 'low'
  area: string
  problem: string
  fix: string
  evidence?: string
}
type VisualReview = {
  score: number
  confidence: 'high' | 'medium' | 'low'
  scoreRange: [number, number]
  summary: string
  strengths: string[]
  issues: VisualReviewIssue[]
  repairBrief: string
  provider: string
  model: string
  elapsedMs: number
}
type StyleFactEntry = { value: string; count: number }
type DeterministicStyleFacts = {
  sampledPrimitiveStyles: number
  sampledTextStyles: number
  strokeColors: StyleFactEntry[]
  fillColors: StyleFactEntry[]
  strokeWidths: StyleFactEntry[]
  dashPatterns: StyleFactEntry[]
  fontFamilies: StyleFactEntry[]
  fontSizes: StyleFactEntry[]
  textColors: StyleFactEntry[]
  numericDecimalDigits: StyleFactEntry[]
  circleRadii?: StyleFactEntry[]
  circleRadiiPer1000?: StyleFactEntry[]
  horizontalSegmentLengths?: StyleFactEntry[]
  horizontalSegmentLengthsPer1000?: StyleFactEntry[]
  verticalSegmentLengths?: StyleFactEntry[]
  verticalSegmentLengthsPer1000?: StyleFactEntry[]
  contentBounds?: { x: number; y: number; width: number; height: number } | null
  outerWhitespace?: { leftPx: number; topPx: number; rightPx: number; bottomPx: number; leftFraction: number; topFraction: number; rightFraction: number; bottomFraction: number } | null
}
type ReferenceStyleCapsule = {
  palette: string[]
  continuousScales: string[]
  fontFamily: string
  fontHierarchy: string
  panelLabelStyle: string
  axisAndTickStyle: string
  lineAndPointStyle: string
  gridStyle: string
  borderAndBackground: string
  spacingAndWhitespace: string
  legendAndColorbarStyle: string
  emphasisStyle: string
  informationDensity: string
  lineType?: string
  lineWidth?: string
  pointSize?: string
  errorbarStyle?: string
  errorbarColor?: string
  capWidth?: string
  tickColor?: string
  tickSize?: string
  borderStyle?: string
  gridMajorStyle?: string
  gridMinorStyle?: string
  numericLabelFormat?: string
  margins?: string
  exactSvgFacts?: DeterministicStyleFacts
}
type PersistedProjectWorkspace = {
  reference?: {
    name: string
    observation?: string
    styleCapsule?: ReferenceStyleCapsule
    provider?: string
    model?: string
    mode: 'style' | 'same-type'
    deterministicStyleFacts?: DeterministicStyleFacts
  }
  visualReview?: VisualReview
  generation?: AiFigureAction
}
type GeneratedFigureSource = AiFigureAction & {
  outputPath: string
  scriptPath: string
  dataPath?: string
  metaPath?: string
}
type LineageDataView = {
  filePath: string
  sheetName?: string
  columns: string[]
  rows: unknown[][]
  matchedRowCount: number
  scannedRowCount: number
  sampled: boolean
  unsupportedFilters: string[]
}
type AnalysisArtifact = { name: string; path: string; extension: string; size: number; preview?: string }
type AnalysisResultView = {
  runId?: string
  backend: 'r' | 'python' | 'stata'
  title: string
  analysisKind: string
  dataMode?: 'attached' | 'synthetic'
  syntheticDataPath?: string
  modelSpec?: AnalysisModelSpec
  jobDir: string
  metaPath: string
  artifacts: AnalysisArtifact[]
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
  const [canvasLoadToken, setCanvasLoadToken] = useState(0)
  const [keepRatio, setKeepRatio] = useState(false)
  const [layerQuery, setLayerQuery] = useState('')
  const [intent, setIntent] = useState<VisualIntentDocument>(() => createEmptyIntent())
  const [zoom, setZoom] = useState(0.92)
  const [fitSignal, setFitSignal] = useState(0)
  const [tools, setTools] = useState<ToolInfo[]>([])
  const [aiStatus, setAiStatus] = useState<AiProviderStatus[]>([])
  const [aiProvider, setAiProvider] = useState<'deepseek' | 'ark' | 'openai'>('deepseek')
  const [aiMode, setAiMode] = useState<'fast' | 'deep'>('fast')
  const [aiStage, setAiStage] = useState('')
  const [aiConfigOpen, setAiConfigOpen] = useState(false)
  const [aiConfigKey, setAiConfigKey] = useState('')
  const [aiConfigModel, setAiConfigModel] = useState('')
  const [aiConfigBaseUrl, setAiConfigBaseUrl] = useState('')
  const [aiConfigBusy, setAiConfigBusy] = useState(false)
  const [aiConfigMessage, setAiConfigMessage] = useState('')
  const [savedPreferences, setSavedPreferences] = useState<PreferenceRule[]>([])
  const [rPackages, setRPackages] = useState<Record<string, boolean> | null>(null)
  const [visionStatus, setVisionStatus] = useState<{ configured: boolean; provider?: string; baseUrl: string; model: string; duhaiInstalled?: boolean; paddleConfigured?: boolean; qwenConfigured?: boolean; qwenModel?: string; deepseekVisionConfigured?: boolean; deepseekVisionModel?: string }>({ configured: false, baseUrl: '', model: '' })
  const [referenceImage, setReferenceImage] = useState<{ filePath: string; name: string; observation?: string; styleCapsule?: ReferenceStyleCapsule; provider?: string; model?: string; deterministicStyleFacts?: DeterministicStyleFacts } | null>(null)
  const [referenceMode, setReferenceMode] = useState<'style' | 'same-type'>('style')
  const [referenceStyleOpen, setReferenceStyleOpen] = useState(false)
  const [dataTable, setDataTable] = useState<DataTablePreview | null>(null)
  const [dataOpen, setDataOpen] = useState(false)
  const [dataEditing, setDataEditing] = useState(false)
  const [dataDraftRows, setDataDraftRows] = useState<unknown[][]>([])
  const [dataSaving, setDataSaving] = useState(false)
  const [lineageDataView, setLineageDataView] = useState<LineageDataView | null>(null)
  const [lineageDataBusy, setLineageDataBusy] = useState(false)
  const [lastAnalysisResult, setLastAnalysisResult] = useState<AnalysisResultView | null>(null)
  const [analysisExporting, setAnalysisExporting] = useState(false)
  const [qwenConfigOpen, setQwenConfigOpen] = useState(false)
  const [qwenKey, setQwenKey] = useState('')
  const [qwenModel, setQwenModel] = useState('qwen3-vl-plus')
  const [qwenBaseUrl, setQwenBaseUrl] = useState('https://dashscope.aliyuncs.com/compatible-mode/v1')
  const [visionBusy, setVisionBusy] = useState(false)
  const [visionTestMessage, setVisionTestMessage] = useState('')
  const [visualReview, setVisualReview] = useState<VisualReview | null>(null)
  const [visualReviewBusy, setVisualReviewBusy] = useState(false)
  const [lastGeneratedSource, setLastGeneratedSource] = useState<GeneratedFigureSource | null>(null)
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES)
  const [conversationId, setConversationId] = useState('')
  const [conversationTitle, setConversationTitle] = useState('新对话')
  const [conversationFolder, setConversationFolder] = useState('')
  const [conversationList, setConversationList] = useState<ConversationMeta[]>([])
  const [conversationSwitcherOpen, setConversationSwitcherOpen] = useState(false)
  const [conversationManagerOpen, setConversationManagerOpen] = useState(false)
  const [conversationMetaEditing, setConversationMetaEditing] = useState(false)
  const [conversationTitleDraft, setConversationTitleDraft] = useState('新对话')
  const [conversationFolderDraft, setConversationFolderDraft] = useState('')
  const conversationReadyRef = useRef(false)
  const [prompt, setPrompt] = useState('')
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const [asking, setAsking] = useState(false)
  const [applyingProposal, setApplyingProposal] = useState(false)
  const proposalBusyRef = useRef(false)
  const [aiProposal, setAiProposalState] = useState<AiProposal | null>(null)
  const aiProposalRef = useRef<AiProposal | null>(null)
  const intentGrillRef = useRef<IntentGrillSession | null>(null)
  const setAiProposal = (next: AiProposal | null) => {
    aiProposalRef.current = next
    setAiProposalState(next)
  }
  const [aiOpen, setAiOpen] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [pendingPreferenceRules, setPendingPreferenceRules] = useState<PreferenceRule[]>([])
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [insertMenuOpen, setInsertMenuOpen] = useState(false)
  const [promptMenuOpen, setPromptMenuOpen] = useState(false)
  const [toast, setToast] = useState('')
  const objectsRef = useRef<IntentObject[]>([])
  const filePathRef = useRef<string | undefined>(filePath)
  const intentRef = useRef(intent)
  const messagesRef = useRef(messages)
  const messageListRef = useRef<HTMLDivElement>(null)
  const messageAutoFollowRef = useRef(true)
  const referenceImageRef = useRef(referenceImage)
  const referenceModeRef = useRef(referenceMode)
  const visualReviewRef = useRef(visualReview)
  const lastGeneratedSourceRef = useRef(lastGeneratedSource)
  const canvasLoadTokenRef = useRef(0)
  const commandWaitersRef = useRef<Map<number, () => void>>(new Map())
  const canvasReadyWaitersRef = useRef<Map<number, (objects: IntentObject[]) => void>>(new Map())
  const preferenceScannedEditIdsRef = useRef<Set<string>>(new Set())
  filePathRef.current = filePath
  intentRef.current = intent
  messagesRef.current = messages
  referenceImageRef.current = referenceImage
  referenceModeRef.current = referenceMode
  visualReviewRef.current = visualReview
  lastGeneratedSourceRef.current = lastGeneratedSource

  useEffect(() => {
    if (!aiOpen || focusMode) return
    messageAutoFollowRef.current = true
    const frame = window.requestAnimationFrame(() => {
      const node = messageListRef.current
      if (node) node.scrollTop = node.scrollHeight
    })
    return () => window.cancelAnimationFrame(frame)
  }, [conversationId, aiOpen, focusMode])

  useEffect(() => {
    if (!aiOpen || focusMode || !messageAutoFollowRef.current) return
    const frame = window.requestAnimationFrame(() => {
      const node = messageListRef.current
      if (!node || !messageAutoFollowRef.current) return
      node.scrollTo({ top: node.scrollHeight, behavior: asking || aiStage ? 'auto' : 'smooth' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [messages, pendingPreferenceRules.length, lastAnalysisResult, visualReview, aiProposal, aiStage, asking, applyingProposal, visualReviewBusy, aiOpen, focusMode])

  const selectedObjects = useMemo(() => {
    const selected = new Set(selectedIds)
    return objects.filter((object) => selected.has(object.id))
  }, [objects, selectedIds])
  const selectedLineageBindings = useMemo(() => {
    const bindings = lastGeneratedSource?.dataLineage?.bindings || []
    if (!bindings.length || !selectedObjects.length) return []
    const rank = { figure: 0, panel: 1, series: 2 } as const
    const focused = new Map<string, (typeof bindings)[number]>()
    selectedObjects.forEach((object) => {
      const sourceIds = new Set<string>()
      if (object.sourceId) sourceIds.add(object.sourceId)
      object.lineageSourceIds?.forEach((sourceId) => sourceIds.add(sourceId))
      if (!sourceIds.size) return
      const matched = bindings.filter((binding) =>
        binding.sourceIds?.some((sourceId) => sourceIds.has(sourceId))
        || binding.sourceIdPrefixes?.some((prefix) => Array.from(sourceIds).some((sourceId) => sourceId.startsWith(prefix))),
      )
      if (!matched.length) return
      const maxRank = Math.max(...matched.map((binding) => rank[binding.scope]))
      matched.filter((binding) => rank[binding.scope] === maxRank).forEach((binding) => focused.set(binding.id, binding))
    })
    return Array.from(focused.values())
  }, [lastGeneratedSource?.dataLineage, selectedObjects])
  const displayedDataColumns = dataEditing ? (dataTable?.columns || []) : (lineageDataView?.columns || dataTable?.columns || [])
  const displayedDataRows = dataEditing ? dataDraftRows : (lineageDataView?.rows || dataTable?.rows || [])
  const displayedDataStats = dataTable?.stats.filter((field) => displayedDataColumns.includes(field.name)) || []
  const selectedStyle = selectedObjects[0]?.style
  const glyphTextSelected = selectedObjects.some((object) => object.textMode === 'glyph')
  const denseDataPointCount = useMemo(
    () => objects.filter((object) => object.interactionRole === 'data' && (object.tag === 'circle' || object.tag === 'ellipse' || object.tag === 'use')).length,
    [objects],
  )
  const aggregateLayerCount = useMemo(() => objects.filter((object) => Boolean(object.aggregateCount)).length, [objects])
  const aggregateMemberCount = useMemo(() => objects.reduce((sum, object) => sum + (object.aggregateCount || 0), 0), [objects])
  const largeFigureMode = aggregateLayerCount > 0
  const denseLayerMode = objects.length >= 300
  const layerDensitySummary = useMemo(() => {
    if (!denseLayerMode) return [] as Array<{ key: string; count: number }>
    const counts = new Map<string, number>()
    objects.forEach((object) => {
      const key = `${object.interactionRole || 'other'} · ${tagLabel(object.tag)}`
      counts.set(key, (counts.get(key) || 0) + 1)
    })
    return Array.from(counts.entries()).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, 6)
  }, [objects, denseLayerMode])
  const layerObjects = useMemo(() => {
    const query = layerQuery.trim().toLowerCase()
    const selected = new Set(selectedIds)
    let next = [...objects].reverse().filter((object) => !query || object.label.toLowerCase().includes(query) || object.tag.toLowerCase().includes(query) || object.id.toLowerCase().includes(query))
    if (!query && denseLayerMode) {
      const perBucket = new Map<string, number>()
      next = next.filter((object) => {
        if (selected.has(object.id) || object.interactionRole === 'text' || object.interactionRole === 'background') return true
        const bucket = `${object.interactionRole || 'other'}:${object.tag}`
        const used = perBucket.get(bucket) || 0
        if (used >= 8) return false
        perBucket.set(bucket, used + 1)
        return true
      })
    }
    return next.slice(0, query ? 300 : denseLayerMode ? 100 : 300)
  }, [objects, layerQuery, denseLayerMode, selectedIds])

  const fileStem = useMemo(() => {
    if (!filePath) return '未命名图'
    return (filePath.split(/[\\/]/).pop() || '未命名图').replace(/\.svg$/i, '')
  }, [filePath])
  const conversationGroups = useMemo(() => {
    const groups = new Map<string, ConversationMeta[]>()
    conversationList.forEach((item) => {
      const key = item.folder?.trim() || '未分组'
      groups.set(key, [...(groups.get(key) || []), item])
    })
    return Array.from(groups.entries()).sort(([a], [b]) => a === '未分组' ? 1 : b === '未分组' ? -1 : a.localeCompare(b, 'zh-CN'))
  }, [conversationList])

  useEffect(() => {
    window.vib?.discoverTools?.().then(setTools).catch(() => setTools([]))
    window.vib?.checkPackages?.({ backend: 'r', packages: ['svglite', 'ggplot2'] }).then(setRPackages).catch(() => setRPackages(null))
    window.vib?.readPreferences?.().then((store) => setSavedPreferences(store.rules || [])).catch(() => setSavedPreferences([]))
    window.vib?.visionStatus?.().then(setVisionStatus).catch(() => setVisionStatus({ configured: false, baseUrl: '', model: '' }))
    Promise.all([
      window.vib?.listConversations?.().catch(() => null),
      window.vib?.readConversation?.().catch(() => null),
    ]).then(([index, store]) => {
      const activeConversationId = store?.id || index?.activeId || 'legacy-current'
      if (index?.conversations?.length) setConversationList(index.conversations)
      else setConversationList([{ id: activeConversationId, title: store?.title || '新对话', folder: store?.folder || '', filePath: store?.filePath, updatedAt: store?.updatedAt, messageCount: store?.messages?.length || 0 }])
      setConversationId(activeConversationId)
      setConversationTitle(store?.title || '新对话')
      setConversationFolder(store?.folder || '')
      setConversationTitleDraft(store?.title || '新对话')
      setConversationFolderDraft(store?.folder || '')
      const restored = store?.messages?.length ? store.messages : INITIAL_MESSAGES
      messagesRef.current = restored
      setMessages(restored)
    }).catch(() => {}).finally(() => {
      conversationReadyRef.current = true
    })
    window.vib?.aiStatus?.().then((status) => {
      setAiStatus(status.providers)
      if (status.defaultProvider === 'ark' || status.defaultProvider === 'deepseek' || status.defaultProvider === 'openai') setAiProvider(status.defaultProvider)
    }).catch(() => setAiStatus([]))
  }, [])

  useEffect(() => {
    const current = aiStatus.find((provider) => provider.provider === aiProvider)
    if (!current) return
    setAiConfigModel(current.model || '')
    setAiConfigBaseUrl(current.baseUrl || '')
    setAiConfigKey('')
    setAiConfigMessage('')
  }, [aiProvider, aiStatus])

  useEffect(() => {
    if (!conversationReadyRef.current || !window.vib?.writeConversation || !conversationId) return
    const timer = window.setTimeout(() => {
      window.vib?.writeConversation?.({ id: conversationId, title: conversationTitle, folder: conversationFolder, messages, filePath, updatedAt: new Date().toISOString() })
        .then((store) => {
          if (store?.title && store.title !== conversationTitle) {
            setConversationTitle(store.title)
            setConversationTitleDraft(store.title)
          }
          return window.vib?.listConversations?.()
        })
        .then((index) => { if (index?.conversations) setConversationList(index.conversations) })
        .catch(() => {})
    }, 180)
    return () => window.clearTimeout(timer)
  }, [messages, filePath, conversationId, conversationTitle, conversationFolder])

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

  async function configureCurrentAIProvider() {
    if (!aiConfigKey.trim()) {
      setAiConfigMessage(`请先粘贴 ${activeAi?.label || (aiProvider === 'ark' ? '豆包 / Ark' : aiProvider === 'openai' ? 'OpenAI' : 'DeepSeek')} API Key。`)
      return
    }
    if (!window.vib?.configureAIProvider) {
      setAiConfigOpen(true)
      setAiConfigMessage('当前窗口仍在使用旧版 Electron 主进程，模型配置接口还没有加载。请完全关闭 Visual Intent Bridge 后重新启动。')
      return
    }
    setAiConfigBusy(true)
    setAiConfigMessage('正在保存到本机…')
    try {
      const saved = await window.vib.configureAIProvider({
        provider: aiProvider,
        apiKey: aiConfigKey.trim(),
        model: aiConfigModel.trim(),
        baseUrl: aiConfigBaseUrl.trim(),
      })
      const status = await window.vib.aiStatus()
      setAiStatus(status.providers)
      const nextVisionStatus = await window.vib.visionStatus?.()
      if (nextVisionStatus) setVisionStatus(nextVisionStatus)
      setAiProvider(saved.provider)
      setAiConfigKey('')
      setAiConfigMessage(saved.configured ? `已保存 · ${saved.label} / ${saved.model}` : '配置未生效')
      if (saved.configured) notify(`${saved.label} 已保存到本机 .env.local`)
    } catch (error) {
      setAiConfigMessage(`保存失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setAiConfigBusy(false)
    }
  }

  async function testCurrentAIProvider() {
    if (!window.vib?.testAI) {
      setAiConfigMessage('当前窗口仍在使用旧版 Electron 主进程，模型测试接口还没有加载。请完全关闭软件后重新启动。')
      return
    }
    setAiConfigBusy(true)
    setAiConfigMessage('正在测试连接…')
    try {
      const result = await window.vib.testAI({ provider: aiProvider })
      setAiConfigMessage(`连接成功 · ${result.model} · ${result.content || 'OK'}`)
      const status = await window.vib.aiStatus?.()
      if (status) setAiStatus(status.providers)
    } catch (error) {
      setAiConfigMessage(`连接失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setAiConfigBusy(false)
    }
  }

  async function configureQwenVision() {
    if (!qwenKey.trim()) {
      setVisionTestMessage('请先粘贴 DashScope API Key。')
      return
    }
    if (!window.vib?.configureQwenVision) {
      setQwenConfigOpen(true)
      setVisionTestMessage('当前窗口仍在使用旧版 Electron 主进程，视觉配置接口还没有加载。请完全关闭 Visual Intent Bridge 后，重新双击“启动VisualIntentBridge.bat”，再保存一次。')
      return
    }
    setVisionBusy(true)
    setVisionTestMessage('')
    try {
      const result = await window.vib.configureQwenVision({ apiKey: qwenKey.trim(), model: qwenModel.trim() || 'qwen3-vl-plus', baseUrl: qwenBaseUrl.trim() })
      const status = await window.vib.visionStatus()
      setVisionStatus(status)
      setQwenKey('')
      setVisionTestMessage(result.configured ? `Qwen 已保存到本机环境：${result.model}` : 'Qwen 配置未生效')
      if (result.configured) notify('Qwen Vision 已配置到本机 .env.local')
    } catch (error) {
      setVisionTestMessage(`保存失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setVisionBusy(false)
    }
  }

  async function testVisionConnection() {
    if (!window.vib?.testVision) {
      setVisionTestMessage('当前窗口仍在使用旧版 Electron 主进程，视觉测试接口还没有加载。请完全关闭 Visual Intent Bridge 后重新启动。')
      return
    }
    setVisionBusy(true)
    setVisionTestMessage('正在用内置图片测试视觉接口…')
    try {
      const result = await window.vib.testVision()
      setVisionTestMessage(`连接成功 · ${result.provider} / ${result.model} · ${(result.elapsedMs / 1000).toFixed(1)} 秒\n${result.observation}`)
      const status = await window.vib.visionStatus?.()
      if (status) setVisionStatus(status)
    } catch (error) {
      setVisionTestMessage(`连接失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setVisionBusy(false)
    }
  }

  function parseStyleCapsule(raw: string, exactSvgFacts?: DeterministicStyleFacts): ReferenceStyleCapsule | null {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
    let candidate = fenced?.[1]?.trim() || raw.trim()
    if (!candidate.startsWith('{')) {
      const first = candidate.indexOf('{')
      const last = candidate.lastIndexOf('}')
      if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
    }
    const clean = (value: unknown) => {
      const source = value && typeof value === 'object' ? JSON.stringify(value) : String(value || '')
      return source
      .replace(/\b\d+\s*[x×]\s*\d+\b/gi, '')
      .replace(/(?:UMAP|heatmap|violin|box\s*plot|scatter|stacked\s*bar|dot\s*plot|choropleth|microscopy|地图|热图|小提琴图?|箱线图?|散点图?|堆叠柱状图?|点图|显微图)/gi, '')
      .replace(/(?:panel|面板)\s*[A-Z0-9]+/gi, '')
      .replace(/\b(?:Gene|Line|Sample|Cluster)\s*[-_ ]?[A-Za-z0-9]+\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 500)
    }
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>
      const list = (value: unknown) => Array.isArray(value) ? value.map(clean).filter(Boolean).slice(0, 12) : []
      return {
        palette: list(parsed.palette),
        continuousScales: list(parsed.continuousScales),
        fontFamily: clean(parsed.fontFamily),
        fontHierarchy: clean(parsed.fontHierarchy),
        panelLabelStyle: clean(parsed.panelLabelStyle),
        axisAndTickStyle: clean(parsed.axisAndTickStyle),
        lineAndPointStyle: clean(parsed.lineAndPointStyle),
        gridStyle: clean(parsed.gridStyle),
        borderAndBackground: clean(parsed.borderAndBackground),
        spacingAndWhitespace: clean(parsed.spacingAndWhitespace),
        legendAndColorbarStyle: clean(parsed.legendAndColorbarStyle),
        emphasisStyle: clean(parsed.emphasisStyle),
        informationDensity: clean(parsed.informationDensity),
        lineType: clean(parsed.lineType),
        lineWidth: clean(parsed.lineWidth),
        pointSize: clean(parsed.pointSize),
        errorbarStyle: clean(parsed.errorbarStyle),
        errorbarColor: clean(parsed.errorbarColor),
        capWidth: clean(parsed.capWidth),
        tickColor: clean(parsed.tickColor),
        tickSize: clean(parsed.tickSize),
        borderStyle: clean(parsed.borderStyle),
        gridMajorStyle: clean(parsed.gridMajorStyle),
        gridMinorStyle: clean(parsed.gridMinorStyle),
        numericLabelFormat: clean(parsed.numericLabelFormat),
        margins: clean(parsed.margins),
        exactSvgFacts,
      }
    } catch {
      return null
    }
  }

  function referencePayloadForMode() {
    const currentReference = referenceImageRef.current
    const currentMode = referenceModeRef.current
    if (!currentReference) return ''
    if (currentMode === 'same-type') return currentReference.observation || ''
    return currentReference.styleCapsule ? JSON.stringify(currentReference.styleCapsule) : ''
  }

  function parseVisualReview(raw: string, meta: { provider: string; model: string; elapsedMs: number }): VisualReview {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
    let candidate = fenced?.[1]?.trim() || raw.trim()
    if (!candidate.startsWith('{')) {
      const first = candidate.indexOf('{')
      const last = candidate.lastIndexOf('}')
      if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
    }
    try {
      const parsed = JSON.parse(candidate) as Partial<VisualReview>
      const score = Math.max(0, Math.min(10, Number(parsed.score) || 0))
      const issues: VisualReviewIssue[] = Array.isArray(parsed.issues) ? parsed.issues.map((issue): VisualReviewIssue => ({
        severity: issue?.severity === 'high' || issue?.severity === 'low' ? issue.severity : 'medium',
        area: String(issue?.area || '视觉一致性'),
        problem: String(issue?.problem || ''),
        fix: String(issue?.fix || ''),
        evidence: issue?.evidence ? String(issue.evidence) : undefined,
      })).filter((issue) => Boolean(issue.problem || issue.fix)) : []
      const confidence = parsed.confidence === 'high' || parsed.confidence === 'low' ? parsed.confidence : 'medium'
      const rawRange = Array.isArray(parsed.scoreRange) ? parsed.scoreRange.map(Number) : []
      const scoreRange: [number, number] = rawRange.length >= 2 && rawRange.every(Number.isFinite)
        ? [Math.max(0, Math.min(10, rawRange[0])), Math.max(0, Math.min(10, rawRange[1]))]
        : [Math.max(0, score - 0.7), Math.min(10, score + 0.7)]
      return {
        score,
        confidence,
        scoreRange: scoreRange[0] <= scoreRange[1] ? scoreRange : [scoreRange[1], scoreRange[0]],
        summary: String(parsed.summary || '视觉质检完成。'),
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String).filter(Boolean).slice(0, 6) : [],
        issues: issues.slice(0, 8),
        repairBrief: String(parsed.repairBrief || issues.map((issue) => `${issue.area}：${issue.fix || issue.problem}`).join('；')),
        ...meta,
      }
    } catch {
      const scoreMatch = raw.match(/(\d+(?:\.\d+)?)\s*\/\s*10/) || raw.match(/(?:评分|得分|完成度)[^0-9]{0,24}(\d+(?:\.\d+)?)/)
      return {
        score: scoreMatch ? Math.max(0, Math.min(10, Number(scoreMatch[1]))) : 0,
        confidence: 'low',
        scoreRange: scoreMatch
          ? [Math.max(0, Number(scoreMatch[1]) - 1), Math.min(10, Number(scoreMatch[1]) + 1)]
          : [0, 10],
        summary: '视觉模型返回了可读审查，但没有按结构化格式返回。',
        strengths: [],
        issues: [{ severity: 'medium', area: '视觉审查', problem: raw.slice(0, 1200), fix: '可再次运行视觉质检以获得结构化修正建议。' }],
        repairBrief: raw.slice(0, 2400),
        ...meta,
      }
    }
  }

  function sanitizeReviewForReferenceMode(review: VisualReview): VisualReview {
    if (referenceMode !== 'style') return review
    const structural = /(?:\b\d+\s*[x×]\s*\d+\b|\d+\s*(?:行|列)|面板(?:数量|结构|布局|类型|排列|顺序)|图型(?:结构|类型)?|数据编码方式|坐标轴语义|显微图数量|panel\s*(?:count|layout|type)|grid\s*(?:layout|topology))/i
    const issues = review.issues.filter((issue) => !structural.test(`${issue.area} ${issue.problem} ${issue.fix}`))
    const strengths = review.strengths.filter((item) => !structural.test(item))
    const summary = structural.test(review.summary)
      ? (issues.length ? '已按“只参考风格”模式过滤结构性比较，仅保留可迁移的视觉风格评价。' : '当前可比较的通用视觉风格没有明显结构性冲突。')
      : review.summary
    return {
      ...review,
      summary,
      strengths,
      issues,
      repairBrief: issues.map((issue) => `${issue.area}：${issue.fix || issue.problem}`).join('；') || '仅微调通用视觉风格，不改变面板结构或数据语义。',
    }
  }

  function targetObservationPrompt() {
    return '只观察你现在实际看到的这一张科研图，不要拿它和任何参考图比较，也不要假设不存在的元素。请结构化描述：整体画布与面板网格；逐面板实际可见的图型/图像类型；可见文字与面板字母；字体层级；主要颜色与连续/离散色阶；图例/色条；线宽/点大小；边框/网格；面板间距与留白；显微图/照片/统计图如何混排；明显拥挤、裁切、错位或不一致。优先报告“实际看见什么”，不要解释研究结论。'
  }

  async function reviewSvgMarkup(markup: string) {
    if (!window.vib?.reviewSvgVision) throw new Error('当前窗口还没有视觉质检接口，请完整重启软件。')
    if (!window.vib?.chatAI) throw new Error('当前窗口还没有 AI 比较接口，请完整重启软件。')
    const referencePayload = referencePayloadForMode()
    if (!referencePayload) throw new Error(referenceMode === 'style' ? '参考图的风格胶囊尚未提取成功，请重新挂载参考图。' : '参考图结构观察尚未完成。')
    const target = await window.vib.reviewSvgVision({ svgContent: markup, prompt: targetObservationPrompt() })
    const targetFacts = target.deterministicStyleFacts as DeterministicStyleFacts | undefined
    const referenceFacts = referenceImage?.deterministicStyleFacts
    const compareStarted = Date.now()
    const comparison = await window.vib.chatAI({
      provider: aiProvider,
      jsonMode: true,
      thinking: 'disabled',
      temperature: 0,
      maxTokens: 1800,
      messages: [
        {
          role: 'system',
          content: `你是科研图视觉质检器。你不能直接看图，只能比较两份已经独立提取的视觉观察，以及程序直接从 SVG DOM/CSS 读取的确定性样式事实。确定性事实只描述实际出现频次或最终渲染几何，不自动说明某个颜色/线宽/圆半径/短线段属于哪条具体系列；但对颜色值、字号、线宽、dash pattern、字体族、数值小数位、圆半径、短水平/垂直线段长度与实际外部留白等，它比视觉模型猜测更可信。几何事实是最终 SVG 渲染单位，不能冒充反推出 R/Python 源码参数。若视觉观察与当前 SVG 确定性事实冲突，以确定性事实为准；若参考图也是 SVG 且提供确定性事实，同样优先。当前参考方式是“${referenceMode === 'style' ? '只参考风格' : '同图型结构+风格'}”。${referenceMode === 'style' ? '这是硬约束：禁止把参考图的面板数量、面板类型、标签文字、坐标轴语义、数据编码方式、显微图数量或图例内容当成目标图必须复现的项目；只比较配色、字体、字号层级、线宽、网格、边框、留白、面板字母、图例组织方式和强调方式等通用视觉语言。' : '目标与参考已由用户声明为同图型，因此可以比较面板结构、图型结构和视觉风格，但仍不能要求复制具体数据、标签文字或统计值。'}用户的数据语义、坐标轴含义、统计口径、组别和标注语义永远优先，不能为了像参考图而改数据或图意。评分不是精密测量：同时给出 confidence=high|medium|low 与 scoreRange=[下限,上限]，范围反映观察不确定性；每条 issue 必须有 evidence，并标明依据来自视觉观察还是确定性 SVG 事实；证据不足就不要列为问题。只返回合法JSON：{"score":0到10的数字,"confidence":"high|medium|low","scoreRange":[0到10下限,0到10上限],"summary":"一句话总结","strengths":["已迁移好的点"],"issues":[{"severity":"high|medium|low","area":"布局/颜色/字体/线条/图例/面板/留白等","problem":"有证据支持的问题","evidence":"参考依据 vs 当前依据","fix":"只改视觉实现的可执行修法"}],"repairBrief":"给绘图代码模型的精炼修正指令"}。`,
        },
        {
          role: 'user',
          content: `${referenceMode === 'style' ? '参考图风格胶囊（这是你能看到的全部参考信息，不存在面板结构信息）：' : '参考图独立视觉观察：'}\n${referencePayload}\n\n参考图确定性 SVG 样式事实（若为 null 说明参考图不是可解析 SVG）：\n${referenceFacts ? JSON.stringify(referenceFacts) : 'null'}\n\n当前图独立视觉观察：\n${target.observation}\n\n当前图确定性 SVG 样式事实：\n${targetFacts ? JSON.stringify(targetFacts) : 'null'}\n\n请只基于这些信息做比较。确定性事实可纠正颜色/线宽/字号/字体/虚实线/数值格式等视觉观察误判，但不能仅凭频次猜某个样式属于哪个具体数据系列。`,
        },
      ],
    })
    return sanitizeReviewForReferenceMode(parseVisualReview(comparison.content, {
      provider: `${target.provider}${target.route?.strategy === 'overview+crops' ? '·分区' : target.provider === 'qwen' ? '·精细' : '·快速'} → ${comparison.provider}`,
      model: `${target.model} + ${comparison.model}`,
      elapsedMs: target.elapsedMs + (Date.now() - compareStarted),
    }))
  }

  async function reviewCurrentAgainstReference() {
    const currentReference = referenceImageRef.current
    if (!currentReference?.observation) {
      setAiOpen(true)
      setMessages((current) => [...current, { role: 'assistant', content: '先挂一张参考图并完成视觉分析，我才能按参考图质检当前画布。' }])
      return
    }
    if (!visionStatus.configured) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前还没有可用的视觉模型，无法执行视觉质检。' }])
      return
    }
    if (!activeAi?.configured) {
      setMessages((current) => [...current, { role: 'assistant', content: '视觉模型已经可以看图，但当前文本模型还没配置，暂时无法把“参考图观察”和“当前图观察”做可靠比较。' }])
      return
    }
    setVisualReviewBusy(true)
    setAiStage(`正在用 ${visionStatus.model || '视觉模型'} 对当前画布做视觉质检…`)
    try {
      const review = await reviewSvgMarkup(buildCurrentSvgMarkup())
      setVisualReview(review)
      setMessages((current) => [...current, { role: 'assistant', content: `视觉质检完成：${review.score.toFixed(1)}/10。${review.summary}` }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `视觉质检失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setVisualReviewBusy(false)
      setAiStage('')
    }
  }

  async function repairFromVisualReview() {
    if (!visualReview || !lastGeneratedSource || !referenceImage?.observation || !window.vib?.chatAI) return
    if (/VIB_DATA_PATH/.test(lastGeneratedSource.code) && !dataTable?.filePath) {
      setMessages((current) => [...current, { role: 'assistant', content: '这个项目保存了原绘图代码，但该代码依赖关联数据。请先重新关联数据工作副本，再执行“一键修正”，避免用缺失或错误数据重生成。' }])
      return
    }
    const referencePayload = referencePayloadForMode()
    if (!referencePayload) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前参考方式缺少可用的参考信息，先重新挂载参考图再修正。' }])
      return
    }
    if (intent.edits.length > 0) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前图在生成后已经有人工编辑。为避免一键重生成覆盖你的修改，我先不自动改源代码；可以继续让 AI 对当前选中对象做增量修改。' }])
      return
    }
    setVisualReviewBusy(true)
    setAiStage('正在把视觉质检意见转成源代码修正…')
    try {
      const response = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: aiMode === 'deep' ? 'enabled' : 'disabled',
        temperature: 0,
        maxTokens: aiMode === 'deep' ? 6500 : 5200,
        messages: [
          {
            role: 'system',
            content: `你负责依据视觉质检修改科研绘图源代码。只返回合法 JSON：{"reply":"说明修了什么","actions":[{"type":"generate-figure","backend":"r|python","filename":"...svg","title":"...","code":"完整代码"}]}。必须保持原后端=${lastGeneratedSource.backend}。当前参考方式是“${referenceMode === 'style' ? '只参考风格' : '同图型结构+风格'}”。绝对不能改数据数组、统计数值、变量含义、坐标轴语义、组别标签或研究内容；${referenceMode === 'style' ? '还禁止修改面板数量、面板类型、面板相对顺序、网格拓扑和数据编码方式；只能微调各面板内部视觉样式、面板间距与尺寸比例，不能把一种面板替换成另一种。' : ''}只允许修改颜色、字体、字号、线宽、图例外观、网格、间距、留白、边框、标注摆放等视觉实现。参考图只决定怎么画，不能改写画什么。R 最终写 Sys.getenv("VIB_OUTPUT_PATH")，Python 最终写 os.environ["VIB_OUTPUT_PATH"]。`,
          },
          {
            role: 'user',
            content: `${referenceMode === 'style' ? '参考图风格胶囊（无结构信息）：' : '参考图完整视觉分析：'}\n${referencePayload}\n\n当前视觉质检：\n${JSON.stringify(visualReview)}\n\n原始绘图代码：\n${lastGeneratedSource.code}\n\n请只根据质检中的视觉问题修正代码。`,
          },
        ],
      })
      const proposal = parseAiProposal(response.content, [])
      const generation = proposal?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (!generation) throw new Error('AI 没有返回可执行的修图代码')
      const repairGeneration = {
        ...generation,
        dataLineage: generation.dataLineage || lastGeneratedSource.dataLineage,
        semanticContract: generation.semanticContract || lastGeneratedSource.semanticContract,
        figureSpec: generation.figureSpec || lastGeneratedSource.figureSpec,
        intentResolution: generation.intentResolution || lastGeneratedSource.intentResolution,
      }
      setAiStage(`正在用本机 ${repairGeneration.backend === 'python' ? 'Python' : 'R'} 重新生成修正版…`)
      const beforeScore = visualReview.score
      const result = await runGenerationWithRepair(repairGeneration)
      if (result.code !== 0) throw new Error(result.stderr || result.stdout || '修正版绘图进程失败')
      setAiStage('候选修正版已生成，正在自动复检；只有分数提高才会替换当前图…')
      const afterReview = await reviewSvgMarkup(result.content)
      const requiredGain = visualReview.confidence === 'high' && afterReview.confidence === 'high' ? 0.35 : 0.5
      if (afterReview.score >= beforeScore + requiredGain) {
        loadSvgIntoCanvas(result.outputPath, result.content, `视觉修正版已通过复检：${result.outputPath}`)
        setLastGeneratedSource({ ...result.generation, outputPath: result.outputPath, scriptPath: result.scriptPath, dataPath: result.dataPath, metaPath: result.metaPath })
        if (result.dataPath) {
          const linked = await readDataPreview(result.dataPath, dataTable?.sheetName)
          setDataTable(linked)
        }
        setVisualReview(afterReview)
        setMessages((current) => [...current, {
          role: 'assistant',
          content: `一键修正通过复检：${beforeScore.toFixed(1)} → ${afterReview.score.toFixed(1)}/10，已加载修正版。${afterReview.summary}`,
        }])
      } else {
        setMessages((current) => [...current, {
          role: 'assistant',
          content: `候选修正版复检为 ${afterReview.score.toFixed(1)}/10，没有高于当前 ${beforeScore.toFixed(1)}/10，因此没有替换你眼前的图。候选文件仍保存在 outcome：${result.outputPath}`,
        }])
      }
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `一键修正失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setVisualReviewBusy(false)
      setAiStage('')
    }
  }

  async function attachReferenceImage() {
    if (!window.vib?.openReferenceImage) return false
    const picked = await window.vib.openReferenceImage()
    if (!picked) return false
    const base = { filePath: picked.filePath, name: picked.name }
    setVisualReview(null)
    setReferenceStyleOpen(false)
    referenceImageRef.current = base
    setReferenceImage(base)
    setAiOpen(true)
    if (!visionStatus.configured || !window.vib.inspectReferenceImage) {
      setMessages((current) => [...current, {
        role: 'assistant',
        content: `已附加参考图：${picked.name}\n当前还没有配置视觉模型，所以我不会假装已经看过它。配置 DeepSeek 或 Qwen / DashScope 后，软件会自动选择快速视觉、分区观察或精细复核。`,
      }])
      return true
    }
    setAiStage(`正在用 ${visionStatus.model || '视觉模型'} 观察参考图…`)
    try {
      const result = await window.vib.inspectReferenceImage({
        filePath: picked.filePath,
        taskKind: 'same-type',
        prompt: '请观察这张科研图或参考图，只描述实际看见的内容，不猜测图片外信息。请明确分成四部分：A. 图型与数据结构（仅同图型时才可迁移）；B. 跨图型也可迁移的视觉风格（配色、字体、字号层级、线宽、网格、边框、留白、强调方式）；C. 仅当前图型适用、不要跨图型照搬的结构规则；D. 5-8条可直接执行的视觉规则，并标明哪些只适用于同图型。',
      })
      setAiStage('完整观察已完成，正在提炼不含图型结构的“风格胶囊”…')
      const styleResult = await window.vib.inspectReferenceImage({
        filePath: picked.filePath,
        taskKind: 'style',
        prompt: '只提取这张科研图的跨图型视觉风格，禁止输出或暗示面板数量、行列网格、具体图型名称、数据结构、变量名、基因/样本/地区名、坐标轴语义、显微图数量或面板内容。优先给出能直接翻译成 R/Python 参数的视觉事实；如果只能估计，写“约/接近”，不要装作精确测量。只返回合法JSON，不要Markdown：{"palette":["可见的主要离散颜色或色系"],"continuousScales":["连续色阶"],"fontFamily":"字体族或最接近的通用字体","fontHierarchy":"字号与字重层级","panelLabelStyle":"面板字母的位置/字号/字重风格，不得出现具体面板数量","axisAndTickStyle":"轴线刻度的通用视觉风格","lineAndPointStyle":"线/点/误差元素的通用粗细与克制程度，不得提具体图型","gridStyle":"网格风格","borderAndBackground":"边框与背景","spacingAndWhitespace":"留白与间距节奏，不得写行列数量","legendAndColorbarStyle":"图例/色条的通用组织方式，不得写具体内容标签","emphasisStyle":"强调方式","informationDensity":"整体信息密度与视觉节奏","lineType":"主要数据线/参考线常见线型，如solid/dashed及大致节奏","lineWidth":"主要线条粗细的相对或约值","pointSize":"数据点大致尺寸","errorbarStyle":"误差棒/置信区间通用视觉风格，无则空","errorbarColor":"误差元素颜色，无则空","capWidth":"误差棒端帽长度/比例，无则空","tickColor":"刻度文字颜色","tickSize":"刻度字号相对层级或约值","borderStyle":"绘图区边框颜色/粗细/是否完整","gridMajorStyle":"主网格颜色/线型/粗细","gridMinorStyle":"次网格是否存在及风格","numericLabelFormat":"数值刻度的小数位/百分比/科学计数法等纯格式规则，不得包含具体数据范围","margins":"画布四周与面板内部留白的相对比例或节奏"}。如果某项看不清就写空字符串或空数组。',
      })
      const styleCapsule = parseStyleCapsule(styleResult.observation, styleResult.deterministicStyleFacts as DeterministicStyleFacts | undefined)
      const observedReference = { ...base, observation: result.observation, styleCapsule: styleCapsule || undefined, provider: result.provider, model: result.model, deterministicStyleFacts: result.deterministicStyleFacts as DeterministicStyleFacts | undefined }
      referenceImageRef.current = observedReference
      setReferenceImage(observedReference)
      const routeLabel = result.route?.strategy === 'overview+crops'
        ? 'DeepSeek 自动分区观察'
        : result.provider === 'qwen'
          ? 'Qwen 精细视觉'
          : result.provider === 'deepseek'
            ? 'DeepSeek 快速视觉'
            : `${result.provider} 视觉`
      setMessages((current) => [...current, {
        role: 'assistant',
        content: styleCapsule
          ? `已经观察参考图 ${picked.name}（${routeLabel} · ${result.model}）。完整结构观察与“风格胶囊”已分开保存；默认只把风格胶囊交给绘图 AI，不会泄露参考图的面板结构。`
          : `已经观察参考图 ${picked.name}，但“风格胶囊”没有成功结构化。默认“只参考风格”模式会停止使用参考内容，而不会退回完整结构观察；可重新挂一次参考图。`,
      }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `参考图已附加，但视觉分析失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setAiStage('')
    }
    return true
  }

  async function attachDataTable() {
    if (!window.vib?.openDataTable) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前窗口还是旧版 Electron 主进程，数据导入接口还没有加载。请完全关闭软件后重新启动。' }])
      return
    }
    try {
      const table = await window.vib.openDataTable()
      if (!table) return
      setDataTable(table)
      setLineageDataView(null)
      const currentGeneration = lastGeneratedSourceRef.current
      const currentPath = filePathRef.current
      if (currentGeneration && currentPath === currentGeneration.outputPath && /VIB_DATA_PATH/.test(currentGeneration.code)) {
        const rebound = {
          ...currentGeneration,
          dataPath: table.filePath,
          dataLineage: currentGeneration.dataLineage ? sanitizeDataLineage(currentGeneration.dataLineage, table.columns) : undefined,
        }
        lastGeneratedSourceRef.current = rebound
        setLastGeneratedSource(rebound)
      }
      setDataEditing(false)
      setDataDraftRows([])
      setLastAnalysisResult(null)
      setDataOpen(true)
      setAiOpen(true)
      const numeric = table.stats.filter((item) => item.type === 'number').length
      const dates = table.stats.filter((item) => item.type === 'date').length
      setMessages((current) => [...current, {
        role: 'assistant',
        content: `已读取数据表 ${table.name}${table.sheetName ? ` / ${table.sheetName}` : ''}：${table.rowCount}${table.sampled ? '+' : ''} 行样本、${table.columns.length} 列；初步识别 ${numeric} 个数值字段、${dates} 个日期字段。当前只把字段摘要和前几行样本送给 AI，不会把整张大表一次性塞进上下文。`,
      }])
      return table
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `数据读取失败：${error instanceof Error ? error.message : String(error)}` }])
    }
  }

  async function readDataPreview(filePath: string, preferredSheet?: string) {
    if (preferredSheet && window.vib?.readDataTableSheet) {
      return window.vib.readDataTableSheet({ filePath, sheetName: preferredSheet })
    }
    if (!window.vib?.readDataTablePath) throw new Error('数据读取接口不可用')
    return window.vib.readDataTablePath(filePath)
  }

  async function openLinkedDataPanel() {
    setFocusMode(false)
    setAiOpen(true)
    setDataOpen(true)
    setLineageDataView(null)
    if (!lastGeneratedSource?.dataPath || filePath !== lastGeneratedSource.outputPath || !window.vib?.readDataLineageView) return
    if (!selectedLineageBindings.length) return
    const columns = Array.from(new Set(selectedLineageBindings.flatMap((binding) => binding.columns)))
    const filterGroups = selectedLineageBindings.map((binding) => binding.filters || [])
    setLineageDataBusy(true)
    try {
      const view = await window.vib.readDataLineageView({
        filePath: lastGeneratedSource.dataPath,
        sheetName: dataTable?.sheetName,
        columns,
        filterGroups,
        limit: 100,
      })
      setLineageDataView(view)
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `读取当前系列/面板关联数据失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setLineageDataBusy(false)
    }
  }

  async function switchDataSheet(sheetName: string) {
    if (!dataTable || !window.vib?.readDataTableSheet) return
    setDataSaving(true)
    try {
      const table = await window.vib.readDataTableSheet({ filePath: dataTable.filePath, sheetName })
      setDataTable(table)
      setLineageDataView(null)
      setDataEditing(false)
      setDataDraftRows([])
      setDataOpen(true)
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `切换工作表失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setDataSaving(false)
    }
  }

  function linkedDataRoundTripReady() {
    return Boolean(
      dataTable &&
      lastGeneratedSource?.dataPath &&
      dataTable.filePath === lastGeneratedSource.dataPath &&
      filePath === lastGeneratedSource.outputPath &&
      /VIB_DATA_PATH/.test(lastGeneratedSource.code),
    )
  }

  function beginDataEdit() {
    if (!dataTable || !lastGeneratedSource?.dataPath || filePath !== lastGeneratedSource.outputPath) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前图没有可追溯的数据工作副本，因此只能查看，不能进入“编辑数据→重新生成”。' }])
      return
    }
    if (!/VIB_DATA_PATH/.test(lastGeneratedSource.code)) {
      setMessages((current) => [...current, { role: 'assistant', content: '这张图虽然关联了数据文件，但生成脚本没有通过 VIB_DATA_PATH 读取数据，说明数据很可能被硬编码进脚本。为避免“改了表但图不变”的假回源，我暂不开放编辑。' }])
      return
    }
    if (intent.edits.length > 0) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前图在生成后已有人工拖动、改字或样式修改。直接按数据重生成会覆盖这些编辑，所以数据编辑暂时只读。可以先保存当前版本，再另开一个数据重算版本。' }])
      return
    }
    setDataDraftRows(dataTable.rows.map((row) => [...row]))
    setLineageDataView(null)
    setDataEditing(true)
    setDataOpen(true)
  }

  function cancelDataEdit() {
    setDataEditing(false)
    setDataDraftRows([])
  }

  async function saveDataAndRegenerate() {
    if (!dataTable || !lastGeneratedSource?.dataPath || !window.vib?.updateDataCells) return
    if (!linkedDataRoundTripReady()) {
      setMessages((current) => [...current, { role: 'assistant', content: '当前图不满足安全的数据回源条件，没有执行数据写入或整图重生成。' }])
      return
    }
    if (intent.edits.length > 0) {
      setMessages((current) => [...current, { role: 'assistant', content: '检测到生成后的人工编辑；为避免覆盖，已阻止数据重生成。' }])
      return
    }
    const edits: { rowIndex: number; columnIndex: number; value: string | number }[] = []
    dataDraftRows.forEach((row, rowIndex) => {
      dataTable.rows[rowIndex]?.forEach((value, columnIndex) => {
        if (String(row[columnIndex] ?? '') !== String(value ?? '')) {
          const nextValue = row[columnIndex]
          edits.push({ rowIndex, columnIndex, value: typeof nextValue === 'number' ? nextValue : String(nextValue ?? '') })
        }
      })
    })
    if (!edits.length) {
      cancelDataEdit()
      notify('数据没有变化')
      return
    }
    setDataSaving(true)
    setAiStage(`正在更新数据工作副本（${edits.length} 个单元格）…`)
    try {
      const updated = await window.vib.updateDataCells({
        filePath: lastGeneratedSource.dataPath,
        sheetName: dataTable.sheetName,
        edits,
      })
      setDataTable(updated)
      setLineageDataView(null)
      setDataEditing(false)
      setDataDraftRows([])
      setAiStage(`数据已更新，正在用原 ${lastGeneratedSource.backend === 'python' ? 'Python' : 'R'} 脚本重新计算并出图…`)
      const result = await runGenerationWithRepair(lastGeneratedSource)
      if (result.code !== 0) throw new Error(result.stderr || result.stdout || '数据重算失败')
      loadSvgIntoCanvas(result.outputPath, result.content, `数据更新后的图已生成：${result.outputPath}`)
      setLastGeneratedSource({ ...result.generation, outputPath: result.outputPath, scriptPath: result.scriptPath, dataPath: result.dataPath, metaPath: result.metaPath })
      if (result.dataPath) setDataTable(await readDataPreview(result.dataPath, dataTable.sheetName))
      setDataOpen(true)
      setMessages((current) => [...current, {
        role: 'assistant',
        content: `已修改 ${edits.length} 个数据单元格，并用原 ${lastGeneratedSource.backend === 'python' ? 'Python' : 'R'} 绘图逻辑重新生成。原始用户文件没有被修改；新版本继续保存独立的数据副本、脚本和 SVG。`,
      }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', content: `数据已进入本地回源流程，但重新生成失败：${error instanceof Error ? error.message : String(error)}` }])
    } finally {
      setDataSaving(false)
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

  async function acceptPendingPreferences() {
    if (!pendingPreferenceRules.length) return
    const novelCount = pendingPreferenceRules.filter((rule) => !savedPreferences.some((item) => item.rule === rule.rule)).length
    await persistPreferenceRules(pendingPreferenceRules)
    setPendingPreferenceRules([])
    setMessages((current) => [...current, { role: 'assistant', content: `已记住 ${novelCount || pendingPreferenceRules.length} 条视觉偏好。后续生成和修改图时会自动读取。` }])
    window.setTimeout(() => promptRef.current?.focus(), 0)
  }

  function ignorePendingPreferences() {
    setPendingPreferenceRules([])
    window.setTimeout(() => promptRef.current?.focus(), 0)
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
      move: '移动', resize: '缩放', align: '对齐', distribute: '等距', group: '组合', ungroup: '取消组合', 'split-series': '拆开数据系列',
      hide: '隐藏', show: '显示', lock: '锁定', unlock: '解锁', 'z-order': '调整层级', style: '样式', text: '修改文字', insert: '新增对象', duplicate: '复制对象', geometry: '几何形状', drilldown: '单点钻取', reattach: '收回数据层', 'template-apply': '套用版式',
    }
    return labels[action]
  }

  function applyStylePatch(patch: { [K in keyof ObjectStyle]?: ObjectStyle[K] | null }, reset = false) {
    if (!selectedIds.length) return
    issueCommand({ type: 'style', patch, reset })
  }

  function loadSvgIntoCanvas(nextPath: string, content: string, notice?: string) {
    const token = canvasLoadTokenRef.current + 1
    canvasLoadTokenRef.current = token
    setCanvasLoadToken(token)
    setSvgText(content)
    setFilePath(nextPath)
    filePathRef.current = nextPath
    objectsRef.current = []
    const emptyIntent = createEmptyIntent(nextPath)
    intentRef.current = emptyIntent
    setIntent(emptyIntent)
    setSelectedIds([])
    setAiProposal(null)
    setVisualReview(null)
    visualReviewRef.current = null
    setLastGeneratedSource(null)
    lastGeneratedSourceRef.current = null
    preferenceScannedEditIdsRef.current = new Set()
    if (notice) notify(notice)
    return token
  }

  async function openSvg() {
    if (!window.vib) return null
    const result = await window.vib.openSvg()
    if (!result) return null
    const loadToken = loadSvgIntoCanvas(result.filePath, result.content, `已打开：${result.filePath.split(/[\\/]/).pop()}`)
    await waitForCanvasReady(loadToken)
    return result
  }

  function addEdit(edit: IntentEdit) {
    visualReviewRef.current = null
    setVisualReview(null)
    const current = intentRef.current
    const next = { ...current, edits: [...current.edits, edit] }
    intentRef.current = next
    setIntent(next)
  }

  function appendMessage(message: Message) {
    const next = [...messagesRef.current, message]
    messagesRef.current = next
    setMessages(next)
  }

  async function refreshConversationList() {
    const index = await window.vib?.listConversations?.()
    if (index?.conversations) setConversationList(index.conversations)
    return index
  }

  async function createNewConversation() {
    if (!window.vib?.createConversation) return
    conversationReadyRef.current = false
    try {
      const created = await window.vib.createConversation({ filePath: filePathRef.current })
      setConversationId(created.id)
      setConversationTitle(created.title || '新对话')
      setConversationFolder(created.folder || '')
      setConversationTitleDraft(created.title || '新对话')
      setConversationFolderDraft(created.folder || '')
      setConversationSwitcherOpen(false)
      setConversationManagerOpen(false)
      messagesRef.current = []
      setMessages([])
      setPrompt('')
      setAiProposal(null)
      intentGrillRef.current = null
      setPendingPreferenceRules([])
      referenceImageRef.current = null
      setReferenceImage(null)
      setReferenceStyleOpen(false)
      setReferenceMode('style')
      setDataTable(null)
      setLineageDataView(null)
      setDataOpen(false)
      setDataEditing(false)
      setDataDraftRows([])
      visualReviewRef.current = null
      setVisualReview(null)
      await refreshConversationList()
      window.setTimeout(() => promptRef.current?.focus(), 0)
    } finally {
      conversationReadyRef.current = true
    }
  }

  async function switchConversation(nextId: string) {
    if (!window.vib?.readConversation || !nextId || nextId === conversationId) return
    if (conversationId && window.vib.writeConversation) {
      await window.vib.writeConversation({
        id: conversationId,
        title: conversationTitle,
        folder: conversationFolder,
        messages: messagesRef.current,
        filePath: filePathRef.current,
        updatedAt: new Date().toISOString(),
      }).catch(() => {})
    }
    conversationReadyRef.current = false
    try {
      const store = await window.vib.readConversation({ id: nextId })
      const restoredMessages = store.messages?.length ? store.messages : []
      setConversationId(store.id)
      setConversationTitle(store.title || '新对话')
      setConversationFolder(store.folder || '')
      setConversationTitleDraft(store.title || '新对话')
      setConversationFolderDraft(store.folder || '')
      setConversationSwitcherOpen(false)
      setConversationManagerOpen(false)
      messagesRef.current = restoredMessages
      setMessages(restoredMessages)
      setPrompt('')
      setAiProposal(null)
      intentGrillRef.current = null
      setPendingPreferenceRules([])
      await refreshConversationList()
    } finally {
      conversationReadyRef.current = true
    }
  }

  async function saveConversationMeta() {
    if (!window.vib?.updateConversationMeta || !conversationId) return
    const updated = await window.vib.updateConversationMeta({ id: conversationId, title: conversationTitleDraft, folder: conversationFolderDraft })
    setConversationTitle(updated.title || '新对话')
    setConversationFolder(updated.folder || '')
    setConversationTitleDraft(updated.title || '新对话')
    setConversationFolderDraft(updated.folder || '')
    setConversationMetaEditing(false)
    await refreshConversationList()
  }

  async function deleteCurrentConversation() {
    if (!window.vib?.removeConversation || !conversationId) return
    if (conversationList.length <= 1) {
      notify('至少保留一条 AI 对话。')
      return
    }
    if (!window.confirm(`删除对话“${conversationTitle}”？这只删除本地聊天记录，不会删除 SVG 或项目文件。`)) return
    const result = await window.vib.removeConversation({ id: conversationId })
    if (!result.removed) {
      notify(result.reason || '没有删除对话。')
      return
    }
    setConversationList(result.conversations || [])
    const nextId = result.activeId || result.conversations?.[0]?.id
    if (nextId) await switchConversation(nextId)
  }

  function handleObjectsChange(next: IntentObject[]) {
    objectsRef.current = next
    setObjects(next)
  }

  function handleCanvasReady(loadToken: number, next: IntentObject[]) {
    const resolve = canvasReadyWaitersRef.current.get(loadToken)
    if (!resolve) return
    canvasReadyWaitersRef.current.delete(loadToken)
    resolve(next)
  }

  function waitForCanvasReady(loadToken: number, timeoutMs = 20000) {
    return new Promise<IntentObject[]>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        canvasReadyWaitersRef.current.delete(loadToken)
        reject(new Error('等待新图画布解析超时'))
      }, timeoutMs)
      canvasReadyWaitersRef.current.set(loadToken, (next) => {
        window.clearTimeout(timer)
        resolve(next)
      })
    })
  }

  function flushCanvasState() {
    window.dispatchEvent(new CustomEvent('vib:flush-canvas'))
  }

  function issueCommand(next: CanvasCommandInput) {
    const id = Date.now() + Math.random()
    setCommand({ ...next, id })
    return id
  }

  function handleCommandComplete(commandId: number) {
    const resolve = commandWaitersRef.current.get(commandId)
    if (!resolve) return
    commandWaitersRef.current.delete(commandId)
    resolve()
  }

  function issueCommandAndWait(next: CanvasCommandInput, timeoutMs = 15000) {
    return new Promise<void>((resolve, reject) => {
      const id = Date.now() + Math.random()
      const timer = window.setTimeout(() => {
        commandWaitersRef.current.delete(id)
        reject(new Error('等待画布命令提交超时'))
      }, timeoutMs)
      commandWaitersRef.current.set(id, () => {
        window.clearTimeout(timer)
        resolve()
      })
      setCommand({ ...next, id })
    })
  }

  function updateBox(bounds: Partial<Bounds>) {
    if (!selectionMetrics) return
    issueCommand({ type: 'set-bounds', bounds, keepRatio })
  }

  async function saveIntent() {
    if (!window.vib) return false
    flushCanvasState()
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const currentIntent = intentRef.current
    const currentMessages = messagesRef.current
    const currentReference = referenceImageRef.current
    const currentReferenceMode = referenceModeRef.current
    const currentVisualReview = visualReviewRef.current
    const currentGeneration = lastGeneratedSourceRef.current
    const currentPath = filePathRef.current
    const currentStem = currentPath
      ? (currentPath.split(/[\\/]/).pop() || '未命名图').replace(/\.svg$/i, '')
      : '未命名图'
    const persistedEdits = currentIntent.edits.map((edit) => edit.objectIds.length > 240
      ? {
          ...edit,
          before: undefined,
          after: undefined,
          beforeBounds: undefined,
          afterBounds: undefined,
          meta: { ...edit.meta, bulkCompressed: true, bulkObjectCount: edit.objectIds.length },
        }
      : edit)
    const saved = await window.vib.saveJson({
      content: JSON.stringify({
        ...currentIntent,
        edits: persistedEdits,
        objects: currentObjects,
        conversation: {
          version: 1,
          messages: currentMessages.slice(-300),
          updatedAt: new Date().toISOString(),
        },
        workspace: {
          reference: currentReference
            ? {
                name: currentReference.name,
                observation: currentReference.observation,
                styleCapsule: currentReference.styleCapsule,
                provider: currentReference.provider,
                model: currentReference.model,
                mode: currentReferenceMode,
                deterministicStyleFacts: currentReference.deterministicStyleFacts,
              }
            : undefined,
          visualReview: currentVisualReview || undefined,
          generation: currentGeneration
            ? {
                type: 'generate-figure',
                backend: currentGeneration.backend,
                code: currentGeneration.code,
                filename: currentGeneration.filename,
                title: currentGeneration.title,
                dataLineage: currentGeneration.dataLineage,
                semanticContract: currentGeneration.semanticContract,
                figureSpec: currentGeneration.figureSpec,
                intentResolution: currentGeneration.intentResolution,
                emitterId: currentGeneration.emitterId,
              }
            : undefined,
        } satisfies PersistedProjectWorkspace,
      }, null, 2),
      defaultPath: `${currentStem}_项目.vib-project.json`,
      title: '保存项目',
      buttonLabel: '保存项目',
    })
    if (saved) {
      notify(`项目已保存：${saved}`)
      void learnPreferencesFromCurrentWork(currentObjects)
      return true
    }
    return false
  }

  async function openIntent() {
    if (!window.vib) return false
    const result = await window.vib.openJson({ title: '打开 Visual Intent Bridge 项目', buttonLabel: '打开项目' })
    if (!result) return false
    const parsed = JSON.parse(result.content) as VisualIntentDocument & {
      conversation?: { version?: number; messages?: Message[]; updatedAt?: string }
      workspace?: PersistedProjectWorkspace
    }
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
      if (!window.confirm(`${lines.join('\n')}\n\n仍然要把这个项目强行对应到当前图吗？`)) return false
    }
    const nextIntent: VisualIntentDocument = {
      ...loaded,
      source: { kind: 'svg', filePath, importedAt: new Date().toISOString() },
      objects: applied.objects,
    }
    intentRef.current = nextIntent
    setIntent(nextIntent)
    preferenceScannedEditIdsRef.current = new Set(loaded.edits.map((edit) => edit.id))
    if (parsed.conversation?.messages?.length) {
      const restoredMessages = parsed.conversation.messages.slice(-300)
      messagesRef.current = restoredMessages
      setMessages(restoredMessages)
    }
    const savedReference = parsed.workspace?.reference
    const restoredReference = savedReference
      ? {
          filePath: '',
          name: savedReference.name || '项目参考图',
          observation: savedReference.observation,
          styleCapsule: savedReference.styleCapsule,
          provider: savedReference.provider,
          model: savedReference.model,
          deterministicStyleFacts: savedReference.deterministicStyleFacts,
        }
      : null
    referenceImageRef.current = restoredReference
    setReferenceImage(restoredReference)
    const restoredReferenceMode = savedReference?.mode || 'style'
    referenceModeRef.current = restoredReferenceMode
    setReferenceMode(restoredReferenceMode)
    const restoredReview = crossFigure ? null : parsed.workspace?.visualReview || null
    visualReviewRef.current = restoredReview
    setVisualReview(restoredReview)
    const savedGeneration = parsed.workspace?.generation
    const restoredGeneration = !crossFigure && savedGeneration
      ? {
          ...savedGeneration,
          outputPath: filePath || '',
          scriptPath: '',
        }
      : null
    lastGeneratedSourceRef.current = restoredGeneration
    setLastGeneratedSource(restoredGeneration)
    await issueCommandAndWait({ type: 'apply-intent', objects: crossFigure ? applied.objects : loaded.objects })
    notify(`项目已打开：匹配 ${applied.report.matched} 个对象，重建 ${applied.report.groupsRebuilt} 组`)
    return true
  }

  async function replayWithR() {
    if (!window.vib) return
    flushCanvasState()
    const currentPath = filePathRef.current
    if (!currentPath) {
      setMessages((current) => [...current, { role: 'assistant', content: '请先打开本地 SVG，再执行 R replay。内置演示图没有源文件路径。' }])
      return
    }
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const result = await window.vib.replayR({ sourceSvgPath: currentPath, intent: { ...intentRef.current, objects: currentObjects } })
    const status = result.code === 0 ? 'R replay 完成' : 'R replay 失败'
    if (result.code === 0) notify(`R 已重新出图：${result.outputPath}`)
    setMessages((current) => [...current, {
      role: 'assistant',
      content: `${status}\nsource: ${result.sourcePath}\nintent: ${result.intentPath}\noutput: ${result.outputPath}\n${result.stderr || result.stdout}`,
    }])
  }

  async function learnPreferencesFromCurrentWork(currentObjects: IntentObject[]) {
    const currentIntent = intentRef.current
    if (!window.vib?.chatAI || !currentIntent.edits.length) return
    const newEdits = currentIntent.edits.filter((edit) => !preferenceScannedEditIdsRef.current.has(edit.id))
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
    const editSummary = newEdits.map((edit) => ({
      id: edit.id,
      action: edit.action,
      objectCount: edit.objectIds.length,
      objectIdsSample: edit.objectIds.slice(0, 12),
      meta: edit.meta,
    }))
    const changedSummary = changed.length <= 40
      ? changed
      : {
          compacted: true,
          count: changed.length,
          byRole: Object.fromEntries(Array.from(new Set(changed.map((object) => object.role || 'other'))).map((role) => [role, changed.filter((object) => (object.role || 'other') === role).length])),
          samples: changed.slice(0, 20),
        }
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
            { role: 'user', content: `本次新增修改记录摘要：${JSON.stringify(editSummary)}\n涉及对象最终状态摘要：${JSON.stringify(changedSummary)}` },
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
    setPendingPreferenceRules(candidates)
    setPreferencesOpen(true)
    setAiOpen(true)
  }

  async function saveTemplate() {
    if (!window.vib) return false
    flushCanvasState()
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const currentIntent = intentRef.current
    const currentPath = filePathRef.current
    const currentStem = currentPath
      ? (currentPath.split(/[\\/]/).pop() || '未命名图').replace(/\.svg$/i, '')
      : '未命名图'
    const name = `${currentStem}_版式`
    const template = createTemplate(name, { ...currentIntent, preferences: savedPreferences, objects: currentObjects }, currentObjects)
    const saved = await window.vib.saveJson({
      content: JSON.stringify(template, null, 2),
      defaultPath: `${name}.vib-template.json`,
      title: '保存版式模板（可在保存窗口里改文件名）',
      buttonLabel: '保存版式',
    })
    if (saved) {
      notify(`版式模板已保存：${saved}`)
      void learnPreferencesFromCurrentWork(currentObjects)
      return true
    }
    return false
  }

  async function openTemplate() {
    if (!window.vib) return false
    flushCanvasState()
    const result = await window.vib.openJson({ title: '选择一个版式模板', buttonLabel: '套用这个版式' })
    if (!result) return false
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
    if (!window.confirm(`${lines.join('\n')}\n\n确认只套用位置、大小、组合和层级关系，不替换当前图的数据、颜色和文字内容？`)) return false
    await issueCommandAndWait({ type: 'apply-intent', objects: applied.objects })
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
    return true
  }

  function applyTextToExportNode(node: Element, object: IntentObject) {
    if (!object.textEdited || object.textMode !== 'text') return
    const target = node.matches('text')
      ? node
      : (() => {
          const textNodes = Array.from(node.querySelectorAll('text'))
          return textNodes.length === 1 ? textNodes[0] : null
        })()
    if (target) target.textContent = object.textContent || ''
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
    const useHref = (item: Element) => item.getAttribute('href') || item.getAttribute('xlink:href') || item.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ''
    const glyphUses = useNodes.filter((item) => /^#glyph-/i.test(useHref(item)))
    const markerUses = useNodes.filter((item) => !/^#glyph-/i.test(useHref(item)))
    textNodes.forEach((item) => {
      if (style.fontFamily) item.style.fontFamily = style.fontFamily
      if (style.fontSize) item.style.fontSize = `${style.fontSize}px`
      if (style.textColor) item.style.fill = style.textColor
    })
    if (!textNodes.length && glyphUses.length === useNodes.length && glyphUses.length && style.textColor) {
      ;(node as SVGElement).style.fill = style.textColor
    }
    markerUses.forEach((item) => {
      if (style.fill) item.style.fill = style.fill
      if (style.stroke) item.style.stroke = style.stroke
      if (style.strokeWidth !== undefined) item.style.strokeWidth = String(style.strokeWidth)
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

  function createSyntheticExportNode(doc: Document, object: IntentObject) {
    const spec = object.synthetic
    if (!spec) return null
    let node: SVGElement
    if (spec.kind === 'text') {
      const text = doc.createElementNS('http://www.w3.org/2000/svg', 'text')
      text.setAttribute('x', String(spec.x))
      text.setAttribute('y', String(spec.y))
      text.textContent = object.textContent || spec.text || '文本'
      node = text
    } else if (spec.kind === 'rect' || spec.kind === 'round-rect') {
      const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect')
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
      node = rect
    } else if (spec.kind === 'ellipse') {
      const ellipse = doc.createElementNS('http://www.w3.org/2000/svg', 'ellipse')
      const width = spec.width || 120
      const height = spec.height || 70
      ellipse.setAttribute('cx', String(spec.x + width / 2))
      ellipse.setAttribute('cy', String(spec.y + height / 2))
      ellipse.setAttribute('rx', String(width / 2))
      ellipse.setAttribute('ry', String(height / 2))
      node = ellipse
    } else if (spec.kind === 'triangle' || spec.kind === 'diamond') {
      const polygon = doc.createElementNS('http://www.w3.org/2000/svg', 'polygon')
      const width = spec.width || 120
      const height = spec.height || 70
      polygon.setAttribute('points', spec.kind === 'triangle'
        ? `${spec.x + width / 2},${spec.y} ${spec.x + width},${spec.y + height} ${spec.x},${spec.y + height}`
        : `${spec.x + width / 2},${spec.y} ${spec.x + width},${spec.y + height / 2} ${spec.x + width / 2},${spec.y + height} ${spec.x},${spec.y + height / 2}`)
      node = polygon
    } else if (spec.kind === 'arrow') {
      const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path')
      const x2 = spec.x + (spec.width || 140)
      const y2 = spec.y + (spec.height || 0)
      const angle = Math.atan2(y2 - spec.y, x2 - spec.x)
      const head = Math.max(8, Math.min(18, Math.hypot(x2 - spec.x, y2 - spec.y) * 0.12))
      const leftX = x2 - head * Math.cos(angle - Math.PI / 6)
      const leftY = y2 - head * Math.sin(angle - Math.PI / 6)
      const rightX = x2 - head * Math.cos(angle + Math.PI / 6)
      const rightY = y2 - head * Math.sin(angle + Math.PI / 6)
      path.setAttribute('d', `M ${spec.x} ${spec.y} L ${x2} ${y2} M ${x2} ${y2} L ${leftX} ${leftY} M ${x2} ${y2} L ${rightX} ${rightY}`)
      node = path
    } else {
      const line = doc.createElementNS('http://www.w3.org/2000/svg', 'line')
      line.setAttribute('x1', String(spec.x))
      line.setAttribute('y1', String(spec.y))
      line.setAttribute('x2', String(spec.x + (spec.width || 140)))
      line.setAttribute('y2', String(spec.y + (spec.height || 0)))
      node = line
    }
    if (!['text', 'line', 'arrow'].includes(spec.kind)) {
      const group = doc.createElementNS('http://www.w3.org/2000/svg', 'g')
      group.setAttribute('data-vib-shape-with-text', 'true')
      group.appendChild(node)
      const text = doc.createElementNS('http://www.w3.org/2000/svg', 'text')
      const width = spec.width || 120
      const height = spec.height || 70
      text.setAttribute('x', String(spec.x + width / 2))
      text.setAttribute('y', String(spec.y + height / 2))
      text.setAttribute('text-anchor', 'middle')
      text.setAttribute('dominant-baseline', 'middle')
      text.setAttribute('data-vib-shape-text', 'true')
      text.textContent = object.textContent || spec.text || ''
      group.appendChild(text)
      return group
    }
    return node
  }

  function buildCurrentSvgMarkup() {
    flushCanvasState()
    const currentObjects = objectsRef.current.length ? objectsRef.current : objects
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
    const root = doc.documentElement
    const editable = collectEditableSvgNodes(root)
    const multiplyMatrix = (left: Matrix6, right: Matrix6): Matrix6 => {
      const next = new DOMMatrix([left.a, left.b, left.c, left.d, left.e, left.f]).multiply(new DOMMatrix([right.a, right.b, right.c, right.d, right.e, right.f]))
      return { a: next.a, b: next.b, c: next.c, d: next.d, e: next.e, f: next.f }
    }
    currentObjects.forEach((object, i) => {
      if (object.synthetic) {
        const node = createSyntheticExportNode(doc, object)
        if (!node) return
        const wrapper = doc.createElementNS('http://www.w3.org/2000/svg', 'g')
        wrapper.setAttribute('data-vib-user-object', object.id)
        wrapper.setAttribute('transform', matrixToString(object.matrix))
        if (object.hidden) wrapper.setAttribute('display', 'none')
        applyTextToExportNode(node, object)
        applyStyleToExportNode(node, object.style)
        wrapper.appendChild(node)
        root.appendChild(wrapper)
        return
      }
      if (object.sourceIndices?.length) {
        object.sourceIndices.forEach((sourceIndex) => {
          const member = editable[sourceIndex]?.node
          if (!member) return
          const override = object.memberOverrides?.[String(sourceIndex)]
          const effectiveMatrix = override?.matrix ? multiplyMatrix(object.matrix, override.matrix) : object.matrix
          const effectiveStyle: ObjectStyle = { ...(object.style || {}) }
          override?.styleReset?.forEach((key) => delete effectiveStyle[key])
          if (override?.style) Object.assign(effectiveStyle, override.style)
          const moved = effectiveMatrix.a !== 1 || effectiveMatrix.b !== 0 || effectiveMatrix.c !== 0 || effectiveMatrix.d !== 1 || effectiveMatrix.e !== 0 || effectiveMatrix.f !== 0
          if (override?.geometry && override.bounds) {
            applyGeometryToExportNode(member, { ...object, geometry: override.geometry, bounds: override.bounds })
          }
          applyStyleToExportNode(member, Object.keys(effectiveStyle).length ? effectiveStyle : undefined)
          if (object.hidden || override?.hidden) member.setAttribute('display', 'none')
          if (moved) {
            const original = member.getAttribute('transform') || ''
            member.setAttribute('transform', `${original ? `${original} ` : ''}${matrixToString(effectiveMatrix)}`)
          }
        })
        return
      }
      const node = object.sourcePath?.length
        ? nodeAtSourcePath(root, object.sourcePath)
        : editable[object.sourceIndex]?.node || editable[i]?.node
      if (!object) return
      if (!node) return
      const wrapper = doc.createElementNS('http://www.w3.org/2000/svg', 'g')
      wrapper.setAttribute('transform', matrixToString(object.matrix))
      if (object.hidden) wrapper.setAttribute('display', 'none')
      applyGeometryToExportNode(node, object)
      applyTextToExportNode(node, object)
      applyStyleToExportNode(node, object.style)
      node.replaceWith(wrapper)
      wrapper.appendChild(node)
    })
    return new XMLSerializer().serializeToString(root)
  }

  async function exportSvg() {
    if (!window.vib) return false
    const saved = await window.vib.saveSvg({ content: buildCurrentSvgMarkup(), defaultPath: `${fileStem}_编辑版.svg` })
    if (saved) {
      notify(`已导出：${saved}`)
      return true
    }
    return false
  }

  function sanitizeUnverifiedExecutionClaims(text: string) {
    if (!text) return ''
    return text
      .split(/\r?\n/)
      .filter((line) => !/^\s*(SVG|脚本|元数据|数据副本|分析产物副本)\s*[：:]/i.test(line))
      .join('\n')
      .replace(/图(?:已经|已)生成并加载到右侧画布[。！!]?/g, '')
      .replace(/(?:已经|已)生成并加载(?:到)?(?:右侧)?画布[。！!]?/g, '')
      .replace(/(?:已经|已)保存到\s*[A-Za-z]:\\[^\n]+/g, '')
      .trim()
  }

  function parseAiProposal(content: string, targetIds: string[], dataColumns: string[] | undefined = dataTable?.columns): AiProposal | null {
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)
    let candidate = fenced?.[1]?.trim() || content.trim()
    if (!candidate.startsWith('{')) {
      const first = candidate.indexOf('{')
      const last = candidate.lastIndexOf('}')
      if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
    }
    const parseCandidate = (value: string) => JSON.parse(value) as { summary?: string; reply?: string; actions?: unknown[] }
    let parsed: { summary?: string; reply?: string; actions?: unknown[] }
    try {
      parsed = parseCandidate(candidate)
    } catch {
      // Some chat providers occasionally escape Markdown punctuation inside otherwise-valid JSON
      // (for example `load\_iris` or `1\.`). Repair only those presentation escapes;
      // do not touch real JSON escapes such as \\n, \\t, \\uXXXX or escaped backslashes.
      const repaired = candidate.replace(/\\([_*\.\-])/g, '$1')
      try {
        parsed = parseCandidate(repaired)
      } catch {
        return null
      }
    }
    try {
      const actions: AiProposal['actions'] = []
      const validObjectIds = new Set(objectsRef.current.map((object) => object.id))
      const pushCanvas = (next: AiCanvasAction, rawTargets: unknown) => {
        const actionTargets = Array.isArray(rawTargets)
          ? rawTargets.map((id) => String(id || '')).filter((id) => validObjectIds.has(id)).slice(0, 160)
          : []
        actions.push(actionTargets.length ? { ...next, targetIds: actionTargets } : next)
      }
      for (const raw of parsed.actions || []) {
        if (!raw || typeof raw !== 'object') continue
        const action = raw as Record<string, unknown>
        const type = String(action.type || action.op || '')
        if (type === 'move') {
          const dx = Number(action.dx || 0)
          const dy = Number(action.dy || 0)
          if (Number.isFinite(dx) && Number.isFinite(dy)) pushCanvas({ type: 'move', dx, dy }, action.targetIds)
        } else if (type === 'resize') {
          const resize: Extract<AiCanvasAction, { type: 'resize' }> = { type: 'resize' }
          ;(['x', 'y', 'width', 'height'] as const).forEach((key) => {
            if (action[key] === undefined || action[key] === null) return
            const value = Number(action[key])
            if (Number.isFinite(value)) resize[key] = value
          })
          if (typeof action.keepRatio === 'boolean') resize.keepRatio = action.keepRatio
          pushCanvas(resize, action.targetIds)
        } else if (type === 'style' && ((action.patch && typeof action.patch === 'object') || (action.style && typeof action.style === 'object'))) {
          // Some providers naturally call this nested object `style` even when the
          // action contract names it `patch`. Accept both at the parser boundary,
          // then normalize to the internal `patch` shape so a valid prepared
          // action is not silently dropped.
          const rawPatch = (action.patch || action.style) as Record<string, unknown>
          const patch: { [K in keyof ObjectStyle]?: ObjectStyle[K] | null } = {}
          if (typeof rawPatch.fontFamily === 'string') patch.fontFamily = rawPatch.fontFamily
          if (Number.isFinite(Number(rawPatch.fontSize))) patch.fontSize = Number(rawPatch.fontSize)
          if (typeof rawPatch.textColor === 'string') patch.textColor = rawPatch.textColor
          if (typeof rawPatch.fill === 'string') patch.fill = rawPatch.fill
          if (typeof rawPatch.stroke === 'string') patch.stroke = rawPatch.stroke
          if (Number.isFinite(Number(rawPatch.strokeWidth))) patch.strokeWidth = Number(rawPatch.strokeWidth)
          pushCanvas({ type: 'style', patch }, action.targetIds)
        } else if (type === 'shape' && String(action.shape || '') === 'circle') {
          pushCanvas({ type: 'shape', shape: 'circle' }, action.targetIds)
        } else if (type === 'add-text' && typeof action.text === 'string' && action.text.trim()) {
          const next: Extract<AiCanvasAction, { type: 'add-text' }> = { type: 'add-text', text: action.text.trim() }
          if (Number.isFinite(Number(action.x))) next.x = Number(action.x)
          if (Number.isFinite(Number(action.y))) next.y = Number(action.y)
          if (Number.isFinite(Number(action.fontSize))) next.fontSize = Number(action.fontSize)
          pushCanvas(next, action.targetIds)
        } else if (type === 'set-text' && typeof action.text === 'string') {
          pushCanvas({ type: 'set-text', text: action.text }, action.targetIds)
        } else if (type === 'add-shape' && ['rect', 'round-rect', 'ellipse', 'triangle', 'diamond', 'line', 'arrow'].includes(String(action.shape || ''))) {
          const next: Extract<AiCanvasAction, { type: 'add-shape' }> = { type: 'add-shape', shape: String(action.shape) as 'rect' | 'round-rect' | 'ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow' }
          ;(['x', 'y', 'width', 'height'] as const).forEach((key) => {
            if (Number.isFinite(Number(action[key]))) next[key] = Number(action[key])
          })
          if (typeof action.text === 'string' && action.text.trim()) next.text = action.text.trim()
          if (Number.isFinite(Number(action.fontSize))) next.fontSize = Number(action.fontSize)
          pushCanvas(next, action.targetIds)
        } else if (['group', 'ungroup', 'split-series', 'hide', 'show', 'lock', 'unlock', 'undo', 'redo', 'duplicate'].includes(type)) {
          pushCanvas({ type: type as 'group' | 'ungroup' | 'split-series' | 'hide' | 'show' | 'lock' | 'unlock' | 'undo' | 'redo' | 'duplicate' }, action.targetIds)
        } else if (type === 'align' && ['left', 'right', 'top', 'bottom', 'cx', 'cy'].includes(String(action.kind || ''))) {
          pushCanvas({ type: 'align', kind: String(action.kind) as 'left' | 'right' | 'top' | 'bottom' | 'cx' | 'cy' }, action.targetIds)
        } else if (type === 'distribute' && ['horizontal', 'vertical'].includes(String(action.axis || ''))) {
          pushCanvas({ type: 'distribute', axis: String(action.axis) as 'horizontal' | 'vertical' }, action.targetIds)
        } else if (type === 'z-order' && ['forward', 'backward', 'front', 'back'].includes(String(action.kind || ''))) {
          pushCanvas({ type: 'z-order', kind: String(action.kind) as 'forward' | 'backward' | 'front' | 'back' }, action.targetIds)
        } else if (type === 'replay-r') {
          actions.push({ type: 'replay-r' })
        } else if (type === 'transform-data') {
          const backend = String(action.backend || '').toLowerCase()
          const code = typeof action.code === 'string' ? action.code : ''
          const outputFormat = String(action.outputFormat || '').toLowerCase()
          if ((backend === 'r' || backend === 'python') && code.trim()) {
            actions.push({
              type: 'transform-data',
              backend,
              code,
              dataMode: String(action.dataMode || '').toLowerCase() === 'synthetic' ? 'synthetic' : 'attached',
              filename: typeof action.filename === 'string' ? action.filename : undefined,
              title: typeof action.title === 'string' ? action.title : undefined,
              outputFormat: outputFormat === 'csv' || outputFormat === 'xlsx' ? outputFormat : undefined,
              outputSheet: typeof action.outputSheet === 'string' ? action.outputSheet : undefined,
            })
          }
        } else if (type === 'run-analysis') {
          const normalized = normalizeAnalysisAction({ action, dataColumns })
          if (normalized) actions.push(normalized)
        } else if (type === 'generate-figure') {
          const backend = String(action.backend || '').toLowerCase()
          const code = typeof action.code === 'string' ? action.code : ''
          if ((backend === 'r' || backend === 'python') && code.trim()) {
            const dataLineage = dataColumns ? sanitizeDataLineage(action.dataLineage, dataColumns) : undefined
            actions.push({
              type: 'generate-figure',
              backend,
              code,
              filename: typeof action.filename === 'string' ? action.filename : undefined,
              title: typeof action.title === 'string' ? action.title : undefined,
              dataLineage,
            })
          }
        } else if (['save-project', 'save-template', 'open-project', 'apply-template', 'open-svg', 'attach-data', 'attach-reference', 'visual-review', 'export-svg'].includes(type)) {
          actions.push({ type: type as AiAppAction['type'] })
        }
      }
      const summary = sanitizeUnverifiedExecutionClaims(parsed.reply || parsed.summary || '')
      if (!summary && !actions.length) return null
      return { summary: summary || 'AI 已生成可执行方案。', actions, targetIds }
    } catch {
      return null
    }
  }

  function extractVisibleReplyFromMalformedAiJson(content: string) {
    if (!/[{[]/.test(content) || !/"(?:reply|actions)"\s*:/.test(content)) return null
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const candidate = (fenced?.[1] || content).replace(/\\([_*\.\-])/g, '$1')
    const match = candidate.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/)
    if (!match) return null
    try {
      return sanitizeUnverifiedExecutionClaims(JSON.parse(`"${match[1]}"`) as string)
    } catch {
      return sanitizeUnverifiedExecutionClaims(match[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'))
    }
  }

  function isCanvasAction(action: AiProposal['actions'][number]): action is AiCanvasAction {
    return isCanvasActionType(action.type)
  }

  function isGenerationIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    if (/(不要|别|先不|先别|暂不|暂时不|无需|不需要)(立刻|马上|现在)?(重新)?(生成|绘制|画|创建|做)/.test(compact)) return false
    if (/(只|仅)(分析|总结|解释|建议|讨论|检查)/.test(compact) && !/(然后|之后|再)(生成|绘制|画|创建|做)/.test(compact)) return false
    return /(生成|绘制|画|创建|做)(一张|一个|个|张)?[^，。！？\n]{0,18}(图|plot|chart|dendrogram|heatmap)/i.test(compact)
      || /(再来一张|另做一张|另画一张|重新生成|重新画|新图)/.test(compact)
  }

  function isGenerationFollowup(text: string, previousUserText: string) {
    if (!isGenerationIntent(previousUserText)) return false
    const compact = text.replace(/\s+/g, '')
    return /(你自己|自己预设|预设|示例|模拟|合成|默认|随便|按你说的|你决定|就这样|可以|行)/.test(compact)
  }

  function isAnalysisResultFigureIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(据此出图|根据刚才.*结果.*(出图|画图|可视化)|刚才.*(回归|分析).*结果.*(图|可视化)|回归结果图|系数图|系数趋势图|年份系数趋势图|可视化刚才)/.test(compact)
      || /(按|照|就按|就照).{0,8}(刚才|上一个|那个).{0,12}(图|画|可视化)/.test(compact)
  }

  function isYearCoefficientTrendIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(年份|年度|year).{0,10}(固定效应|系数).{0,12}(趋势|图|可视化)|(?:趋势|图|可视化).{0,12}(年份|年度|year).{0,10}(固定效应|系数)/i.test(compact)
  }

  function generationReadsAnalysisArtifacts(action: AiFigureAction | undefined) {
    if (!action) return false
    const code = action.code || ''
    return /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(code) && !/VIB_DATA_PATH/.test(code)
  }

  function generationReadsCurrentData(action: AiFigureAction | undefined) {
    return Boolean(action && /VIB_DATA_PATH/.test(action.code || ''))
  }

  function syntheticTransformContractIssue(action: AiDataTransformAction) {
    if (action.dataMode !== 'synthetic') return ''
    const code = action.code || ''
    if (/VIB_DATA_PATH/.test(code)) return '模拟数据代码不能读取 VIB_DATA_PATH'
    if (!/VIB_OUTPUT_DATA_PATH/.test(code)) return '模拟数据代码必须把结果写入 VIB_OUTPUT_DATA_PATH'
    return ''
  }

  function generationConsumesTransformOutput(action: AiFigureAction | undefined, transform: AiDataTransformAction | undefined, semantic: FigureSemanticContract) {
    if (!action || !transform || !generationReadsCurrentData(action)) return false
    const format = String(transform.outputFormat || transform.filename?.split('.').pop() || 'csv').toLowerCase()
    return validateFigureCodeContract({
      backend: action.backend,
      code: action.code || '',
      inputFormat: format,
      semantic,
      requireDataRead: true,
    }).ok
  }

  function isNonDestructiveEditIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(优化|美化|继续调整|继续改|改进|润色)/.test(compact)
      && !/(重新生成|重新画|从头|新图|另做一张|另画一张)/.test(compact)
  }

  function isExecutionContinuation(text: string) {
    const compact = text.replace(/[\s，。！？!?.]/g, '').toLowerCase()
    return /^(来吧|继续|继续吧|执行|执行吧|生成|生成吧|生成啊|做吧|开始吧|开始|跑吧|出图吧|可以|可以的|好|好的|行|行吧|嗯|确认|就这样|搞吧|go|ok|okay)$/.test(compact)
  }

  function shouldUseIntentRouter(text: string, signals: { generation: boolean; analysis: boolean; transform: boolean; synthetic: boolean; analysisFigure: boolean }) {
    if (signals.generation || signals.analysis || signals.transform || signals.synthetic || signals.analysisFigure) return false
    const compact = text.replace(/\s+/g, '')
    if (/^(为什么|怎么|如何|什么是|解释|说明|能不能|可不可以|是否|请问)/.test(compact)) return false
    const ambiguousAction = /(你看着|看着弄|你来弄|帮我弄|处理一下|搞一下|整一下|弄一下|继续弄|接着弄|继续搞|按刚才|照刚才|跟刚才|就那个|这个|那个|按这个|照这个|你决定|随便你|你自己来|继续吧|接着吧|再来|来一个|来一下)/.test(compact)
    const shortContextual = compact.length <= 18 && /(继续|接着|这个|那个|刚才|还是|再|来|弄|搞|处理|优化|看看)/.test(compact)
    return ambiguousAction || shortContextual
  }

  function parseIntentRoute(content: string): AiIntentRoute | null {
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const raw = (fenced?.[1] || content).trim()
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const intent = String(parsed.intent || '') as AiIntentRoute['intent']
      if (!['chat', 'edit_current', 'generate_new', 'figure_from_analysis', 'analysis', 'data_transform', 'synthetic_data', 'app_action', 'unknown'].includes(intent)) return null
      const confidence = Math.max(0, Math.min(1, Number(parsed.confidence)))
      if (!Number.isFinite(confidence)) return null
      return {
        intent,
        confidence,
        reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 240) : undefined,
        useRecentAnalysis: Boolean(parsed.useRecentAnalysis),
        useCurrentData: Boolean(parsed.useCurrentData),
        preserveCanvas: Boolean(parsed.preserveCanvas),
      }
    } catch {
      return null
    }
  }

  async function planUserRequest(userText: string, recentUserTexts: string[], consumedAppActions: AiAppAction['type'][] = []): Promise<AiTaskPlan | null> {
    if (!window.vib?.chatAI) return null
    try {
      const response = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        jsonSchema: taskPlanJsonSchema,
        jsonSchemaName: 'vib_task_plan',
        thinking: 'disabled',
        maxTokens: 760,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你是 Visual Intent Bridge 的 Planner，只负责理解用户自然语言并输出任务计划，没有执行权、不要写 R/Python/Stata/SVG 代码。只返回合法 JSON：{"intent":"chat|edit_current|generate_new|figure_from_analysis|analysis|data_transform|synthetic_data|app_action|unknown","confidence":0到1,"goal":"一句话目标","steps":[{"type":"chat|edit-current|generate-new|figure-from-analysis|run-analysis|transform-data|synthetic-data|app-action","appAction":"save-project|save-template|open-project|apply-template|open-svg|attach-data|attach-reference|visual-review|export-svg 可选","source":"current-canvas|current-data|latest-analysis|synthetic|none","note":"简短说明","confirmBefore":true|false}],"constraints":{"reestimate":"allow|forbid|require","preserveCanvas":true|false,"mutateOriginalData":false,"useRecentAnalysis":true|false,"useCurrentData":true|false,"requireConfirmation":true|false},"clarification":"只有确实无法安全确定指代时才填写"}。你要像正常人一样理解否定、反悔、顺序、指代和上下文。重要：1) constraints.reestimate 只描述“统计模型是否重新估计”，不能拿来表示“图不要动”。只有“别/不要/不用/无需重跑模型/回归/分析、不要重新估计”这类统计否定才设 reestimate="forbid"；“不要改图/图不要动/保留当前图或新图”只影响 preserveCanvas，reestimate 保持 allow。若 steps 中明确包含 run-analysis，则 reestimate 不能是 forbid；普通首次分析/描述统计用 allow，只有“重新估计/再跑一次/重跑”才用 require。“重新估计后再画”必须 steps=[run-analysis,figure-from-analysis] 且 reestimate="require"；“直接拿刚才结果画”只允许 figure-from-analysis 且 reestimate="forbid"。2) “不要重新画/保留当前图/就在这张上改”是 edit-current 且 preserveCanvas=true；“另画一张/重新做一张且保留当前图”是 generate-new。3) “换一份数据/换个表/换表/换份表/重新选 CSV 或 Excel”都必须先列 app-action + attach-data；“换参考图/重新选参考图”必须 app-action + attach-reference。它们不是 synthetic-data/edit-current。若后面还有去重/清洗/相关矩阵/回归，必须保留 attach-data 为第一步，再按顺序列 transform-data/run-analysis。只有明确“模拟/造/合成/自己生成数据”才是 synthetic-data。4) 多步要求必须按用户顺序列出全部 steps，例如“先清洗再回归最后出图”输出 transform-data→run-analysis→figure-from-analysis。5) 否定范围必须严格处理：被“别/不要/不再/先别”否定的动作绝不能成为 step，例如“先导出现在这张，别继续改”只能列 app-action(export-svg)，绝不能因为出现“改”字而列 edit-current；“先保存这个，别做别的”只能 save-project；“图先别动/图先放着/图先留着/图先不管/别画/不要画/不出图”若没有另一处明确的正向出图要求，就绝不能列 figure-from-analysis 或 generate-new。“为什么/怎么看/解释一下/先别动”通常是 chat，不得顺手执行；但如果用户明确说“先告诉我怎么改/先给方案，等我确认/等我说可以再改”，这不是纯聊天，而是对应真实动作 step，并设置 requireConfirmation=true，让执行层准备可执行方案但暂不执行。6) 不要因为当前有最近分析就默认要画图，也不要因为当前有画布就默认要改图。7) 原始用户数据永远 mutateOriginalData=false。8) 如果当前已经挂载了一份数据，用户说“跑个回归/分析一下当前数据”时 source=current-data；即使这份数据最初是模拟生成的，也已经是当前真实工作副本，不要把它误判为本轮需要重新生成 synthetic。只有本轮明确要求“重新造/模拟一份新数据再分析”时 run-analysis 才使用 source=synthetic。低置信度时保守给 unknown/clarification，不要猜。',
          },
          {
            role: 'system',
            content: 'Planner 细化规则：steps 只能列用户本轮肯定要求执行的动作，或用户明确要求先准备、等确认后再执行的动作。若整条计划从第一步开始都必须等用户确认，constraints.requireConfirmation=true；若用户只要求后半段某一步开始等待确认，则 constraints.requireConfirmation=false，并在第一条需要等待的 step 上设置 confirmBefore=true，之前 steps 正常执行。例如“先做描述统计，图先别出，等我说可以再画”应为 run-analysis(confirmBefore=false) → figure-from-analysis(confirmBefore=true)，而不是把描述统计也一起拦住。普通否定句只写 constraints，绝不能把“图先别动”变成 edit-current，也不能把“别跑模型”变成 run-analysis；但“先说怎么改，等我确认再改”要列 edit-current，同时 requireConfirmation=true。reestimate 是统计专用约束：“图不要动/别改图”只能设 preserveCanvas=true，绝不能因此把 reestimate 设为 forbid；若本轮 steps 已含 run-analysis，reestimate 只能是 allow 或 require。没有明确要求画图/可视化时，不要因为最近有分析就擅自追加 figure-from-analysis。特别是“这个图先留着/图先放着/当前图先不动，模型再跑一次”只表示 preserveCanvas=true + run-analysis，不得追加 figure-from-analysis；只有“跑完再画/重新估计后出图”等明确正向出图表达才加入 figure-from-analysis。用户说“先看看数据有没有明显异常/问题/哪里不对，别处理”且没有明确“分析/统计/检验/回归/相关/描述统计”等动作词时，默认 chat：只基于已有字段摘要和预览说明观察，并明确预览局限，不得自动 run-analysis 或 transform-data。用户说“自己造/自己生成/模拟/合成一份数据”时第一步必须 synthetic-data，不能写 transform-data。当前有最近分析时，“另做一张结果图/另外画个结果图”仍然是 figure-from-analysis（source=latest-analysis），只是 preserveCanvas=true，不是脱离分析重新 generate-new。若当前有最近真实分析，用户明确表示“结果还是那个/结果不变/刚才结果/这个结果”并同时表示“不重算/不用再跑/别重新算/模型不动”，随后要求“换个画法/换种可视化/换成柱状图/森林图/另一种结果图”，必须判 figure-from-analysis（source=latest-analysis）且 reestimate="forbid"；此时“换画法”描述的是分析结果的呈现方式，不得因为当前有 Canvas 而判 edit-current。指代修正本身不等于动作请求：若用户只是说“前面那个回归，不是刚才这张图”“不是这个，是前面那个”“我说的是前面的结果”但没有“重跑/解释/画/保存/改”等明确动作动词，只能识别为待澄清指代，返回 unknown + clarification，绝不能擅自追加 run-analysis 或 figure-from-analysis。若一句话只有“按之前的来/前面那个/就那个/前一个那个继续/上一个继续”这类指代，而最近上下文跨越图、数据、分析多个域、没有明确动作对象，应返回 unknown 并给 clarification，不要因为出现“继续”就擅自继承某一个域。“继续/接着/还是刚才的”如果最近一轮只有一个明确的未完成或刚执行动作域，就继承那个动作域；例如刚在保守调整当前图时“继续”=edit-current，刚在重跑分析时“继续”=run-analysis。若当前有画布且最近存在人工修改，用户说“我手动改的别碰/我改过的保留/这些别动，其余你自己收拾或优化”，应判 edit-current 且 preserveCanvas=true；把人工修改视为保护区，不要因为“其余”未逐个点名就退成 chat，也不得重生成整图覆盖人工修改。当前已有画布且用户明确说“另外一个版本/不同风格的版本/再做一个版本”，应高置信度判 generate-new，当前画布足以作为上下文时不要为了“版本要求”额外追问。显式应用操作不能被后半句否定吞掉：例如“先导出现在这张，别继续改”必须 steps=[app-action(export-svg)]；“先保存这个，别做别的”必须 save-project。凡“换个表/换表/换份表/换一份数据/重新选 CSV 或 Excel”都表示先 attach-data；换文件本身绝不是 transform-data。只有后面另有明确正向的“去重/清洗/筛选/标准化/字段变换”等数据处理要求才追加 transform-data；“图先别动/换完先别分析/其他别动”只是约束，绝不能凭这些否定句凭空增加 transform-data。如果后面明确要求相关矩阵/回归/描述统计，则按顺序 attach-data→run-analysis；若明确要求清洗后再分析，才是 attach-data→transform-data→run-analysis。另一个边界：裸的“打开/重新选/换一张 SVG、另一张图文件”默认指当前 Canvas，必须 app-action(open-svg)；只有用户明确说“参考图/参考图片/reference”时才允许 app-action(attach-reference)。数据来源授权边界：当前没有挂数据、最近也没有可直接复用的分析 artifact 时，用户只说“生成/画一个树状图、散点图、柱状图、热图”等明显依赖数据的科研图，但没有提供数据、没有说“用当前图的数据”、也没有明确授权“你自己预设/模拟/示例/随便生成数据”，必须先返回 chat step + clarification 询问“提供数据还是使用预设数据”，不得自行假设示例数据并 generate-new。若上一条最近用户请求正是这种等待数据来源的明确图形生成请求，而本轮用户回答“数据你自己预设/用示例数据/你来模拟/随便生成”，视为对上一条图型的明确继续授权：优先 steps=[synthetic-data,generate-new]，source=synthetic，保持上一条图型，不再重复追问。',
          },
          {
            role: 'user',
            content: `当前用户话：${userText}\n最近用户话（由近到远）：${recentUserTexts.slice(0, 8).join(' | ') || '无'}\n当前状态：有画布=${Boolean(filePathRef.current || filePath)}；有选中对象=${selectedIds.length > 0}；有数据=${Boolean(dataTable)}；数据字段=${dataTable?.columns.slice(0, 20).join(', ') || '无'}；有最近分析=${Boolean(lastAnalysisResult)}；最近分析类型=${lastAnalysisResult?.analysisKind || '无'}；最近分析数据模式=${lastAnalysisResult?.dataMode || '无'}；最近分析合同=${JSON.stringify(lastAnalysisResult?.modelSpec || null)}；有参考图=${Boolean(referenceImage)}。${consumedAppActions.length ? `\n本轮已经真实完成的应用动作：${consumedAppActions.join(', ')}。这是 continuation audit：只规划原始用户请求中尚未完成的剩余动作，禁止重复这些已完成动作；如果原始请求已经全部完成，返回 chat/unknown 且 steps=[]，不要虚构后续步骤。` : ''}`,
          },
        ],
      })
      return parseTaskPlan(response.content || '')
    } catch {
      return null
    }
  }

  function routeFromPlan(plan: AiTaskPlan): AiIntentRoute {
    return {
      intent: plan.intent,
      confidence: plan.confidence,
      reason: plan.goal,
      useRecentAnalysis: plan.constraints.useRecentAnalysis,
      useCurrentData: plan.constraints.useCurrentData,
      preserveCanvas: plan.constraints.preserveCanvas,
    }
  }

  async function routeAmbiguousIntent(userText: string, recentUserTexts: string[]): Promise<AiIntentRoute | null> {
    if (!window.vib?.chatAI) return null
    try {
      const response = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 260,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你只是 Visual Intent Bridge 的意图路由器，没有执行权，也不要写代码。根据当前一句自然语言和少量上下文，只判断用户下一步最可能要做什么。只返回合法 JSON：{"intent":"chat|edit_current|generate_new|figure_from_analysis|analysis|data_transform|synthetic_data|app_action|unknown","confidence":0到1,"reason":"不超过40字","useRecentAnalysis":true|false,"useCurrentData":true|false,"preserveCanvas":true|false}。edit_current 只表示修改 SVG 画布对象，不包括清洗数据；generate_new=新生成一张图；figure_from_analysis=把最近真实分析结果画成图；analysis=统计分析/回归；data_transform=清洗、筛选、变换当前数据；synthetic_data=明确要求新造/模拟/合成一份数据；app_action=打开/保存/导出/挂载/更换本地数据文件或参考图等应用操作；chat=只回答问题。必须结合上一轮语义理解指代。特别规则：如果最近在讨论当前图，用户说“你看着弄一下/顺眼一点/再调一下/继续刚才的”，优先 edit_current 并 preserveCanvas=true；如果上下文明确在讨论数据，用户说“整理一下/弄干净点/清一下/处理缺失或重复”，必须判 data_transform，不得判 edit_current；“换一份数据/重新选数据/换个表”表示更换本地数据附件，判 app_action，只有明确说“模拟/造/合成/你自己生成”才判 synthetic_data；“换参考图/把参考图换掉/重新选参考图”一律判 app_action，不得判 edit_current；如果最近有真实分析，用户说“按刚才那个来个图/把这个结果画出来/换成图看”，判 figure_from_analysis；如果说“再跑一遍/重跑/重新估计/再算一次”，判 analysis，绝不能因为最近有分析就判成 figure_from_analysis；“为什么/怎么看/什么意思/解释一下”这类解释性提问判 chat。不要因为当前有图就默认 edit_current，也不要因为当前有分析就默认 figure_from_analysis。确实无法判断再返回 unknown。',
          },
          {
            role: 'user',
            content: `当前用户话：${userText}\n最近用户话：${recentUserTexts.slice(0, 5).reverse().join(' | ') || '无'}\n当前状态：有画布=${Boolean(filePath)}；有选中对象=${selectedIds.length > 0}；有数据=${Boolean(dataTable)}；有最近分析=${Boolean(lastAnalysisResult)}；有参考图=${Boolean(referenceImage)}。`,
          },
        ],
      })
      return parseIntentRoute(response.content || '')
    } catch {
      return null
    }
  }

  function isDirectCanvasExecutionIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(改|调整|移动|挪|放大|缩小|隐藏|删除|去掉|显示|锁定|解锁|对齐|等距|置顶|置底|上一层|下一层|拆开|拆系列|组合|解组|复制|副本|duplicate|添加|插入|加一个|加个|优化|美化|润色|改进|变成|改成|撤销|undo|重做|redo)/i.test(compact)
  }

  function shouldAutoExecuteProposal(proposal: AiProposal, text: string, generationAuthorized: boolean, analysisAuthorized = false, canvasAuthorized = false, dataAuthorized = false, appAuthorized = false) {
    if (!proposal.actions.length) return false
    const hasGeneration = proposal.actions.some((action) => action.type === 'generate-figure')
    if (hasGeneration) return generationAuthorized && Boolean(window.vib?.runGeneratedFigure)
    const nonReplay = proposal.actions.filter((action) => action.type !== 'replay-r')
    if (nonReplay.length && nonReplay.every(isCanvasAction)) return canvasAuthorized || isDirectCanvasExecutionIntent(text)
    if (proposal.actions.every((action) => action.type === 'transform-data')) return dataAuthorized || isDataTransformIntent(text) || isSyntheticDataGenerationIntent(text)
    if (proposal.actions.every((action) => action.type === 'run-analysis')) return analysisAuthorized || isAnalysisIntent(text)
    if (proposal.actions.every((action) => action.type === 'transform-data' || action.type === 'run-analysis')) return dataAuthorized || analysisAuthorized || isDataTransformIntent(text) || isSyntheticDataGenerationIntent(text) || isAnalysisIntent(text)
    if (proposal.actions.every((action) => ['open-svg', 'open-project', 'apply-template', 'attach-data', 'attach-reference', 'visual-review', 'export-svg'].includes(action.type))) {
      return appAuthorized || /(打开|选择|套用|应用|模板|版式|挂|附加|上传|导入|数据|参考图|质检|视觉检查|评审|导出)/.test(text)
    }
    if (proposal.actions.every((action) => action.type === 'save-project' || action.type === 'save-template')) {
      return appAuthorized || /(保存|存一下|存起来|做成模板|保存模板)/.test(text)
    }
    if (proposal.actions.every((action) => action.type === 'replay-r')) {
      return /(R出图|重新出图|正式出图|回源|replay)/i.test(text)
    }
    // Planner plans are often heterogeneous action graphs (for example
    // export-svg -> edit-current, or run-analysis -> figure -> save-project).
    // The old guards above intentionally cover simple single-domain requests;
    // for a mixed graph, authorize every action by its own planner-approved
    // domain instead of forcing the whole proposal back into a confirmation card.
    const graphAuthorized = proposal.actions.length > 1 && proposal.actions.every((action) => {
      if (isCanvasAction(action)) return canvasAuthorized
      if (action.type === 'transform-data') return dataAuthorized
      if (action.type === 'run-analysis') return analysisAuthorized
      if (action.type === 'generate-figure') return generationAuthorized && Boolean(window.vib?.runGeneratedFigure)
      if (['open-svg', 'open-project', 'apply-template', 'attach-data', 'attach-reference', 'visual-review', 'export-svg', 'save-project', 'save-template'].includes(action.type)) return appAuthorized
      if (action.type === 'replay-r') return /(R出图|重新出图|正式出图|回源|replay)/i.test(text)
      return false
    })
    if (graphAuthorized) return true
    return false
  }

  function summaryClaimsExecutionWithoutEvidence(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(我(?:来|会|将)?|现在|马上|接下来|先|正在|这就|立即)(帮你)?(清洗|处理|优化|修改|调整|生成|绘制|重画|质检|检查|保存|打开|挂载|附加|上传|导入|导出|跑回归|回归|汇总|重新生成|执行)/.test(compact)
      || /(已经|已)(开始|清洗|处理|优化|修改|生成|绘制|质检|保存|打开|挂载|附加|上传|导入|导出|执行)/.test(compact)
  }

  function isDataTransformIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(清洗|去重|删除重复|缺失值|填补缺失|字段转换|类型转换|转数值|转日期|合并字段|拆分字段|重命名字段|重命名列|新增列|派生列|过滤|筛选行|排序|标准化字段|去掉.*字|替换.*值)/.test(compact)
      && !/(跑回归|回归分析|统计检验|模型|显著性检验)/.test(compact)
      && !isGenerationIntent(text)
  }

  function isSyntheticDataGenerationIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    if (/(都叫你预设了|已经.*预设|还需要我的数据|不用我的数据)/.test(compact) && !/(生成|创建|造一份|重新预设|重新模拟|重新合成)/.test(compact)) return false
    return /(生成|预设|模拟|合成|造|创建)(一份|一组|两列|几列|一些|点)?[^，。！？\n]{0,24}(数据|样本|面板数据|预测数据)/.test(compact)
      || /(数据|样本)[^，。！？\n]{0,16}(你自己预设|随便你生成|你来模拟|你来合成)/.test(compact)
  }

  function isAnalysisIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(描述统计|汇总统计|相关矩阵|相关分析|OLS|线性回归|(?:跑|做|估计)(?:个|一下|一次|一遍)?回归|回归分析|固定效应|面板回归|聚类稳健|稳健标准误|统计检验|模型估计|回归表|结果表)/i.test(compact)
      && !isGenerationIntent(text)
  }

  function isAnalysisRerunFollowup(text: string, hasRecentAnalysis: boolean) {
    if (!hasRecentAnalysis) return false
    const compact = text.replace(/\s+/g, '')
    if (/(图|画|可视化|出图)/.test(compact)) return false
    return /(再跑(一遍|一次|一下)?|重跑|重新跑|再算(一遍|一次|一下)?|重新算|重新估计|再估(一遍|一次|一下)?|重新回归)/.test(compact)
  }

  function isAnalysisThenFigureIntent(text: string, hasRecentAnalysis: boolean) {
    if (!hasRecentAnalysis) return false
    const compact = text.replace(/\s+/g, '')
    if (/(别|不要|不用|无需|不需要)(再)?(重跑|重新跑|重新估计|再估|重新回归|再算)/.test(compact)) return false
    return /(重新估计|重跑|重新跑|再估|重新回归|再算).{0,18}(后|然后|再).{0,12}(画|出图|可视化)/.test(compact)
      || /(重新估计|重跑|重新跑|再估|重新回归).{0,18}(画|出图|可视化)/.test(compact)
  }

  function isReplaceDataAttachmentIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    if (/(模拟|合成|自己造|造一份|生成一份|预设)/.test(compact)) return false
    return /(换|更换|重新选|重选|另选).{0,8}(数据|数据表|表格|Excel|CSV|xlsx|csv)/i.test(compact)
  }

  function isReplaceReferenceAttachmentIntent(text: string) {
    const compact = text.replace(/\s+/g, '')
    return /(换|更换|重新选|重选|另选).{0,8}(参考图|参考图片|reference)/i.test(compact)
  }

  function stableCoefficientFigureAction(): AiFigureAction {
    const code = `import os\nimport pandas as pd\nimport matplotlib as mpl\nimport matplotlib.pyplot as plt\nmpl.rcParams['svg.fonttype'] = 'none'\ndf = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])\nrequired = {'term','estimate','ci_low','ci_high'}\nif not required.issubset(set(df.columns)):\n    raise ValueError('analysis artifact lacks coefficient columns')\nplot = df[df['term'].astype(str).str.lower() != 'const'].copy()\nif plot.empty:\n    plot = df.copy()\ny = list(range(len(plot)))\nest = plot['estimate'].astype(float).to_numpy()\nlo = plot['ci_low'].astype(float).to_numpy()\nhi = plot['ci_high'].astype(float).to_numpy()\nfig_h = max(3.2, 0.48 * len(plot) + 1.6)\nfig, ax = plt.subplots(figsize=(6.4, fig_h))\nax.errorbar(est, y, xerr=[est-lo, hi-est], fmt='o', capsize=3)\nax.axvline(0, color='0.5', linewidth=1, linestyle='--')\nax.set_yticks(y)\nax.set_yticklabels(plot['term'].astype(str).tolist())\nax.set_xlabel('Estimate')\nax.grid(axis='x', alpha=0.2)\nfig.tight_layout()\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg', bbox_inches='tight')\nplt.close(fig)\n`
    return { type: 'generate-figure', backend: 'python', filename: 'analysis_result.svg', title: '重新估计结果图', code }
  }

  function capabilityBoundaryReply(text: string) {
    if (isAnalysisIntent(text)) {
      return '当前版本已经可以通过本机 R / Python / Stata 执行分析并产出 artifact；但这次模型没有返回 run-analysis 动作，所以 VIB 没有假装已经跑完。请补充因变量、自变量、固定效应/聚类维度等必要口径，或直接让我按当前数据做描述统计/相关矩阵。'
    }
    if (/(质检|视觉检查|视觉评审)/.test(text)) {
      return '当前聊天已经可以直接触发参考图视觉质检，但这次模型没有返回 visual-review 动作，所以 VIB 没有假装执行。你可以直接再说“质检当前图”；如果还没挂参考图，我会先提示你添加参考图。'
    }
    return '这次模型只给了“准备做什么”的计划，却没有返回任何可执行 action，所以 VIB 没有把它当成已经执行。请让我对当前选择做明确修改，或明确说“重新生成一张图”；当前版本不再用空口的“我现在开始”冒充真实操作。'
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

  async function runGenerationWithRepair(
    generation: AiFigureAction,
    dataOverride?: { filePath: string; sheetName?: string },
    analysisOverride?: { artifacts: { name: string; path: string; extension: string; size: number; preview?: string }[]; metaPath: string },
    executionContext?: { runId: string; stepId: string },
  ) {
    if (!window.vib?.runGeneratedFigure) throw new Error('本地绘图接口不可用')
    let runnable = generation
    const packagesReady = await ensurePackagesFor(runnable)
    if (!packagesReady) {
      setAiStage('你选择不安装缺失依赖，AI 正在改写为当前环境可运行的代码…')
      const repair = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 5200,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你负责把科研绘图代码改写成当前环境可以直接运行的版本。用户已经明确选择“不安装缺失包”，因此必须移除这些未安装依赖。只返回合法 JSON：{"reply":"简短说明改写了什么","actions":[{"type":"generate-figure","backend":"r|python","filename":"...svg","code":"改写后的完整代码"}]}。R 输出必须写入 Sys.getenv("VIB_OUTPUT_PATH")；Python 输出必须写入 os.environ["VIB_OUTPUT_PATH"]。如果原代码读取 VIB_ANALYSIS_DIR / VIB_ANALYSIS_TEXT / VIB_ANALYSIS_CSV / VIB_ANALYSIS_JSON，必须保留这一分析产物输入语义。不要添加图内 Figure/图号/总标题，除非用户明确要求。',
          },
          { role: 'user', content: `原始后端：${runnable.backend}\nFigureSpec：${JSON.stringify(runnable.figureSpec || null)}\n原始代码：\n${runnable.code}\n\n请去掉当前未安装的依赖并保持图意不变，同时严格保留 FigureSpec。` },
        ],
      })
      const fixed = parseAiProposal(repair.content, [])
      const fixedGeneration = fixed?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (!fixed || !fixedGeneration) throw new Error('用户拒绝安装依赖后，AI 未能给出可执行的替代代码')
      runnable = { ...fixedGeneration, dataLineage: fixedGeneration.dataLineage || runnable.dataLineage, semanticContract: runnable.semanticContract || fixedGeneration.semanticContract, figureSpec: runnable.figureSpec || fixedGeneration.figureSpec, intentResolution: runnable.intentResolution || fixedGeneration.intentResolution }
      setMessages((current) => [...current, { role: 'assistant', content: fixed.summary }])
    }
    const inputRequirements = captureFigureInputRequirements(runnable.code)
    let repairSummary = ''
    let lastError: unknown = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const preflight = preflightFigureRuntime({ backend: runnable.backend, code: runnable.code, figureSpec: runnable.figureSpec })
        if (preflight.changes.length) {
          runnable = { ...runnable, code: preflight.code }
          repairSummary = [repairSummary, ...preflight.changes].filter(Boolean).join('；')
        }
        if (preflight.issues.length) throw new Error(`FigureSpec 执行合同未通过：${preflight.issues.join('；')}`)
        const resolvedInputs = resolveFigureExecutionBindings({
          code: runnable.code,
          requirements: inputRequirements,
          dataOverride,
          currentData: dataTable?.filePath ? { filePath: dataTable.filePath, sheetName: dataTable.sheetName } : undefined,
          analysisOverride,
          recentAnalysis: lastAnalysisResult ? { artifacts: lastAnalysisResult.artifacts, metaPath: lastAnalysisResult.metaPath } : undefined,
        })
        if (resolvedInputs.issues.length) throw new Error(resolvedInputs.issues.join('；'))
        const result = await window.vib.runGeneratedFigure({
          ...runnable,
          ...resolvedInputs.bindings,
          executionContext,
        })
        if (repairSummary) appendMessage({ role: 'assistant', content: repairSummary })
        return { ...result, generation: { ...runnable, code: result.executedCode || runnable.code } }
      } catch (error) {
        lastError = error
        if (!window.vib?.chatAI || attempt >= 2) throw error
        const errorText = error instanceof Error ? error.message : String(error)
        setAiStage(`${runnable.backend === 'r' ? 'R' : 'Python'} 出图失败，AI 正在根据真实报错修复代码…`)
        const repair = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 5200,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '你负责根据真实运行错误修复科研绘图代码。只返回合法 JSON：{"reply":"简短说明修了什么","actions":[{"type":"generate-figure","backend":"r|python","filename":"...svg","code":"修复后的完整代码"}]}。R 输出必须写入 Sys.getenv("VIB_OUTPUT_PATH")；Python 输出必须写入 os.environ["VIB_OUTPUT_PATH"]。如果原代码读取 VIB_DATA_PATH，修复后必须继续读取 VIB_DATA_PATH，禁止改成另一份代码内模拟数据。如果原代码读取 VIB_ANALYSIS_DIR / VIB_ANALYSIS_TEXT / VIB_ANALYSIS_CSV / VIB_ANALYSIS_JSON，必须保留这一分析产物输入语义。不要添加图内 Figure/图号/整图标题，除非用户明确要求。若错误不是缺包，不要无故删除已有依赖；若 svglite 已可用，优先保留它以获得更可编辑的 SVG 文本结构。必须针对真实 traceback 修根因，不要只换变量名或吞掉异常。',
            },
            {
              role: 'user',
              content: `后端：${runnable.backend}\n必须保留数据输入=${inputRequirements.data}\n必须保留分析产物输入=${inputRequirements.analysis}\nFigureSpec：${JSON.stringify(runnable.figureSpec || null)}\n当前代码：\n${runnable.code}\n\n真实运行错误或合同错误：\n${errorText}\n\n修复后必须再次满足 FigureSpec，不得通过换图型、换数据源或删除 CI/零线来绕过。`,
            },
          ],
        })
        const fixed = parseAiProposal(repair.content, [])
        const fixedGeneration = fixed?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
        if (!fixedGeneration) throw error
        runnable = { ...fixedGeneration, dataLineage: fixedGeneration.dataLineage || runnable.dataLineage, semanticContract: runnable.semanticContract || fixedGeneration.semanticContract, figureSpec: runnable.figureSpec || fixedGeneration.figureSpec, intentResolution: runnable.intentResolution || fixedGeneration.intentResolution }
        repairSummary = fixed?.summary || '绘图代码已根据真实报错修复。'
        setAiStage(`代码已修复，正在重新调用本机 ${runnable.backend === 'r' ? 'R' : 'Python'}…`)
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError || '本地出图失败'))
  }

  function canvasProbe(ids: string[]) {
    const wanted = new Set(ids)
    return objectsRef.current
      .filter((object) => wanted.has(object.id))
      .map((object) => ({ id: object.id, matrix: object.matrix, hidden: object.hidden, locked: object.locked, style: object.style, geometry: object.geometry, text: object.textContent, synthetic: object.synthetic?.kind }))
  }

  async function runDataTransformWithRepair(transform: AiDataTransformAction, dataOverride?: { filePath: string; sheetName?: string }, executionContext?: { runId: string; stepId: string }) {
    if (!window.vib?.runDataTransform) throw new Error('本地数据变换接口不可用，请完整重启软件')
    let runnable = transform
    const activeData = dataOverride || (dataTable?.filePath ? { filePath: dataTable.filePath, sheetName: dataTable.sheetName } : undefined)
    if (runnable.dataMode !== 'synthetic' && !activeData?.filePath) throw new Error('当前没有挂载数据，请先添加 CSV / XLSX；如果你明确要求生成模拟数据，AI 应改用 synthetic 数据模式')
    const execute = async () => {
      const contractIssue = syntheticTransformContractIssue(runnable)
      if (contractIssue) throw new Error(contractIssue)
      return window.vib!.runDataTransform!({
        backend: runnable.backend,
        code: runnable.code,
        dataMode: runnable.dataMode,
        dataPath: runnable.dataMode === 'synthetic' ? undefined : activeData?.filePath,
        dataSheet: runnable.dataMode === 'synthetic' ? undefined : activeData?.sheetName,
        filename: runnable.filename,
        title: runnable.title,
        outputFormat: runnable.outputFormat,
        outputSheet: runnable.outputSheet,
        executionContext,
      })
    }
    let repairSummary = ''
    let lastError: unknown = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await execute()
        if (repairSummary) appendMessage({ role: 'assistant', content: repairSummary })
        return result
      } catch (error) {
        lastError = error
        if (!window.vib?.chatAI || attempt >= 2) throw error
        const errorText = error instanceof Error ? error.message : String(error)
        setAiStage(`${runnable.backend === 'r' ? 'R' : 'Python'} 数据${runnable.dataMode === 'synthetic' ? '生成' : '变换'}失败，AI 正在根据真实报错修复代码…`)
        const repair = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 4200,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '你负责根据真实运行错误修复数据变换/模拟数据代码。只返回合法 JSON：{"reply":"简短说明修了什么","actions":[{"type":"transform-data","backend":"r|python","dataMode":"attached|synthetic","filename":"cleaned-data.csv|xlsx","outputFormat":"csv|xlsx","code":"完整修复代码"}]}。attached 模式必须只读 VIB_DATA_PATH，把最终新数据写到 VIB_OUTPUT_DATA_PATH，禁止覆盖输入文件；若输入是 XLSX，可用 VIB_DATA_SHEET。synthetic 模式不得依赖 VIB_DATA_PATH，必须用固定随机种子生成完整模拟数据并写到 VIB_OUTPUT_DATA_PATH。Python 必须通过 os.environ["VIB_OUTPUT_DATA_PATH"] 取得输出路径；R 必须通过 Sys.getenv("VIB_OUTPUT_DATA_PATH") 取得输出路径；禁止任何 /vib/output、C:/temp 或其他硬编码输出路径。dataMode 不得在修复时偷偷改变。不要把聊天预览样本硬编码成全量数据。',
            },
            { role: 'user', content: `数据模式：${runnable.dataMode || 'attached'}\n原后端：${runnable.backend}\n原代码：\n${runnable.code}\n\n真实运行错误：\n${errorText}` },
          ],
        })
        const fixed = parseAiProposal(repair.content, [])
        const fixedTransform = fixed?.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data')
        if (!fixedTransform) throw error
        runnable = { ...fixedTransform, dataMode: runnable.dataMode || fixedTransform.dataMode }
        repairSummary = fixed?.summary || '数据处理代码已根据真实报错修复。'
        setAiStage(`代码已修复，正在重新调用本机 ${runnable.backend === 'r' ? 'R' : 'Python'}…`)
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError || '数据处理失败'))
  }

  async function runAnalysisWithRepair(analysis: AiAnalysisAction, dataOverride?: { filePath: string; sheetName?: string }, executionContext?: { runId: string; stepId: string }) {
    if (!window.vib?.runAnalysis) throw new Error('本地分析接口不可用，请完整重启软件')
    const activeData = dataOverride || (dataTable?.filePath ? { filePath: dataTable.filePath, sheetName: dataTable.sheetName } : undefined)
    const prepared = prepareAnalysisExecution({ action: analysis, activeData })
    let runnable = prepared.runnable
    const activeDataFormat = prepared.dataFormat
    if (prepared.issue) throw new Error(prepared.issue)
    const execute = async () => {
      const result = await window.vib!.runAnalysis!({
        backend: runnable.backend,
        code: runnable.code,
        dataPath: prepared.dataPath,
        dataSheet: prepared.dataSheet,
        dataMode: runnable.dataMode,
        title: runnable.title,
        analysisKind: runnable.analysisKind,
        modelSpec: runnable.modelSpec,
        executionContext,
      })
      if (!analysisArtifactsMeetContract(result.artifacts, runnable.artifactContract)) {
        throw new Error(`分析代码已运行，但输出 artifact 未满足后续任务合同：${JSON.stringify(runnable.artifactContract || {})}`)
      }
      return result
    }
    try {
      return { ...(await execute()), analysis: runnable }
    } catch (firstError) {
      if (!window.vib?.chatAI) throw firstError
      const errorText = firstError instanceof Error ? firstError.message : String(firstError)
      const available = tools.filter((tool) => tool.available).map((tool) => tool.name).join(', ') || '未知'
      setAiStage(`${runnable.backend === 'r' ? 'R' : runnable.backend === 'stata' ? 'Stata' : 'Python'} 分析第一次失败，AI 正在根据真实报错修复或切换后端…`)
      const repair = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 5200,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你负责根据真实运行错误或 artifact 合同失败修复科研统计分析代码。只返回合法 JSON：{"reply":"简短说明修了什么","actions":[{"type":"run-analysis","backend":"r|python|stata","analysisKind":"descriptive|correlation|ols|fixed-effects|custom","dataMode":"attached|synthetic","title":"任务名","modelSpec":{"dependent":"y","independent":["x1"],"fixedEffects":["firm","year"],"clusterBy":["firm"],"standardErrors":"clustered"},"code":"完整修复代码"}]}。attached 模式必须读取完整 VIB_DATA_PATH；输入格式是 xlsx 时 Python 必须用 pandas.read_excel/openpyxl、R 必须用 readxl/openxlsx、Stata 必须 import excel，禁止把 xlsx 交给 read_csv/read.csv/import delimited；输入格式是 csv 时再用 CSV reader。若有 VIB_DATA_SHEET，读取 XLSX 时必须使用该工作表。synthetic 模式不得依赖 VIB_DATA_PATH，必须在代码里用固定随机种子生成完整模拟数据，并把完整模拟数据写到 VIB_SYNTHETIC_DATA_PATH。两种模式都至少向 VIB_OUTPUT_TEXT、VIB_OUTPUT_CSV、VIB_OUTPUT_JSON 之一写出结果 artifact。R 使用 Sys.getenv；Python 使用 os.environ；Stata 使用 : environment 读取这些输出路径。原动作的 dataMode、modelSpec 与 artifactContract 都是不可更改的合同：允许切换 R/Python/Stata，但不得把模拟数据偷偷换回用户数据，也不得改变因变量、自变量、固定效应、聚类维度、标准误类型或所需结果字段。若 artifactContract 要求 term/estimate/std_error/ci_low/ci_high 且文本需包含 year，CSV 必须真实输出年份固定效应系数项及置信区间，不能用年份均值、预测值或其他 proxy 代替。不要把聊天预览样本当全量数据。',
          },
          { role: 'user', content: `当前可用工具：${available}\n原后端：${runnable.backend}\n分析类型：${runnable.analysisKind || 'custom'}\n数据模式：${runnable.dataMode || 'attached'}\n输入格式：${activeDataFormat}\n工作表：${activeData?.sheetName || '默认/无'}\n统计合同 modelSpec：${JSON.stringify(runnable.modelSpec || null)}\n产物合同 artifactContract：${JSON.stringify(runnable.artifactContract || null)}\n原代码：\n${runnable.code}\n\n真实运行错误：\n${errorText}` },
        ],
      })
      const fixed = parseAiProposal(repair.content, [])
      const fixedAnalysis = fixed?.actions.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
      if (!fixedAnalysis) throw firstError
      runnable = lockAnalysisRepairAction(runnable, fixedAnalysis)
      setMessages((current) => [...current, { role: 'assistant', content: fixed?.summary || '分析代码已根据真实报错修复。' }])
      setAiStage(`代码已修复，正在重新调用本机 ${runnable.backend === 'r' ? 'R' : runnable.backend === 'stata' ? 'Stata' : 'Python'}…`)
      return { ...(await execute()), analysis: runnable }
    }
  }

  async function applyAiProposal(proposalOverride?: AiProposal, options: { auto?: boolean; confirmed?: boolean; dataOverride?: { filePath: string; sheetName?: string }; preservePending?: AiProposal } = {}) {
    const proposal = proposalOverride || aiProposal
    if (!proposal || proposalBusyRef.current) return false
    const workflowRunId = ensureSemanticRunId(proposal.runId)
    proposalBusyRef.current = true
    setApplyingProposal(true)
    try {
      const canvasActions = proposal.actions.filter(isCanvasAction)
      const wantsR = proposal.actions.some((action) => action.type === 'replay-r')
      const dataTransform = proposal.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data')
      const analysis = proposal.actions.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
      const generation = proposal.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      const saveProjectRequested = proposal.actions.some((action) => action.type === 'save-project')
      const saveTemplateRequested = proposal.actions.some((action) => action.type === 'save-template')
      const openProjectRequested = proposal.actions.some((action) => action.type === 'open-project')
      const applyTemplateRequested = proposal.actions.some((action) => action.type === 'apply-template')
      const openSvgRequested = proposal.actions.some((action) => action.type === 'open-svg')
      const attachDataRequested = proposal.actions.some((action) => action.type === 'attach-data')
      const attachReferenceRequested = proposal.actions.some((action) => action.type === 'attach-reference')
      const visualReviewRequested = proposal.actions.some((action) => action.type === 'visual-review')
      const exportSvgRequested = proposal.actions.some((action) => action.type === 'export-svg')
      const actionIndex = (type: AiAppAction['type']) => proposal.actions.findIndex((action) => action.type === type)
      const stateChangingIndexes = proposal.actions.flatMap((action, index) => {
        if (isCanvasAction(action)) return [index]
        if (['replay-r', 'transform-data', 'run-analysis', 'generate-figure', 'open-project', 'apply-template', 'open-svg', 'attach-data', 'attach-reference', 'visual-review'].includes(action.type)) return [index]
        return []
      })
      const snapshotRunsBeforeLaterStateChange = (type: 'save-project' | 'save-template' | 'export-svg') => {
        const index = actionIndex(type)
        return index >= 0 && stateChangingIndexes.some((candidate) => candidate > index)
      }
      let saveProjectConsumed = false
      let saveTemplateConsumed = false
      let exportSvgConsumed = false
      let attachReferenceConsumed = false
      let appActionsSucceeded = true
      const orderedSnapshots = (['save-project', 'save-template', 'export-svg'] as const)
        .filter((type) => snapshotRunsBeforeLaterStateChange(type))
        .sort((a, b) => actionIndex(a) - actionIndex(b))
      for (const type of orderedSnapshots) {
        const completed = type === 'save-project'
          ? await saveIntent()
          : type === 'save-template'
            ? await saveTemplate()
            : await exportSvg()
        if (!completed) {
          appendMessage({ role: 'assistant', content: `已取消${type === 'save-project' ? '保存项目' : type === 'save-template' ? '保存模板' : '导出'}，本轮排在它后面的步骤没有执行。` })
          setAiProposal(null)
          return false
        }
        if (type === 'save-project') saveProjectConsumed = true
        else if (type === 'save-template') saveTemplateConsumed = true
        else exportSvgConsumed = true
      }
      const attachReferenceIndex = actionIndex('attach-reference')
      const visualReviewIndex = actionIndex('visual-review')
      if (attachReferenceIndex >= 0 && visualReviewIndex > attachReferenceIndex) {
        const attached = await attachReferenceImage()
        if (!attached) {
          appendMessage({ role: 'assistant', content: '已取消更换参考图，本轮后续视觉质检没有执行。' })
          setAiProposal(null)
          return false
        }
        attachReferenceConsumed = true
      }
      const canvasEditCountBefore = intentRef.current.edits.length
      const historyProbeIds = Array.from(new Set([...(intentRef.current.edits.at(-1)?.objectIds || []), ...proposal.targetIds]))
      const historyProbeBefore = canvasActions.some((action) => action.type === 'undo' || action.type === 'redo') ? JSON.stringify(canvasProbe(historyProbeIds)) : ''
      if (canvasActions.length) {
        await issueCommandAndWait({ type: 'ai-actions', actions: canvasActions, targetIds: proposal.targetIds })
      }
      const historyProbeAfter = historyProbeBefore ? JSON.stringify(canvasProbe(historyProbeIds)) : ''
      const canvasActionsApplied = intentRef.current.edits.length > canvasEditCountBefore || Boolean(historyProbeBefore && historyProbeBefore !== historyProbeAfter)
      const proposalDataOverride = proposal.dataOverride || options.dataOverride
      let transformSucceeded = !dataTransform
      let transformedData: { filePath: string; sheetName?: string } | undefined
      if (dataTransform) {
        setAiStage(`正在用本机 ${dataTransform.backend === 'r' ? 'R' : 'Python'} 处理完整数据…`)
        try {
          const result = await runDataTransformWithRepair(dataTransform, proposalDataOverride, { runId: workflowRunId, stepId: dataTransform.dataMode === 'synthetic' ? 'synthetic-data' : 'transform-data' })
          transformSucceeded = true
          transformedData = { filePath: result.outputPath, sheetName: result.preview.sheetName }
          setDataTable(result.preview)
          setLineageDataView(null)
          setDataEditing(false)
          setDataDraftRows([])
          setDataOpen(true)
          if (!analysis && !generation) {
            appendMessage({
              role: 'assistant',
              content: `${options.auto ? `${proposal.summary}\n\n` : ''}数据处理完成，并已挂载新的 outcome 工作副本。\n数据：${result.outputPath}\n脚本：${result.scriptPath}\n元数据：${result.metaPath}\n行数：${result.preview.rowCount}；字段：${result.preview.columns.join('、')}\n原始用户文件没有被修改。`,
            })
          }
        } catch (error) {
          appendMessage({ role: 'assistant', content: `本地数据处理失败：${error instanceof Error ? error.message : String(error)}` })
        } finally {
          if (!analysis && !generation) setAiStage('')
        }
      }
      let analysisSucceeded = !analysis
      let analysisResult: { artifacts: { name: string; path: string; extension: string; size: number; preview?: string }[]; metaPath: string; runId?: string } | undefined
      if (transformSucceeded && analysis) {
        setAiStage(`正在用本机 ${analysis.backend === 'r' ? 'R' : analysis.backend === 'stata' ? 'Stata' : 'Python'} 执行完整数据分析…`)
        try {
          const result = await runAnalysisWithRepair(analysis, transformedData || proposalDataOverride, { runId: workflowRunId, stepId: 'run-analysis' })
          analysisSucceeded = true
          const analysisRunId = result.artifactGraph?.runId || workflowRunId
          analysisResult = { artifacts: result.artifacts, metaPath: result.metaPath, runId: analysisRunId }
          setLastAnalysisResult({
            runId: analysisRunId,
            backend: result.backend as 'r' | 'python' | 'stata',
            title: result.analysis.title || '数据分析',
            analysisKind: result.analysis.analysisKind || 'custom',
            dataMode: result.analysis.dataMode,
            syntheticDataPath: result.syntheticDataPath,
            modelSpec: result.analysis.modelSpec,
            jobDir: result.jobDir,
            metaPath: result.metaPath,
            artifacts: result.artifacts,
          })
          if (result.syntheticDataPath) {
            const syntheticPreview = await readDataPreview(result.syntheticDataPath)
            setDataTable(syntheticPreview)
            setLineageDataView(null)
            setDataEditing(false)
            setDataDraftRows([])
            setDataOpen(true)
          }
          const artifactLines = result.artifacts.map((artifact) => `${artifact.name}：${artifact.path}`).join('\n')
          const previewArtifact = result.artifacts.find((artifact) => artifact.preview && ['.txt', '.json', '.csv', '.md'].includes(artifact.extension))
          const preview = previewArtifact?.preview?.trim().slice(0, 6000) || ''
          appendMessage({
            role: 'assistant',
            content: `${options.auto ? `${proposal.summary}\n\n` : ''}分析完成。\n后端：${result.backend === 'r' ? 'R' : result.backend === 'stata' ? 'Stata' : 'Python'}\n${artifactLines}${preview ? `\n\n结果摘要（${previewArtifact?.name}）：\n${preview}` : ''}`,
          })
        } catch (error) {
          appendMessage({ role: 'assistant', content: `本地分析失败：${error instanceof Error ? error.message : String(error)}` })
        } finally {
          if (!generation) setAiStage('')
        }
      }
      let generationSucceeded = !generation
      if (transformSucceeded && analysisSucceeded && generation && window.vib?.runGeneratedFigure) {
        setAiStage(`正在检查本机 ${generation.backend === 'r' ? 'R' : 'Python'} 环境…`)
        try {
          const figureExecutionContext = resolveFigureExecutionContext({
            workflowRunId,
            code: generation.code,
            analysisResultRunId: analysisResult?.runId,
            recentAnalysisRunId: lastAnalysisResult?.runId,
          })
          const result = await runGenerationWithRepair(generation, transformedData || proposalDataOverride, analysisResult, figureExecutionContext)
          if (result.code !== 0) throw new Error(result.stderr || result.stdout || '绘图进程失败')
          const loadToken = loadSvgIntoCanvas(result.outputPath, result.content, `新图已生成并加载：${result.outputPath}`)
          const canvasReady = waitForCanvasReady(loadToken)
          const generatedSource = { ...result.generation, outputPath: result.outputPath, scriptPath: result.scriptPath, dataPath: result.dataPath, metaPath: result.metaPath }
          lastGeneratedSourceRef.current = generatedSource
          setLastGeneratedSource(generatedSource)
          if (result.dataPath) {
            const linked = await readDataPreview(result.dataPath, (transformedData || proposalDataOverride)?.sheetName || dataTable?.sheetName)
            setDataTable(linked)
          }
          await canvasReady
          generationSucceeded = true
          appendMessage({
            role: 'assistant',
            content: `${options.auto ? `${proposal.summary}\n\n` : ''}图已经生成并加载到右侧画布。\nSVG：${result.outputPath}\n脚本：${result.scriptPath}${result.dataPath ? `\n数据副本：${result.dataPath}` : ''}${result.analysisDir ? `\n分析产物副本：${result.analysisDir}` : ''}${result.metaPath ? `\n元数据：${result.metaPath}` : ''}`,
          })
        } catch (error) {
          appendMessage({ role: 'assistant', content: `本地出图失败：${error instanceof Error ? error.message : String(error)}` })
        } finally {
          setAiStage('')
        }
      } else if (canvasActions.length) {
        const canvasCompletionSummary = options.confirmed || /(?:你看|这样).{0,24}(?:可以吗|行吗|怎么样)|[？?]\s*$/.test(proposal.summary)
          ? '已按刚才确认的方案完成当前画布调整。'
          : `${options.auto ? '已完成' : '已应用'}：${proposal.summary}`
        appendMessage({
          role: 'assistant',
          content: canvasActionsApplied
            ? canvasCompletionSummary
            : '这次动作没有改变画布。目标对象可能已锁定、当前选择不满足该操作，或请求结果与现状相同。',
        })
      }
      if (transformSucceeded && analysisSucceeded && generationSucceeded && openProjectRequested) appActionsSucceeded = Boolean(await openIntent()) && appActionsSucceeded
      if (transformSucceeded && analysisSucceeded && generationSucceeded && applyTemplateRequested) appActionsSucceeded = Boolean(await openTemplate()) && appActionsSucceeded
      if (transformSucceeded && analysisSucceeded && generationSucceeded && openSvgRequested) appActionsSucceeded = Boolean(await openSvg()) && appActionsSucceeded
      if (transformSucceeded && analysisSucceeded && generationSucceeded && attachDataRequested) appActionsSucceeded = Boolean(await attachDataTable()) && appActionsSucceeded
      if (transformSucceeded && analysisSucceeded && generationSucceeded && attachReferenceRequested && !attachReferenceConsumed) appActionsSucceeded = Boolean(await attachReferenceImage()) && appActionsSucceeded
      if (transformSucceeded && analysisSucceeded && generationSucceeded && visualReviewRequested) await reviewCurrentAgainstReference()
      if (transformSucceeded && analysisSucceeded && generationSucceeded) {
        const trailingSnapshots = (['save-project', 'save-template', 'export-svg'] as const)
          .filter((type) => {
            if (type === 'save-project') return saveProjectRequested && !saveProjectConsumed
            if (type === 'save-template') return saveTemplateRequested && !saveTemplateConsumed
            return exportSvgRequested && !exportSvgConsumed
          })
          .sort((a, b) => actionIndex(a) - actionIndex(b))
        for (const type of trailingSnapshots) {
          const completed = type === 'save-project'
            ? await saveIntent()
            : type === 'save-template'
              ? await saveTemplate()
              : await exportSvg()
          if (!completed) {
            appendMessage({ role: 'assistant', content: `已取消${type === 'save-project' ? '保存项目' : type === 'save-template' ? '保存模板' : '导出'}，本轮排在它后面的步骤没有执行。` })
            setAiProposal(null)
            return false
          }
          if (type === 'save-project') saveProjectConsumed = true
          else if (type === 'save-template') saveTemplateConsumed = true
          else exportSvgConsumed = true
        }
      }
      if ((saveProjectRequested || saveTemplateRequested) && !generation && !canvasActions.length) {
        appendMessage({ role: 'assistant', content: saveProjectRequested ? '已打开“保存项目”流程。' : '已打开“做成模板”流程。' })
      } else if (options.auto && (openProjectRequested || applyTemplateRequested || openSvgRequested || exportSvgRequested) && !generation && !canvasActions.length) {
        appendMessage({ role: 'assistant', content: `已完成：${proposal.summary}` })
      }
      setAiProposal(options.preservePending || null)
      if (wantsR && !generation) window.setTimeout(() => replayWithR(), 320)
      return transformSucceeded && analysisSucceeded && generationSucceeded && appActionsSucceeded
    } finally {
      proposalBusyRef.current = false
      setApplyingProposal(false)
    }
  }

  async function askAi(promptOverride?: unknown) {
    const promptText = typeof promptOverride === 'string' ? promptOverride : prompt
    if (!promptText.trim() || asking) return
    if (!window.vib) return
    messageAutoFollowRef.current = true
    const submittedPrompt = promptText.trim()
    const immediatePendingProposal = aiProposalRef.current || aiProposal
    if (immediatePendingProposal && isExecutionContinuation(submittedPrompt)) {
      const pending = immediatePendingProposal
      appendMessage({ role: 'user', content: submittedPrompt })
      setPrompt('')
      aiProposalRef.current = null
      setAiProposal(null)
      setAsking(true)
      try {
        await applyAiProposal(pending, { auto: true, confirmed: true })
      } finally {
        setAsking(false)
        setAiStage('')
      }
      return
    }
    flushCanvasState()
    const displayUserMessage: Message = { role: 'user', content: submittedPrompt }
    let userMessage: Message = displayUserMessage
    let targetIds = [...selectedIds]
    let turnDataTable = dataTable
    let turnDataOverride: { filePath: string; sheetName?: string } | undefined
    let dataAttachmentConsumed = false
    const previousUserMessage = [...messages].reverse().find((message) => message.role === 'user')?.content || ''
    let analysisResultFigureRequested = Boolean(lastAnalysisResult) && isAnalysisResultFigureIntent(userMessage.content)
    let analysisThenFigureRequested = isAnalysisThenFigureIntent(userMessage.content, Boolean(lastAnalysisResult))
    const yearCoefficientTrendRequested = Boolean(lastAnalysisResult) && isYearCoefficientTrendIntent(userMessage.content)
    const yearCoefficientArtifactReady = yearCoefficientTrendRequested && Boolean(lastAnalysisResult && analysisArtifactsHaveYearCoefficientRows(lastAnalysisResult.artifacts))
    const generationFollowupRequested = isGenerationFollowup(userMessage.content, previousUserMessage)
    const activeIntentGrill = intentGrillRef.current
    const pausePendingFigureForAnalysis = Boolean(activeIntentGrill?.awaitingResultArtifact) && isAnalysisIntent(userMessage.content)
    let generationRequested = pausePendingFigureForAnalysis
      ? false
      : Boolean(activeIntentGrill) || analysisResultFigureRequested || analysisThenFigureRequested || isGenerationIntent(userMessage.content) || generationFollowupRequested
    let dataTransformRequested = isDataTransformIntent(userMessage.content)
    let syntheticDataGenerationRequested = isSyntheticDataGenerationIntent(userMessage.content)
    const intentGrill = assessIntentGrill({
      userText: userMessage.content,
      session: pausePendingFigureForAnalysis ? null : activeIntentGrill,
      context: {
        generationRequested: pausePendingFigureForAnalysis ? false : generationRequested,
        hasCurrentData: Boolean(turnDataTable?.filePath),
        currentDataColumns: turnDataTable?.columns || [],
        hasRecentAnalysis: Boolean(lastAnalysisResult),
        reuseRecentAnalysis: analysisResultFigureRequested || yearCoefficientTrendRequested,
      },
    })
    if (intentGrill.status === 'cancelled') {
      intentGrillRef.current = null
      setMessages((current) => [
        ...current,
        displayUserMessage,
        { role: 'assistant', content: '已取消刚才尚未锁定的生成意图，没有执行后续步骤。' },
      ])
      setPrompt('')
      setAiProposal(null)
      setAiStage('')
      return
    }
    if (intentGrill.status === 'needs-clarification' && intentGrill.question) {
      const grillQuestion = intentGrill.question
      intentGrillRef.current = intentGrill.session
      setMessages((current) => [
        ...current,
        displayUserMessage,
        {
          role: 'assistant',
          content: `${formatIntentGrillQuestion(grillQuestion)}\n\n语义完整度：${Math.round(intentGrill.completeness * 100)}%`,
        },
      ])
      setPrompt('')
      setAiProposal(null)
      setAiStage('')
      return
    }
    if (intentGrill.status === 'needs-input' && intentGrill.requirement) {
      const requirement = intentGrill.requirement
      intentGrillRef.current = intentGrill.session
      setMessages((current) => [
        ...current,
        displayUserMessage,
        {
          role: 'assistant',
          content: `${requirement.prompt}\n\n${requirement.reason}\n\n语义完整度：${Math.round(intentGrill.completeness * 100)}% · 执行就绪：${requirement.action === 'prepare-analysis-result' ? '等待分析结果' : '等待数据'}`,
        },
      ])
      setPrompt('')
      setAiProposal(null)
      setAiStage('')
      return
    }
    if (intentGrill.status === 'ready') {
      if (activeIntentGrill || intentGrill.session?.decisions.length) {
        userMessage = { role: 'user', content: intentGrill.effectiveText }
      }
      intentGrillRef.current = null
    }
    const intentResolution = createIntentResolutionSnapshot(intentGrill)
    const semanticFigureWorkflow = compileFigureSemanticWorkflow({
      userText: userMessage.content,
      previousUserText: previousUserMessage,
      generationRequested,
      generationFollowup: generationFollowupRequested && !activeIntentGrill,
      hasCurrentData: Boolean(turnDataTable?.filePath),
      hasRecentAnalysis: Boolean(lastAnalysisResult),
      reuseRecentAnalysis: analysisResultFigureRequested || yearCoefficientTrendRequested,
      goalTextOverride: intentGrill.status === 'ready' ? intentGrill.effectiveText : undefined,
      semanticOverride: intentGrill.status === 'ready' ? intentGrill.semantic : undefined,
      sourceOverride: intentGrill.status === 'ready' ? intentGrill.source : undefined,
    })
    if (semanticFigureWorkflow.status === 'needs-clarification') {
      setMessages((current) => [
        ...current,
        displayUserMessage,
        {
          role: 'assistant',
          content: semanticFigureWorkflow.clarification || '这类科研图需要先确定数据来源。',
        },
      ])
      setPrompt('')
      setAiProposal(null)
      setAiStage('')
      return
    }
    const replaceDataAttachmentRequested = isReplaceDataAttachmentIntent(userMessage.content)
    const replaceReferenceAttachmentRequested = isReplaceReferenceAttachmentIntent(userMessage.content)
    const priorUserMessages = [...messages].reverse().filter((message) => message.role === 'user')
    const recentUserAnalysisRequest = priorUserMessages.slice(0, 8).find((message) => isAnalysisIntent(message.content))?.content || ''
    const recentExplicitModelRequest = priorUserMessages.slice(0, 16).find((message) => /(因变量|自变量|固定效应|聚类|标准误)/.test(message.content))?.content || ''
    let analysisRerunRequested = isAnalysisRerunFollowup(userMessage.content, Boolean(lastAnalysisResult || recentUserAnalysisRequest))
    const syntheticAnalysisFollowup = !syntheticDataGenerationRequested
      && /(预设|模拟|合成|你自己|自己生成|随便你|都叫你预设|不用我的数据)/.test(userMessage.content.replace(/\s+/g, ''))
      && (isAnalysisIntent(userMessage.content) || Boolean(recentExplicitModelRequest || recentUserAnalysisRequest))
    let analysisSyntheticModeRequested = syntheticAnalysisFollowup || Boolean(analysisRerunRequested && lastAnalysisResult?.dataMode === 'synthetic')
    let analysisRequested = isAnalysisIntent(userMessage.content) || syntheticAnalysisFollowup || analysisRerunRequested || analysisThenFigureRequested
    const currentExplicitAnalysisSpec = inferAnalysisModelSpecFromText(userMessage.content)
    let genericOlsSpec = turnDataTable ? genericOlsSpecForCurrentData(userMessage.content, turnDataTable.columns) : undefined
    let genericOlsRequested = Boolean(genericOlsSpec)
    let inferredAnalysisSpec = currentExplicitAnalysisSpec || genericOlsSpec || (syntheticAnalysisFollowup
      ? inferAnalysisModelSpecFromText(`${recentExplicitModelRequest}\n${userMessage.content}`)
      : analysisRerunRequested || analysisThenFigureRequested ? lastAnalysisResult?.modelSpec : undefined)
    const packageState = (name: string) => rPackages === null ? '检测中/未知' : rPackages[name] ? '已安装' : '未安装'
    const referencePayload = referencePayloadForMode()
    let selectionPayload: unknown = selectedObjects.length <= 24
      ? selectedObjects.map((o) => ({ id: o.id, label: o.label, role: o.semanticRole, text: o.textContent, tag: o.tag, bounds: o.bounds, style: o.style, geometry: o.geometry, hidden: o.hidden, locked: o.locked, grouped: Boolean(o.groupId || o.semanticGroupId), semanticSeries: o.semanticGroupId || undefined, userCreated: Boolean(o.synthetic) }))
      : {
          compacted: true,
          count: selectedObjects.length,
          byTag: Object.fromEntries(Array.from(new Set(selectedObjects.map((o) => o.tag))).map((tag) => [tag, selectedObjects.filter((o) => o.tag === tag).length])),
          byRole: Object.fromEntries(Array.from(new Set(selectedObjects.map((o) => o.semanticRole || o.interactionRole || 'other'))).map((role) => [role, selectedObjects.filter((o) => (o.semanticRole || o.interactionRole || 'other') === role).length])),
          samples: selectedObjects.slice(0, 12).map((o) => ({ id: o.id, label: o.label, role: o.semanticRole, tag: o.tag, bounds: o.bounds, style: o.style })),
          note: '选择对象很多，已压缩为统计摘要和少量样本；不要假设未列出的对象具有额外属性。',
        }
    const buildCanvasOverviewPayload = () => {
      const canvasOverviewObjects = objectsRef.current.filter((object) => !object.hidden && object.interactionRole !== 'background')
      return canvasOverviewObjects.length <= 120
        ? canvasOverviewObjects.map((object) => ({
            id: object.id,
            label: object.label,
            role: object.semanticRole || object.interactionRole,
            tag: object.tag,
            bounds: object.bounds,
            style: object.style,
            locked: object.locked,
            userCreated: Boolean(object.synthetic),
            editedText: object.textEdited ? object.textContent : undefined,
          }))
        : {
            compacted: true,
            count: canvasOverviewObjects.length,
            byRole: Object.fromEntries(Array.from(new Set(canvasOverviewObjects.map((object) => object.semanticRole || object.interactionRole || 'other'))).map((role) => [role, canvasOverviewObjects.filter((object) => (object.semanticRole || object.interactionRole || 'other') === role).length])),
            samples: canvasOverviewObjects.slice(0, 80).map((object) => ({ id: object.id, label: object.label, role: object.semanticRole || object.interactionRole, tag: object.tag, bounds: object.bounds, style: object.style, locked: object.locked, userCreated: Boolean(object.synthetic) })),
            note: '对象很多，只提供代表对象。不要在没有真实 ID 的情况下猜目标。',
          }
    }
    let canvasOverviewPayload: unknown = buildCanvasOverviewPayload()
    const formatDataContext = (table: DataTablePreview | null) => table
      ? `数据表=${table.name}${table.sheetName ? `/${table.sheetName}` : ''}；字段摘要=${JSON.stringify(table.stats)}；前8行样本=${JSON.stringify(table.rows.slice(0, 8))}；${table.sampled ? '当前只读取了前500行左右用于预览，不能把预览行数当成完整总行数。' : ''}`
      : '无'
    let dataContext = formatDataContext(turnDataTable)
    let analysisContext = lastAnalysisResult
      ? `最近分析=${lastAnalysisResult.title}；后端=${lastAnalysisResult.backend}；类型=${lastAnalysisResult.analysisKind}；数据模式=${lastAnalysisResult.dataMode || 'attached'}${lastAnalysisResult.syntheticDataPath ? `；模拟数据=${lastAnalysisResult.syntheticDataPath}` : ''}；统计合同=${JSON.stringify(lastAnalysisResult.modelSpec || null)}；产物=${lastAnalysisResult.artifacts.map((artifact) => artifact.name).join('、')}；可读摘要=${lastAnalysisResult.artifacts.filter((artifact) => artifact.preview).slice(0, 2).map((artifact) => `${artifact.name}:${artifact.preview?.slice(0, 1200)}`).join(' | ')}`
      : '无'
    let recentEditContext = intent.edits.slice(-8).map((edit) => ({
      id: edit.id,
      action: edit.action,
      objectCount: edit.objectIds.length,
      objectIdsSample: edit.objectIds.slice(0, 12),
      meta: edit.meta,
    }))
    const buildContext = () => `\n\n当前工作上下文：\n- 当前图：${filePathRef.current || filePath || '还没有打开本地图，可以直接生成新图'}\n- 当前选中对象：${JSON.stringify(selectionPayload)}\n- 当前画布对象概览：${JSON.stringify(canvasOverviewPayload)}\n- 修改次数：${intentRef.current.edits.length}\n- 最近修改摘要：${JSON.stringify(recentEditContext)}\n- 本机可用工具：${tools.filter((t) => t.available).map((t) => `${t.name}${t.version ? `(${t.version})` : ''}`).join(', ')}\n- R常用包：svglite=${packageState('svglite')}，ggplot2=${packageState('ggplot2')}\n- 用户长期视觉偏好：${savedPreferences.length ? savedPreferences.map((rule) => rule.rule).join('；') : '暂无'}\n- 参考方式：${referenceMode === 'style' ? '只参考风格（禁止迁移面板数量、图型、标签、数据结构）' : '同图型结构 + 风格（可迁移结构，但不得复制数据或具体文字）'}\n- 参考信息：${referenceImage ? (referencePayload ? `${referenceMode === 'style' ? '风格胶囊' : '完整结构观察'}=${referencePayload.slice(0, 8000)}` : '参考图已挂载，但当前模式没有可安全使用的参考信息') : '无'}\n- 数据表：${dataContext}\n- 最近分析：${analysisContext}\n- 视觉观察器：${visionStatus.configured ? `已配置 ${visionStatus.provider || ''} / ${visionStatus.model}` : '尚未配置，不能假装看见参考图'}\n- AI生成的新图默认由软件保存到项目 outcome 目录，并在成功后自动加载到右侧画布。`
    let context = buildContext()
    const nextMessages = [...messages, displayUserMessage]
    setMessages(nextMessages)
    setPrompt('')
    // A proposal belongs to exactly one assistant turn. Never leave the previous turn's
    // executable card visible while a new request is being parsed.
    setAiProposal(null)
    setAsking(true)
    setAiStage(aiMode === 'deep' ? '正在深入分析任务与当前画布…' : '正在理解任务并准备下一步…')
    let taskPlan: AiTaskPlan | null = null
    let intentRoute: AiIntentRoute | null = null
    let routerExecutionAuthorized = false
    let routerCanvasAuthorized = false
    let routerDataAuthorized = false
    let routerAppAuthorized = false
    let plannerAppAction: AiAppAction['type'] | null = null
    let plannerChatOnly = false
    let plannerRequiresConfirmation = false
    try {
      setAiStage('正在把你的话整理成可验证的任务计划…')
      taskPlan = await planUserRequest(userMessage.content, priorUserMessages.map((message) => message.content))
      const plannerClarificationOnly = Boolean(
        taskPlan
        && taskPlan.clarification
        && taskPlan.steps.length <= 1
        && taskPlan.steps.every((step) => step.type === 'chat')
      )
      if (taskPlan && (taskPlan.confidence >= 0.7 || plannerClarificationOnly)) {
        intentRoute = routeFromPlan(taskPlan)
        const plannerHighConfidence = taskPlan.confidence >= 0.78
        const stepTypes = taskPlan.steps.map((step) => step.type)
        const hasPlanStep = (type: AiPlannerStep['type']) => stepTypes.includes(type)
        plannerChatOnly = (plannerHighConfidence || plannerClarificationOnly) && taskPlan.intent === 'chat' && taskPlan.steps.every((step) => step.type === 'chat')
        if (plannerClarificationOnly) generationRequested = false
        plannerRequiresConfirmation = plannerHighConfidence && taskPlan.constraints.requireConfirmation
        if (plannerHighConfidence) {
          routerExecutionAuthorized = true
          if ((taskPlan.intent === 'chat' || taskPlan.intent === 'unknown') && !hasPlanStep('generate-new') && !hasPlanStep('figure-from-analysis')) generationRequested = false
          if (taskPlan.constraints.reestimate === 'forbid' && !hasPlanStep('run-analysis')) {
            analysisRerunRequested = false
            analysisThenFigureRequested = false
            analysisRequested = false
          }
          if (taskPlan.constraints.reestimate === 'require' || hasPlanStep('run-analysis')) {
            analysisRequested = true
            analysisRerunRequested = Boolean(lastAnalysisResult || recentUserAnalysisRequest)
            if (!inferredAnalysisSpec && taskPlan.constraints.useRecentAnalysis && lastAnalysisResult?.modelSpec) inferredAnalysisSpec = lastAnalysisResult.modelSpec
          }
          if (hasPlanStep('run-analysis') && hasPlanStep('figure-from-analysis')) {
            analysisThenFigureRequested = true
            generationRequested = true
          }
          if (hasPlanStep('figure-from-analysis') && lastAnalysisResult && taskPlan.constraints.reestimate !== 'require') {
            analysisResultFigureRequested = true
            generationRequested = true
          }
          if (hasPlanStep('generate-new')) generationRequested = true
          if (hasPlanStep('transform-data')) {
            dataTransformRequested = true
            routerDataAuthorized = true
          }
          if (hasPlanStep('synthetic-data')) {
            syntheticDataGenerationRequested = true
            routerDataAuthorized = true
          }
          if (hasPlanStep('edit-current')) routerCanvasAuthorized = true
          const appStep = taskPlan.steps.find((step) => step.type === 'app-action' && step.appAction)
          if (appStep?.appAction) {
            plannerAppAction = appStep.appAction
            routerAppAuthorized = true
          }
          analysisSyntheticModeRequested = syntheticAnalysisFollowup
            || Boolean(analysisRequested && taskPlan.steps.some((step) => step.source === 'synthetic'))
            || Boolean(analysisRerunRequested && lastAnalysisResult?.dataMode === 'synthetic')
        }
      } else if (shouldUseIntentRouter(userMessage.content, {
        generation: generationRequested,
        analysis: analysisRequested,
        transform: dataTransformRequested,
        synthetic: syntheticDataGenerationRequested,
        analysisFigure: analysisResultFigureRequested,
      })) {
        setAiStage('任务计划置信度较低，正在用轻量路由器复核指代…')
        intentRoute = await routeAmbiguousIntent(userMessage.content, priorUserMessages.map((message) => message.content))
        routerExecutionAuthorized = Boolean(intentRoute && intentRoute.confidence >= 0.82)
        if (routerExecutionAuthorized && intentRoute) {
          if (intentRoute.intent === 'figure_from_analysis' && lastAnalysisResult) {
            analysisResultFigureRequested = true
            generationRequested = true
          } else if (intentRoute.intent === 'generate_new') generationRequested = true
          else if (intentRoute.intent === 'analysis') analysisRequested = true
          else if (intentRoute.intent === 'data_transform') { dataTransformRequested = true; routerDataAuthorized = true }
          else if (intentRoute.intent === 'synthetic_data') { syntheticDataGenerationRequested = true; routerDataAuthorized = true }
          else if (intentRoute.intent === 'edit_current') routerCanvasAuthorized = true
          else if (intentRoute.intent === 'app_action') routerAppAuthorized = true
        }
      }
      let firstPlannedStep = taskPlan?.steps[0]
      const deferredCanvasStateAction = taskPlan && taskPlan.confidence >= 0.78 && firstPlannedStep?.type === 'app-action'
        && (firstPlannedStep.appAction === 'open-svg' || firstPlannedStep.appAction === 'open-project' || firstPlannedStep.appAction === 'apply-template')
        ? firstPlannedStep.appAction
        : null
      if (deferredCanvasStateAction && taskPlan) {
        const actionLabel = deferredCanvasStateAction === 'open-svg' ? '打开新图' : deferredCanvasStateAction === 'open-project' ? '打开项目' : '套用模板'
        setAiStage(`${actionLabel}会改变当前画布状态；正在先完成它，再基于新状态继续后面的任务…`)
        const completed = deferredCanvasStateAction === 'open-svg'
          ? await openSvg()
          : deferredCanvasStateAction === 'open-project'
            ? await openIntent()
            : await openTemplate()
        if (!completed) {
          appendMessage({ role: 'assistant', content: `已取消${actionLabel}，本轮后续步骤没有执行。` })
          setAiProposal(null)
          return
        }
        targetIds = []
        selectionPayload = []
        canvasOverviewPayload = buildCanvasOverviewPayload()
        recentEditContext = intentRef.current.edits.slice(-8).map((edit) => ({
          id: edit.id,
          action: edit.action,
          objectCount: edit.objectIds.length,
          objectIdsSample: edit.objectIds.slice(0, 12),
          meta: edit.meta,
        }))
        context = buildContext()
        let remainingSteps = taskPlan.steps.slice(1)
        let continuationPlan = taskPlan
        if (!remainingSteps.length) {
          setAiStage(`${actionLabel}已完成，正在核对原请求是否还有未完成的后续动作…`)
          const audited = await planUserRequest(userMessage.content, priorUserMessages.map((message) => message.content), [deferredCanvasStateAction])
          const auditedSteps = audited?.steps.filter((step) => !(step.type === 'app-action' && step.appAction === deferredCanvasStateAction)) || []
          if (audited && audited.confidence >= 0.78 && auditedSteps.length) {
            remainingSteps = auditedSteps
            continuationPlan = { ...audited, intent: plannerIntentForStep(auditedSteps[0]), steps: auditedSteps }
            routerExecutionAuthorized = true
            plannerRequiresConfirmation = continuationPlan.constraints.requireConfirmation
            if (auditedSteps.some((step) => step.type === 'edit-current')) routerCanvasAuthorized = true
            if (auditedSteps.some((step) => step.type === 'transform-data')) { dataTransformRequested = true; routerDataAuthorized = true }
            if (auditedSteps.some((step) => step.type === 'synthetic-data')) { syntheticDataGenerationRequested = true; routerDataAuthorized = true }
            if (auditedSteps.some((step) => step.type === 'run-analysis')) analysisRequested = true
            if (auditedSteps.some((step) => step.type === 'figure-from-analysis')) { analysisResultFigureRequested = true; generationRequested = true }
            if (auditedSteps.some((step) => step.type === 'generate-new')) generationRequested = true
          } else {
            appendMessage({ role: 'assistant', content: `${actionLabel}已完成。原请求没有其他可以安全确认的后续动作。` })
            setAiProposal(null)
            return
          }
        }
        taskPlan = {
          ...continuationPlan,
          intent: plannerIntentForStep(remainingSteps[0]),
          steps: remainingSteps,
        }
        intentRoute = routeFromPlan(taskPlan)
        firstPlannedStep = taskPlan.steps[0]
        const nextAppStep = remainingSteps.find((step) => step.type === 'app-action' && step.appAction)
        plannerAppAction = nextAppStep?.appAction || null
        routerAppAuthorized = Boolean(plannerAppAction)
      }
      const deferredAttachData = Boolean(
        taskPlan
        && taskPlan.confidence >= 0.78
        && taskPlan.steps.length > 1
        && firstPlannedStep?.type === 'app-action'
        && firstPlannedStep.appAction === 'attach-data'
      )
      if (deferredAttachData && taskPlan) {
        setAiStage('先选择新的数据文件；读取完成后再基于新数据继续后面的任务…')
        const attachedTable = await attachDataTable()
        if (!attachedTable) {
          appendMessage({ role: 'assistant', content: '已取消更换数据，本轮后续清洗、分析或出图步骤没有执行。' })
          setAiProposal(null)
          return
        }
        dataAttachmentConsumed = true
        turnDataTable = attachedTable
        turnDataOverride = { filePath: attachedTable.filePath, sheetName: attachedTable.sheetName }
        dataContext = formatDataContext(turnDataTable)
        analysisContext = '无（本轮已经更换数据，之前的分析结果不会作为新数据的后续输入）'
        context = buildContext()
        genericOlsSpec = genericOlsSpecForCurrentData(userMessage.content, attachedTable.columns)
        genericOlsRequested = Boolean(genericOlsSpec)
        if (!currentExplicitAnalysisSpec && genericOlsSpec) inferredAnalysisSpec = genericOlsSpec
        const remainingSteps = taskPlan.steps.slice(1)
        taskPlan = {
          ...taskPlan,
          intent: plannerIntentForStep(remainingSteps[0]),
          steps: remainingSteps,
          constraints: { ...taskPlan.constraints, useCurrentData: true, useRecentAnalysis: false },
        }
        intentRoute = routeFromPlan(taskPlan)
        const nextAppStep = remainingSteps.find((step) => step.type === 'app-action' && step.appAction)
        plannerAppAction = nextAppStep?.appAction || null
        routerAppAuthorized = Boolean(plannerAppAction)
      }
      setAiStage(aiMode === 'deep' ? '任务计划已就绪，正在深入执行…' : '任务计划已就绪，正在准备执行…')
      const result = await window.vib.chatAI({
        provider: aiProvider,
        jsonMode: true,
        thinking: aiMode === 'deep' ? 'enabled' : 'disabled',
        maxTokens: generationRequested ? (aiMode === 'deep' ? 6500 : 5200) : (dataTransformRequested || syntheticDataGenerationRequested || analysisRequested) ? (aiMode === 'deep' ? 5600 : 4600) : (aiMode === 'deep' ? 2600 : 1600),
        temperature: 0,
        messages: [
          ...(taskPlan && taskPlan.confidence >= 0.55 ? [{
            role: 'system' as const,
            content: `Planner 已把用户自然语言整理成任务合同。Planner 没有执行权，但你必须遵守其高置信度步骤顺序与禁止项；若用户当前原话与合同明显冲突，以原话为准。计划：${JSON.stringify(taskPlan)}。特别注意 constraints.reestimate：forbid 时禁止 run-analysis/重新估计；require 时必须先产生新的真实 run-analysis artifact 再执行后续出图。preserveCanvas=true 时禁止用 generate-figure 覆盖当前人工编辑，除非计划步骤明确是 generate-new。多步计划必须按 steps 顺序返回对应 actions，不能只做第一步或最后一步。`,
          }] : []),
          ...(!taskPlan && intentRoute && intentRoute.confidence >= 0.6 ? [{
            role: 'system' as const,
            content: `轻量意图路由器只提供理解提示，没有执行权：intent=${intentRoute.intent}，confidence=${intentRoute.confidence.toFixed(2)}，useRecentAnalysis=${Boolean(intentRoute.useRecentAnalysis)}，useCurrentData=${Boolean(intentRoute.useCurrentData)}，preserveCanvas=${Boolean(intentRoute.preserveCanvas)}。若用户当前明确文字与该提示冲突，以用户文字为准；高置信度时尽量返回与该 intent 对应的真实 action，不要只口头承诺。`,
          }] : []),
          { role: 'system', content: `你是 Visual Intent Bridge 里的科研绘图协作助手。像正常 AI 一样先理解用户的研究目的和图形需求，再决定是回答、修改当前选择，还是调用本机 R / Python 生成新图。用户的直接拖动结果和“用户长期视觉偏好”都是权威反馈，不要擅自推翻。\n\n无论哪种任务都只返回一个合法 JSON 对象，不要 Markdown，不要代码围栏。必须包含给用户看的自然中文 reply：\n{"reply":"像正常AI一样给用户的回答、解释或下一步说明","actions":[]}\n\n允许的 actions：\n1. {"type":"move","dx":数字,"dy":数字}\n2. {"type":"resize","x":数字可选,"y":数字可选,"width":数字可选,"height":数字可选,"keepRatio":布尔可选}\n3. {"type":"style","patch":{"fontFamily":"...","fontSize":数字,"textColor":"#rrggbb","fill":"#rrggbb","stroke":"#rrggbb","strokeWidth":数字}}\n4. {"type":"shape","shape":"circle"}：仅用于把当前单一矩形/边框路径改成圆形。复杂地图路径禁止使用。\n5. {"type":"group"} / {"type":"ungroup"} / {"type":"split-series"} / {"type":"hide"} / {"type":"show"} / {"type":"lock"} / {"type":"unlock"} / {"type":"undo"} / {"type":"redo"}；split-series 用于把软件自动合并选择的线+点数据系列真正拆成独立可点对象。用户说“删除/去掉当前对象”时，源 SVG 对象采用 hide 的非破坏语义并可撤销，不要物理删除源图元。用户说“撤销刚才那个/undo”用 undo；“重做/redo”用 redo。\n6. {"type":"add-text","text":"要插入的文字","x":数字可选,"y":数字可选,"fontSize":数字可选}：在当前 SVG 增加可双击编辑的真实文字。\n6a. {"type":"set-text","text":"新的文字内容"}：把当前选中的可编辑 live-text 或用户形状内部文字改成指定内容；Base R glyph 文字不可可靠改写时不要假装成功。\n7. {"type":"add-shape","shape":"rect|round-rect|ellipse|triangle|diamond|line|arrow","x":数字可选,"y":数字可选,"width":数字可选,"height":数字可选,"text":"形状内文字可选","fontSize":数字可选}：增加基础形状、直线或箭头；基础形状支持内部文字，直线/箭头不使用内部文字。\n8. {"type":"replay-r"}：让本机 R 按当前编辑状态重新输出。\n9. {"type":"generate-figure","backend":"r|python","filename":"简短英文或拼音文件名.svg","title":"任务名称，不等于图内标题","code":"完整可执行代码","dataLineage":{"schema":"vib-data-lineage/v0.1","bindings":[{"id":"main","scope":"figure|panel|series","label":"语义名称","columns":["真实字段名"],"sourceIds":["代码中真实写入SVG的稳定ID"],"sourceIdPrefixes":["多个真实SVG ID共享的稳定前缀"],"encodings":{"x":"字段","y":"字段","color":"字段","facetRow":"字段","facetColumn":"字段"},"filters":[{"column":"字段","operator":"eq|in|range|expr","value":"筛选值"}]}]}}}\n10. {"type":"save-project"}：用户明确要求保存当前项目时调用。\n11. {"type":"save-template"}：用户明确要求把当前布局做成模板时调用。\n12. {"type":"open-svg"}：用户要求打开/选择本地 SVG 时调用系统文件选择器。\n13. {"type":"attach-data"}：用户要求上传、导入、挂载 CSV/XLSX 数据时调用。\n14. {"type":"attach-reference"}：用户要求添加/更换参考图时调用。\n15. {"type":"visual-review"}：用户明确要求对当前图做参考图视觉质检时调用；若没有参考图，执行层会提示先挂参考图。\n16. {"type":"export-svg"}：用户要求导出当前编辑图时调用保存对话框。\n\n能力边界必须诚实：\n- 当前聊天已经有 transform-data，可独立执行全量数据清洗/去重/字段转换/过滤/排序/派生列，并生成新的 outcome 数据工作副本；永远禁止直接改原始用户 CSV/XLSX。当前已经有 run-analysis，可通过本机 R / Python / Stata 执行描述统计、相关矩阵、OLS、固定效应与自定义统计分析，并将结果落盘为 artifact；任何声称已完成的分析都必须有真实 run-analysis 动作和产物。\n- 数据清洗若服务于正式出图，可以直接把清洗步骤写进 generate-figure 的 R/Python 代码；如果用户明确要一份清洗后的数据文件，则用 transform-data。两者都读取完整 VIB_DATA_PATH，不能把前8行预览当全量数据。\n- 打开图、挂数据、挂参考图、视觉质检、导出图都已经有真实 chat action；用户明确要求时应直接返回对应 action，不要只告诉用户去点界面按钮。\n\n生成科研图时：\n- 有足够数据/要求才生成；信息不足先在 reply 里追问，actions 留空。用户明确说“数据你自己预设 / 用示例数据 / 用模拟数据 / 你决定”时，视为已经授权使用预设数据，不要继续追问数据来源；优先使用代码内自包含数据或固定随机种子的合成数据，避免为了示例图额外依赖在线下载、sklearn/seaborn 内置数据集等非必要依赖。\n- 默认不要在图内写“图1 / Figure 1 / Line Plot / 整图标题”这类文字，标题与图注留给论文正文；只有用户明确要求才放进图里。\n- 优先选择用户机器上可用且合适的 R 或 Python。\n- R 代码必须把最终 SVG 写到 Sys.getenv("VIB_OUTPUT_PATH")；Python 必须写到 os.environ["VIB_OUTPUT_PATH"]。不要自行决定其他最终输出路径。\n- 如果上下文显示 svglite 已安装，R 优先使用 svglite::svglite()，让文字保持为更容易编辑的文本对象；如果未安装但你确实需要它，可以生成依赖 svglite 的代码，软件会向用户解释用途并征求安装许可。\n- Python 如果使用 matplotlib，必须让 SVG 文字保持可编辑；执行层也会自动补 matplotlib.rcParams['svg.fonttype']='none'。\n- 如果上下文挂载了数据表，字段摘要和前8行只是预览证据，不等于全量数据。不要用预览行替代全量统计；需要正式分析或出图时，R 用 Sys.getenv("VIB_DATA_PATH")、Python 用 os.environ["VIB_DATA_PATH"] 读取原始 CSV/XLSX。XLSX 若上下文指定了工作表，优先从 Sys.getenv("VIB_DATA_SHEET") / os.environ.get("VIB_DATA_SHEET") 读取工作表名，不要把 sheet 名硬编码死。\n- 只要 generate-figure 真正使用了 VIB_DATA_PATH，就必须同时返回 dataLineage。lineage 只允许引用当前数据表真实存在的字段；至少写一条 figure 级 binding，多面板/多系列时继续拆成 panel/series binding，并明确 x/y/color/size/shape/facet 与筛选条件。不要根据 SVG 点位反推或编造字段。\n- 如果绘图库允许给实际 SVG 图元或其祖先写稳定 ID，可以在 binding.sourceIds 中声明这些 ID，使用户选中具体系列/面板后只看到对应 lineage。Python/matplotlib 可对真正的 Artist 使用 set_gid("vib-...")；单个 line/scatter/collection 优先用精确 sourceIds。柱状图、森林图等一个系列由多个 Artist 组成时，可以给真实元素写唯一 gid（如 vib-bars-a-0、vib-bars-a-1）并在 binding.sourceIdPrefixes 声明共同前缀 vib-bars-a-，无需把动态数量的 ID 全塞进 JSON。sourceIds / sourceIdPrefixes 都必须与代码实际写出的 SVG ID 对应；代码没有真实写入就省略。R 或其他后端若不能稳定写 ID，也宁可只保留 figure/panel/series 元数据，不做视觉猜测。\n- 不要把“检测中 / 未知”的包状态说成“未安装”；只有上下文明明确写未安装时才能这样判断。\n- 不要因为方便就额外放白色大矩形覆盖内容；背景应处于最底层。\n- 生成代码要完整可运行，图形留有适合后续人工编辑的矢量文字和对象。\n- 用户只是咨询时正常回答，actions 可以为空。\n- 用户要求修改当前对象时，只作用于当前选中对象。\n- 用户说“优化 / 美化 / 继续调整当前图”时，默认把当前画布和最近人工编辑视为权威事实，只返回增量修改动作；除非用户明确说“重新生成 / 重新画 / 从头画 / 另做一张新图”，否则禁止用 generate-figure 覆盖当前图。\n- 如果 reply 声称“马上生成 / 已经保存 / 正在执行 / 我来清洗 / 我来质检 / 我来跑回归”等动作，必须同时存在软件当前支持的对应可执行 action；没有对应 action 时必须改成解释能力边界或给出下一步选择，禁止空口承诺。\n- 上下文中的“参考方式”是硬约束。若是“只参考风格”，禁止迁移参考图的面板数量、面板类型、标签文字、坐标轴语义、数据编码方式和具体布局结构，只迁移配色、字体、字号层级、线宽、网格、边框、留白、面板字母、图例组织和强调方式；若是“同图型结构 + 风格”，才允许参考结构。\n- 风格胶囊若含 exactSvgFacts，这是程序直接从最终 SVG 读取的确定性渲染事实。颜色、字体、字号、线宽、dash pattern、数值格式可优先于视觉模型估计；circleRadii 与 horizontal/verticalSegmentLengths 是最终 SVG 几何及 /1000 归一化比例，可用于复现点/端帽/短线的视觉尺度，但不能仅凭这些频次断言它们属于某个具体数据系列，也不能把 SVG px 反写成同数值的 R/Python size/width 参数。contentBounds/outerWhitespace 为 null 时表示软件刻意没有伪造可疑的 margin 精确值。\n- 用户明确指定的数据语义、参考期、坐标轴含义、统计口径、标注位置等永远高于参考图风格；参考图只能决定“怎么画”，不能改写“画什么”。` },
          { role: 'system', content: '补充可执行动作：多选对象时可以使用 {"type":"align","kind":"left|right|top|bottom|cx|cy"} 调用确定性对齐；使用 {"type":"distribute","axis":"horizontal|vertical"} 调用确定性等距；使用 {"type":"z-order","kind":"forward|backward|front|back"} 调整层级。若当前选择是软件自动合并的线+点数据系列，可用 split-series 真正拆开。需要新增文字可用 add-text；修改当前可编辑文字内容用 set-text；复制当前选择用 duplicate（复制品是 user-owned clone，不继承原数据 lineage；Large Figure 聚合层不要整层复制）；需要新增矩形、圆角矩形、椭圆、三角形、菱形、直线或箭头可用 add-shape。打开本地 SVG 用 open-svg，打开以前保存的项目用 open-project，套用版式模板用 apply-template，挂 CSV/XLSX 用 attach-data，挂参考图用 attach-reference，参考图质检用 visual-review，导出当前 SVG 用 export-svg。独立数据清洗/去重/字段转换/过滤/排序/派生列用 {"type":"transform-data","backend":"r|python","filename":"cleaned-data.csv|xlsx","outputFormat":"csv|xlsx","code":"完整代码"}；代码必须读取 VIB_DATA_PATH 并只把新结果写到 VIB_OUTPUT_DATA_PATH，禁止原地写输入文件；当前没挂数据时先 attach-data。描述统计、相关矩阵、OLS、固定效应、聚类稳健或其他统计分析用 {"type":"run-analysis","backend":"r|python|stata","analysisKind":"descriptive|correlation|ols|fixed-effects|custom","title":"任务名称","modelSpec":{"dependent":"因变量字段","independent":["自变量字段"],"fixedEffects":["企业字段","年份字段"],"clusterBy":["聚类字段"],"standardErrors":"conventional|robust|clustered"},"code":"完整代码"}；回归/固定效应任务必须尽量填写 modelSpec，且字段只能来自当前数据真实列。modelSpec 是跨后端不可变的统计合同：fallback 时可以换 R/Python/Stata，但不能改因变量、自变量、固定效应、聚类维度或标准误类型。代码必须读取完整 VIB_DATA_PATH，并至少向 VIB_OUTPUT_TEXT、VIB_OUTPUT_CSV、VIB_OUTPUT_JSON 之一写出结果 artifact。Stata 通过 : environment 读取这些环境变量；本机没有 Stata 时可改用 R/Python，但不得改变用户指定的模型口径。遇到这些明确操作时优先调用真实动作，不要自己估算或只用文字声称已完成。科研标注层属于后续独立能力，不要把普通形状冒充为已绑定的科研标注。' },
          { role: 'system', content: '画布增量动作可以额外带 targetIds:["obj-id", ...]，用于在当前没有选中对象时精确指定这条动作要修改的对象。用户说“你自己优化 / 自行优化 / 整体优化当前图”时，不要因为当前选择为空就停住；必须根据“当前画布对象概览”和最近人工修改选择真实对象 ID，返回若干保守的增量动作。每条动作只改它自己的 targetIds，禁止整图重生成，也禁止猜不存在的 ID。' },
          ...(syntheticDataGenerationRequested ? [{ role: 'system' as const, content: '用户明确要求生成/预设/模拟一份新数据。不要继续使用当前挂载数据来冒充新数据。必须返回 transform-data 且 dataMode="synthetic"，代码用固定随机种子生成完整新数据并写到 VIB_OUTPUT_DATA_PATH；字段名按用户要求创建。Visual Intent Bridge 是绘图工作流：如果用户没有明确说“只要数据文件/不要出图”，可以在同一事务继续返回一个 generate-figure，读取这次 transform-data 的真实输出 VIB_DATA_PATH 画最简单、最合适的预览图；禁止只在 reply 里说“数据/图已经生成”。' }] : []),
          ...(analysisSyntheticModeRequested ? [{ role: 'system' as const, content: '本轮统计分析应继续使用预设/模拟/合成数据语义，不要切回其他真实数据。若要做回归或统计分析，返回 run-analysis 且 dataMode="synthetic"；代码用固定随机种子生成完整模拟数据并写到 VIB_SYNTHETIC_DATA_PATH，再把真实分析结果写到 VIB_OUTPUT_TEXT/CSV/JSON。若用户是在说“再跑一遍刚才那个”，必须保持最近分析的 modelSpec，不得换因变量、自变量、固定效应、聚类维度或标准误类型。禁止只在聊天里编造结果。' }] : []),
          { role: 'system', content: '若“当前工作上下文”里存在“最近分析”，后续用户说“根据刚才结果出图 / 据此出图 / 可视化刚才回归结果”时，优先复用那次真实分析产物，不要重新估计另一套结果。生成代码可读取 VIB_ANALYSIS_DIR；标准产物存在时分别读取 VIB_ANALYSIS_TEXT、VIB_ANALYSIS_CSV、VIB_ANALYSIS_JSON。只有用户明确要求重新估计模型时，才再次 run-analysis。' },
          ...nextMessages.slice(-20).map((m) => ({ role: m.role, content: m.content.length > 8000 ? `${m.content.slice(0, 8000)}\n[较早长消息已截断]` : m.content })),
          { role: 'user', content: context },
        ],
      })
      let proposal = parseAiProposal(result.content, targetIds, turnDataTable?.columns)
      if (taskPlan && taskPlan.confidence >= 0.78 && proposal?.actions.length) {
        const activePlan = taskPlan
        const allowed = proposal.actions.filter((action) => actionAllowedByTaskPlan(action, activePlan))
        proposal = { ...proposal, actions: orderActionsByTaskPlan(allowed, activePlan) }
      }
      if (plannerChatOnly && proposal?.actions.length) {
        proposal = { ...proposal, actions: [] }
      }
      if (taskPlan?.confidence && taskPlan.confidence >= 0.78 && taskPlan.constraints.reestimate === 'forbid' && proposal?.actions.some((action) => action.type === 'run-analysis')) {
        proposal = { ...proposal, actions: proposal.actions.filter((action) => action.type !== 'run-analysis' || action.artifactCompletion === 'year-fixed-effects-coefficients') }
      }
      const sameTurnArtifactFigureRequired = Boolean(
        taskPlan
        && taskPlan.confidence >= 0.78
        && taskPlan.steps.some((step) => step.type === 'run-analysis')
        && taskPlan.steps.some((step) => step.type === 'figure-from-analysis')
      )
      const sameTurnAnalysis = proposal?.actions.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
      const sameTurnGeneration = proposal?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (sameTurnArtifactFigureRequired && sameTurnAnalysis && sameTurnGeneration && !generationReadsAnalysisArtifacts(sameTurnGeneration)) {
        setAiStage('分析与出图属于同一任务链，正在把最后一步锁定为只读取真实分析产物…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 4600,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '你只负责重写任务链的最后一个绘图动作。前面的 run-analysis 会先真实执行并产生 artifact；你必须返回 exactly one generate-figure action。绘图代码必须实际读取 VIB_ANALYSIS_CSV / VIB_ANALYSIS_TEXT / VIB_ANALYSIS_JSON / VIB_ANALYSIS_DIR 中至少一个，严禁读取 VIB_DATA_PATH，严禁重新清洗原始数据、重新计算描述统计或重新估计模型。优先读取 VIB_ANALYSIS_CSV，并根据运行时真实列名选择合适绘图逻辑；可以对常见分析结果表 schema 做稳健分支，但不能编造结果。Python 最终写 os.environ["VIB_OUTPUT_PATH"] 且设置 matplotlib.rcParams["svg.fonttype"]="none"；R 最终写 Sys.getenv("VIB_OUTPUT_PATH")。只返回合法 JSON：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"r|python","filename":"analysis_result.svg","title":"分析结果图","code":"完整代码"}]}。',
            },
            {
              role: 'user',
              content: `用户请求：${userMessage.content}\n前序分析类型：${sameTurnAnalysis.analysisKind || 'custom'}\n前序分析标题：${sameTurnAnalysis.title || '数据分析'}\n统计合同：${JSON.stringify(sameTurnAnalysis.modelSpec || null)}\n前序分析代码只用于理解可能的输出 schema，禁止复制其中对 VIB_DATA_PATH 的读取：\n${sameTurnAnalysis.code.slice(0, 12000)}`,
            },
          ],
        })
        const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        const artifactGeneration = retried?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
        if (artifactGeneration && generationReadsAnalysisArtifacts(artifactGeneration)) {
          const currentProposal: AiProposal = proposal ?? {
            summary: retried?.summary || '分析完成后将直接读取真实分析产物出图。',
            actions: [],
            targetIds,
          }
          proposal = {
            ...currentProposal,
            targetIds: currentProposal.targetIds || targetIds,
            summary: currentProposal.summary || retried?.summary || '分析完成后将直接读取真实分析产物出图。',
            actions: currentProposal.actions.map((action) => action === sameTurnGeneration ? artifactGeneration : action),
          }
        } else {
          proposal = {
            summary: '前序分析可以真实执行，但这次没有得到“只读分析 artifact”的安全绘图动作，因此 VIB 不会用重新计算原始数据的方式冒充分析结果图。',
            actions: proposal?.actions.filter((action) => action.type !== 'generate-figure') || [],
            targetIds,
          }
          generationRequested = false
        }
      }
      if (plannerAppAction && taskPlan?.confidence && taskPlan.confidence >= 0.78 && taskPlan.steps.length === 1) {
        proposal = {
          summary: taskPlan.goal || '已按你的要求打开对应操作。',
          actions: [{ type: plannerAppAction }],
          targetIds,
        }
      }
      if (genericOlsRequested && genericOlsSpec) {
        proposal = {
          summary: '当前数据只有 x / y，我按 y 为因变量、x 为自变量做普通 OLS；这次不会沿用前面固定效应或聚类设定。',
          actions: [stableGenericOlsAction(genericOlsSpec)],
          targetIds,
        }
      }
      if (replaceDataAttachmentRequested && !dataAttachmentConsumed) {
        proposal = {
          summary: '我会打开文件选择器更换当前数据附件；当前画布保持不变。',
          actions: [{ type: 'attach-data' }],
          targetIds,
        }
      } else if (replaceReferenceAttachmentRequested) {
        proposal = {
          summary: '我会打开文件选择器更换参考图；不会把参考图当成当前 SVG 对象修改。',
          actions: [{ type: 'attach-reference' }],
          targetIds,
        }
      }
      if (analysisThenFigureRequested && lastAnalysisResult?.modelSpec && turnDataTable?.filePath && !dataAttachmentConsumed) {
        const lockedSpec = lastAnalysisResult.modelSpec
        const simpleOls = Boolean(
          lockedSpec.dependent
          && lockedSpec.independent?.length === 1
          && !lockedSpec.fixedEffects?.length
          && !lockedSpec.clusterBy?.length
          && (!lockedSpec.standardErrors || lockedSpec.standardErrors === 'conventional')
        )
        const rerun = simpleOls
          ? stableGenericOlsAction(lockedSpec)
          : stableYearCoefficientAnalysisAction(lockedSpec)
        if (rerun) {
          proposal = {
            summary: '按刚才同一统计口径重新估计一次，再基于这次新产生的真实分析结果出图；不会复用旧结果冒充重估。',
            actions: [{ ...rerun, title: `重新估计：${lastAnalysisResult.title}` }, stableCoefficientFigureAction()],
            targetIds,
          }
        }
      }
      const routedCanvasPlanNeeded = intentRoute?.intent === 'edit_current'
        && intentRoute.confidence >= 0.5
        && Boolean(filePath)
        && !proposal?.actions.some(isCanvasAction)
      if (routedCanvasPlanNeeded) {
        setAiStage('已经理解为“调整当前图”，正在准备一份真实可执行的保守修改方案…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 1800,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '用户的表达比较口语，但意图路由器判断为 edit_current。你现在必须返回 1–4 个真实可执行的当前画布增量 action，不能只给建议，不能 generate-figure。优先做保守、可撤销、不会推翻人工编辑的调整。每条 action 可以带 targetIds，只能使用用户消息提供的真实对象 ID。允许 move/resize/style/group/ungroup/split-series/hide/show/lock/unlock/align/distribute/z-order/add-text/set-text/add-shape。style 动作的样式字段必须叫 patch，不要叫 style，例如 {"type":"style","targetIds":["obj-1"],"patch":{"fill":"#ff0000"}}。非常重要：返回 action 只是在准备“待确认方案”，不等于已经执行。即使用户说“先别动/等我确认/等我说可以”，也必须把准备好的真实 actions 返回；VIB 会负责在确认前不执行它们。若置信度不足以自动执行，也没关系：VIB 会把这些 action 作为待确认方案展示给用户。只返回合法 JSON：{"reply":"一句自然说明，描述准备怎么调整","actions":[...]}。',
            },
            {
              role: 'user',
              content: `用户原话：${userMessage.content}\n路由置信度：${intentRoute?.confidence.toFixed(2)}\n当前画布对象概览：${JSON.stringify(canvasOverviewPayload).slice(0, 12000)}\n最近人工修改：${JSON.stringify(recentEditContext)}`,
            },
          ],
        })
        const corrected = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        if (corrected?.actions.length && corrected.actions.every(isCanvasAction)) proposal = corrected
      }
      const nonDestructiveEdit = isNonDestructiveEditIntent(userMessage.content)
        || (routerExecutionAuthorized && intentRoute?.intent === 'edit_current')
      if (proposal && nonDestructiveEdit && proposal.actions.some((action) => action.type === 'generate-figure')) {
        setAiStage('正在保护你当前的人工修改，并改写成增量优化方案…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 1600,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '用户要求优化/美化当前画布。当前画布包含用户已经亲手做过的修改，这些修改是权威事实。禁止重新生成整张图，禁止 generate-figure。只能返回当前画布可执行的增量动作（move/resize/style/group/ungroup/split-series/hide/show/lock/unlock/undo/redo/align/distribute/z-order/add-text/set-text/add-shape），不能恢复原图。每条画布动作可以带 targetIds:["真实 obj-id"] 精确指定对象；即使当前没有选中对象，只要“当前画布对象概览”给出了足够真实 ID，也应自行挑选保守目标并完成优化，不要要求用户先选中。不要擅自把“优化”改成先做视觉质检；只有用户明确要求质检时才用 visual-review。数据清洗和统计分析都已经有真实 action；禁止说“先清洗/先跑回归”却不给 transform-data / run-analysis 动作。若画布概览不足以安全判断才 actions 留空。只返回合法 JSON。',
            },
            { role: 'user', content: `${userMessage.content}\n\n${context}` },
          ],
        })
        const corrected = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        if (corrected && !corrected.actions.some((action) => action.type === 'generate-figure')) {
          proposal = corrected
        } else {
          proposal = { summary: '我保留了你当前的人工修改，没有执行整图重画。这次模型没有给出安全的增量优化动作；你可以直接指出要调整的对象或效果。', actions: [], targetIds }
        }
      }
      if (yearCoefficientTrendRequested && lastAnalysisResult?.modelSpec) {
        const yearTrendStrategy = resolveFigureBuildStrategy({
          userText: userMessage.content,
          specText: [previousUserMessage, userMessage.content].filter(Boolean).join('\n'),
          semantic: semanticFigureWorkflow.semantic,
          source: 'analysis-artifact',
          analysisKind: lastAnalysisResult.analysisKind,
          hasReferenceContext: Boolean(referenceImage?.observation),
        })
        const emission = yearTrendStrategy.deterministicEmission
        const yearTrendAction: AiFigureAction | undefined = emission ? {
          type: 'generate-figure',
          backend: emission.backend,
          filename: emission.filename,
          title: emission.title,
          code: emission.code,
          emitterId: emission.emitterId,
          semanticContract: yearTrendStrategy.semantic,
          figureSpec: yearTrendStrategy.figureSpec,
          intentResolution,
        } : undefined
        if (yearCoefficientArtifactReady && yearTrendAction) {
          proposal = {
            summary: '直接使用最近真实分析中的年份固定效应系数绘制趋势图，不重新估计模型。',
            actions: [yearTrendAction],
            targetIds,
          }
        } else if (turnDataTable?.filePath && yearTrendAction) {
          const analysis = stableYearCoefficientAnalysisAction(lastAnalysisResult.modelSpec)
          if (analysis) {
            proposal = {
              summary: '最近分析没有保存可直接作图的年份系数，我会按同一份数据和同一统计合同补齐年份固定效应系数，再只读取该结果表出图。',
              actions: [analysis, yearTrendAction],
              targetIds,
            }
          }
        }
      }
      if (yearCoefficientTrendRequested && !yearCoefficientArtifactReady && lastAnalysisResult?.modelSpec && turnDataTable?.filePath && !proposal?.actions.some((action) => action.type === 'run-analysis' && action.title === '补齐年份固定效应系数')) {
        setAiStage('最近分析没有保存年份固定效应系数，正在同一份数据和同一模型口径下补齐系数表…')
        const lockedSpec = lastAnalysisResult.modelSpec
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 6500,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '只返回一个合法 JSON 对象，不要 Markdown，不要代码围栏。用户要“年份固定效应系数趋势图”，但上一轮真实分析 artifact 没有保存年份系数。必须返回 exactly two actions，顺序为 run-analysis 再 generate-figure。第一步不是换模型，而是在同一份 VIB_DATA_PATH 数据上按原 modelSpec 重新执行完全相同的模型，并把可画图的完整系数表写入 VIB_OUTPUT_CSV。优先 Python + pandas + statsmodels。固定效应必须用显式 categorical dummy 方式估计，使年份系数可提取；聚类标准误必须严格按 modelSpec.clusterBy。CSV 必须包含 term,estimate,std_error,ci_low,ci_high 五列；年份固定效应 term 统一写成 year:<实际年份>，并显式补入被省略的基准年份 year:<base>，其 estimate/std_error/ci_low/ci_high 均为 0。主自变量也可保留。严禁用年份均值、预测值或分组均值冒充年份固定效应系数。第二步必须是 generate-figure，且代码只读取 VIB_ANALYSIS_CSV，筛选 term 以 year: 开头的行，横轴年份、纵轴 estimate，画点线和 95% CI；严禁读取 VIB_DATA_PATH 或重新估计。Python matplotlib 必须 svg.fonttype="none"，最终写 VIB_OUTPUT_PATH。JSON 格式：{"reply":"简短说明","actions":[{"type":"run-analysis","backend":"python","analysisKind":"fixed-effects","dataMode":"attached","title":"补齐年份固定效应系数","modelSpec":{"dependent":"y","independent":["x"],"fixedEffects":["firm","year"],"clusterBy":["firm"],"standardErrors":"clustered"},"code":"完整分析代码"},{"type":"generate-figure","backend":"python","filename":"year_fixed_effects.svg","title":"年份固定效应系数趋势图","code":"完整绘图代码"}]}。',
            },
            {
              role: 'user',
              content: `用户请求：${userMessage.content}\n原分析标题：${lastAnalysisResult.title}\n原统计合同 modelSpec：${JSON.stringify(lockedSpec)}\n当前数据字段：${turnDataTable?.columns.join(', ') || '无'}\n当前数据格式：${turnDataTable?.format || '未知'}\n当前工作表：${turnDataTable?.sheetName || '默认/无'}。必须保持 modelSpec 不变。`,
            },
          ],
        })
        const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        const analysis = retried?.actions.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
        const generation = retried?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
        if (analysis && generation && generationReadsAnalysisArtifacts(generation)) {
          proposal = {
            ...retried!,
            actions: [
              {
                ...analysis,
                dataMode: 'attached',
                analysisKind: 'fixed-effects',
                modelSpec: lockedSpec,
                artifactContract: {
                  requiredCsvColumns: ['term', 'estimate', 'std_error', 'ci_low', 'ci_high'],
                  requireAnyTextIncludes: ['year:'],
                },
                artifactCompletion: 'year-fixed-effects-coefficients',
              },
              generation,
            ],
          }
        } else {
          proposal = { summary: '最近分析没有保存年份固定效应系数，而这次模型也没有返回“同模型补齐系数表 → 只读 artifact 出图”的完整动作，因此 VIB 没有用年份均值冒充年份系数。', actions: [], targetIds }
        }
      }
      const proposedGeneration = proposal?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
      if (analysisResultFigureRequested && !generationReadsAnalysisArtifacts(proposedGeneration)) {
        setAiStage('正在把最近真实分析产物转换成可执行绘图动作…')
        const analysisArtifactBrief = lastAnalysisResult?.artifacts
          .slice(0, 6)
          .map((artifact) => `${artifact.name}${artifact.preview ? `\n${artifact.preview.slice(0, 1800)}` : ''}`)
          .join('\n---\n') || '无可读预览'
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 5200,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '只返回一个合法 JSON 对象，不要 Markdown，不要代码围栏。用户要把“已经真实完成的分析结果”直接画成科研图。必须返回 exactly one generate-figure action，禁止 actions=[]，禁止 run-analysis，禁止重新估计模型。优先 backend="python"。格式必须是：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"python","filename":"analysis_result.svg","title":"分析结果图","code":"完整可执行 Python 代码"}]}。代码必须从 os.environ["VIB_ANALYSIS_CSV"] / VIB_ANALYSIS_TEXT / VIB_ANALYSIS_JSON / VIB_ANALYSIS_DIR 中读取现有分析 artifact，至少实际使用其中一个；严禁读取 VIB_DATA_PATH，严禁 statsmodels/sklearn/scipy 回归、lm/ols/feols/xtreg/plm 等重新估计。使用 matplotlib 时设置 svg.fonttype="none"，最终只写 os.environ["VIB_OUTPUT_PATH"]。根据 artifact 的真实列选择合理图型；若是系数结果优先点估计+95%CI，若是描述统计则画最合适的均值/分布摘要比较。不要编造 artifact 中不存在的变量、系数或置信区间。',
            },
            {
              role: 'user',
              content: `用户请求：${userMessage.content}\n最近分析标题：${lastAnalysisResult?.title || ''}\n分析类型：${lastAnalysisResult?.analysisKind || ''}\n统计合同：${JSON.stringify(lastAnalysisResult?.modelSpec || null)}\n可用 artifact：\n${analysisArtifactBrief}`,
            },
          ],
        })
        const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        const generation = retried?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
        if (generation && generationReadsAnalysisArtifacts(generation)) {
          proposal = { ...retried!, actions: [generation] }
        } else {
          proposal = { summary: '最近分析结果是真实存在的，但这次模型没有返回“只读分析 artifact”的可执行绘图动作，因此 VIB 没有重新估计或伪造结果图。', actions: [], targetIds }
        }
      }
      const hasGeneration = proposal?.actions.some((action) => action.type === 'generate-figure')
      if (generationRequested && !analysisResultFigureRequested && !hasGeneration && (filePath || userMessage.content.length >= 12)) {
        setAiStage('已经识别到“生成图”意图，正在补齐可执行绘图动作…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 5200,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '用户明确要求实际生成一张科研图。不要只回复“马上生成”，更不能自己编 SVG/脚本路径。只要当前请求、上一条用户请求、当前数据或最近分析提供了足够信息，必须返回 generate-figure action 和完整可执行 R/Python 代码；R 写入 Sys.getenv("VIB_OUTPUT_PATH")，Python 写入 os.environ["VIB_OUTPUT_PATH"]。如果是“据此出图/系数趋势/回归结果图”等最近分析的可视化，禁止重新估计，优先直接读取 VIB_ANALYSIS_CSV/TEXT/JSON。若是上一条已经明确图型而当前只说“数据你自己预设/随便你”，沿用上一条图型并用固定随机种子数据。只有信息真的不足才允许 actions 为空并明确追问，绝不能声称已生成。只返回合法 JSON。',
            },
            {
              role: 'user',
              content: `当前请求：${userMessage.content}\n上一条用户请求：${previousUserMessage || '无'}\n当前图：${filePath || '无'}\n当前数据字段：${turnDataTable?.columns.join(', ') || '无'}\n最近分析：${analysisContext}`,
            },
          ],
        })
        const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        if (retried?.actions.some((action) => action.type === 'generate-figure')) proposal = retried
        else proposal = retried && !summaryClaimsExecutionWithoutEvidence(retried.summary)
          ? retried
          : { summary: '这次模型没有返回可执行的 generate-figure 动作，因此 VIB 没有伪造图片或文件路径。', actions: [], targetIds }
      }
      const hasSyntheticTransform = proposal?.actions.some((action) => action.type === 'transform-data' && action.dataMode === 'synthetic')
      if (syntheticDataGenerationRequested && !hasSyntheticTransform) {
        setAiStage('已经识别到“生成一份新数据”，正在补齐真实 synthetic 数据动作…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 4200,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '用户明确要求新生成一份模拟/预设数据。不要分析旧数据，不要只在 reply 里列几个数字，也不要声称已生成文件。必须返回 transform-data action，dataMode="synthetic"，backend="r|python"，outputFormat="csv"，代码不得读取 VIB_DATA_PATH，必须用固定随机种子生成完整数据并写到 VIB_OUTPUT_DATA_PATH。字段名和大致结构严格按用户当前要求；用户说“随便你生成”时自行选择合理样本量与关系。只返回合法 JSON：{"reply":"简短说明","actions":[{"type":"transform-data","dataMode":"synthetic","backend":"python","filename":"synthetic-data.csv","outputFormat":"csv","code":"完整代码"}]}。',
            },
            { role: 'user', content: userMessage.content },
          ],
        })
        const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        const transform = retried?.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data')
        if (transform) {
          proposal = { ...retried!, actions: retried!.actions.map((action) => action === transform ? { ...transform, dataMode: 'synthetic' } : action) }
        } else {
          proposal = { summary: '这次模型没有返回可执行的模拟数据动作，因此 VIB 没有伪造数据文件。', actions: [], targetIds }
        }
      }
      const hasAnalysisAction = proposal?.actions.some((action) => action.type === 'run-analysis')
      if (analysisRequested && !hasAnalysisAction) {
        setAiStage('已经识别到统计分析意图，正在补齐真实 run-analysis 动作…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 5200,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: analysisSyntheticModeRequested
                ? `只返回一个合法 JSON 对象，不要 Markdown，不要代码围栏。用户要求真实统计分析并授权使用模拟数据。必须返回 exactly one run-analysis action，禁止 actions=[]。优先 backend="python"；dataMode 必须是 "synthetic"。格式必须是：{"reply":"简短说明","actions":[{"type":"run-analysis","backend":"python","analysisKind":"descriptive|correlation|ols|fixed-effects|custom","dataMode":"synthetic","title":"任务名","modelSpec":{"dependent":"y","independent":["x"],"fixedEffects":["firm","year"],"clusterBy":["firm"],"standardErrors":"clustered"},"code":"完整可执行 Python 代码"}]}。目标统计合同=${JSON.stringify(inferredAnalysisSpec || null)}；若目标合同非 null，modelSpec 必须保持其中已明确的字段不变。代码使用固定随机种子生成满足 modelSpec 的完整模拟数据并写到 os.environ["VIB_SYNTHETIC_DATA_PATH"]；统计必须由 pandas/statsmodels 等本机外部统计库真实执行，不得在代码里硬编码回归结果；至少写 os.environ["VIB_OUTPUT_CSV"] 和 os.environ["VIB_OUTPUT_TEXT"]。固定效应任务要实际估计固定效应；clustered 时按 modelSpec.clusterBy 聚类。禁止在 reply 里先给估计数字，禁止解释为什么不能做。`
                : '只返回一个合法 JSON 对象，不要 Markdown，不要代码围栏。用户明确要求真实统计分析。必须返回 exactly one run-analysis action，禁止 actions=[]，除非数据字段确实无法确定任何可执行规格。格式：{"reply":"简短说明","actions":[{"type":"run-analysis","backend":"r|python|stata","analysisKind":"descriptive|correlation|ols|fixed-effects|custom","dataMode":"attached","title":"任务名","modelSpec":{"dependent":"y","independent":["x"],"fixedEffects":[],"clusterBy":[],"standardErrors":"conventional|robust|clustered"},"code":"完整代码"}]}。代码必须读取完整 VIB_DATA_PATH，并把真实结果写入 VIB_OUTPUT_CSV 和 VIB_OUTPUT_TEXT；不得在聊天里编造统计数字。若当前数据只有 x/y 且用户只说“跑个回归看看”，默认 y~x 的 OLS 并在 reply 说明。',
            },
            {
              role: 'user',
              content: `当前用户请求：${userMessage.content}\n${recentExplicitModelRequest ? `最近一次明确模型口径：${recentExplicitModelRequest}\n` : ''}${recentUserAnalysisRequest && recentUserAnalysisRequest !== recentExplicitModelRequest ? `最近分析请求：${recentUserAnalysisRequest}\n` : ''}当前数据格式：${analysisSyntheticModeRequested ? 'synthetic' : (turnDataTable?.format || '未知')}\n当前工作表：${analysisSyntheticModeRequested ? '无' : (turnDataTable?.sheetName || '默认/无')}\n当前数据字段：${turnDataTable?.columns.join(', ') || '无（本轮使用 synthetic）'}\n本机可用统计后端：${tools.filter((tool) => tool.available).map((tool) => tool.name).join(', ') || '未知'}\n程序侧推断合同：${JSON.stringify(inferredAnalysisSpec || null)}`,
            },
          ],
        })
        const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        const retriedAnalysis = retried?.actions.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
        if (retriedAnalysis) {
          const lockedSpec = lockAnalysisModelSpec(inferredAnalysisSpec, retriedAnalysis.modelSpec)
          proposal = {
            ...retried!,
            actions: retried!.actions.map((action) => action === retriedAnalysis
              ? { ...retriedAnalysis, dataMode: analysisSyntheticModeRequested ? 'synthetic' : (retriedAnalysis.dataMode || 'attached'), modelSpec: lockedSpec }
              : action),
          }
        }
        else if (retried && !summaryClaimsExecutionWithoutEvidence(retried.summary)) proposal = retried
        else proposal = { summary: '这次模型没有返回可验证的 run-analysis 动作，因此 VIB 没有把聊天里的数字当成真实分析结果。请直接重试刚才的分析要求。', actions: [], targetIds }
      }
      if (taskPlan && taskPlan.confidence >= 0.78 && taskPlan.steps.length) {
        const activePlan = taskPlan
        let reconciled = proposal?.actions ? proposal.actions.filter((action) => actionAllowedByTaskPlan(action, activePlan)) : []
        let reconcileFailed = false
        const requirements = summarizeTaskPlanRequirements(activePlan)
        const needsAttachedTransform = requirements.attachedTransform
        const needsSyntheticData = requirements.syntheticData
        const needsAnalysis = requirements.analysis
        const needsArtifactFigure = requirements.artifactFigure
        const needsGenerateNew = requirements.generateNew
        const needsCanvasEdit = requirements.canvasEdit

        for (const step of activePlan.steps.filter((item) => item.type === 'app-action' && item.appAction)) {
          if (!reconciled.some((action) => action.type === step.appAction)) reconciled.push({ type: step.appAction! })
        }

        if (needsSyntheticData) {
          setAiStage('Planner 要求先生成模拟数据，正在补齐独立的 synthetic 数据步骤…')
          const fallbackSynthetic = reconciled.find((action): action is AiDataTransformAction => action.type === 'transform-data' && action.dataMode === 'synthetic')
          let synthetic: AiDataTransformAction | undefined
          for (let builderAttempt = 0; builderAttempt < 2 && !synthetic; builderAttempt += 1) {
            const retry = await window.vib.chatAI({
              provider: aiProvider,
              jsonMode: true,
              thinking: 'disabled',
              maxTokens: 4200,
              temperature: 0,
              messages: buildSyntheticDataMessages({
                userText: userMessage.content,
                goal: activePlan.goal,
                semantic: semanticFigureWorkflow.semantic,
                figureSpec: resolveFigureBuildStrategy({
                  userText: userMessage.content,
                  specText: [previousUserMessage, activePlan.goal, userMessage.content].filter(Boolean).join('\n'),
                  semantic: semanticFigureWorkflow.semantic,
                  source: 'synthetic',
                }).figureSpec,
                previousFigureRequest: isGenerationFollowup(userMessage.content, previousUserMessage) ? previousUserMessage : undefined,
                plannerSteps: activePlan.steps.filter((step) => step.type === 'synthetic-data'),
                requireConfirmation: activePlan.constraints.requireConfirmation,
                attempt: builderAttempt,
              }),
            })
            const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
            const candidate = retried?.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data' && action.dataMode === 'synthetic')
            if (candidate && !syntheticTransformContractIssue(candidate)) synthetic = candidate
          }
          if (synthetic) {
            reconciled = reconciled.filter((action) => !(action.type === 'transform-data' && action.dataMode === 'synthetic'))
            reconciled.push(synthetic)
          }
          else if (!fallbackSynthetic || syntheticTransformContractIssue(fallbackSynthetic)) reconcileFailed = true
        }

        if (!reconcileFailed && needsCanvasEdit && !reconciled.some(isCanvasAction)) {
          setAiStage('Planner 要求调整当前图，正在补齐真实可执行的增量画布动作…')
          const retry = await window.vib.chatAI({
            provider: aiProvider,
            jsonMode: true,
            thinking: 'disabled',
            maxTokens: 2800,
            temperature: 0,
            messages: [
              {
                role: 'system',
                content: '你只负责 Planner 计划中的“修改当前画布”步骤。必须返回 1–4 个真实可执行 canvas actions，禁止 generate-figure、run-analysis、transform-data、app action。允许 move/resize/style/shape/group/ungroup/split-series/hide/show/lock/unlock/undo/redo/duplicate/align/distribute/z-order/add-text/set-text/add-shape。每条动作可带 targetIds，只能使用用户提供的当前画布对象概览里真实存在的 ID。重要：同一个修改作用于多个对象时，必须合并成“一条 action + 多个 targetIds”，禁止为每个对象复制一条相同 action。style 动作必须使用 patch 字段，禁止写 style 字段，例如 {"type":"style","targetIds":["obj-1","obj-2"],"patch":{"fill":"#ff0000"}}。用户要求改数据点颜色时，应对真实 point/circle 数据对象做一条 style action，并把所有目标点 ID 放进 targetIds；不要移动它们或修改网格。返回 action 只是准备待确认方案，不等于执行；如果上下文写着 requireConfirmation=true，或用户说“先别动/等我确认/等我说可以”，仍然必须返回真实 actions，VIB 会保证确认前不执行。保持当前画布与人工修改，不整图重生成。只返回合法 JSON：{"reply":"简短说明","actions":[...]}。',
              },
              {
                role: 'user',
                content: `用户原话：${userMessage.content}\nPlanner 编辑步骤：${JSON.stringify(activePlan.steps.filter((step) => step.type === 'edit-current'))}\n是否需要确认后再执行：${activePlan.constraints.requireConfirmation}\n当前画布对象概览：${JSON.stringify(canvasOverviewPayload).slice(0, 14000)}\n最近人工修改：${JSON.stringify(recentEditContext)}`,
              },
            ],
          })
          const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
          const canvas = retried?.actions.filter(isCanvasAction) || []
          if (canvas.length) reconciled.push(...canvas.slice(0, 4))
          else reconcileFailed = true
        }

        if (needsAttachedTransform && !reconciled.some((action) => action.type === 'transform-data' && action.dataMode !== 'synthetic')) {
          setAiStage('Planner 要求先处理数据，正在补齐独立的数据变换步骤…')
          const retry = await window.vib.chatAI({
            provider: aiProvider,
            jsonMode: true,
            thinking: 'disabled',
            maxTokens: 4200,
            temperature: 0,
            messages: [
              {
                role: 'system',
                content: '你只负责 Planner 计划中的“数据变换”步骤。必须返回 exactly one transform-data action，禁止 run-analysis、generate-figure、聊天式假执行。dataMode="attached"，代码只读 VIB_DATA_PATH，把新的完整结果写到 VIB_OUTPUT_DATA_PATH，严禁覆盖原始文件。只执行用户要求的数据清洗/去重/缺失处理/字段变换，不要顺手做统计分析或绘图。输入是 CSV/XLSX 时按扩展名正确读取；若有 VIB_DATA_SHEET 要尊重工作表。优先 Python。返回 action 只是准备可执行方案，不等于现在执行；即使用户说等确认/先别执行，也必须返回真实 action，VIB 会用 requireConfirmation gate 阻止确认前执行。这是 json 输出协议。必须严格使用这个 envelope，不得返回顶层 type、operations、output、伪代码或纯方案：{"reply":"简短说明","actions":[{"type":"transform-data","dataMode":"attached","backend":"python","filename":"cleaned-data.csv","outputFormat":"csv","code":"完整可执行 Python 代码"}]}。若输入是 XLSX 且需要保留工作簿，可把 outputFormat 改为 xlsx 并使用正确的 Excel reader/writer。',
              },
              {
                role: 'user',
                content: `用户原话：${userMessage.content}\nPlanner 变换步骤：${JSON.stringify(activePlan.steps.filter((step) => step.type === 'transform-data'))}\n是否只准备待确认方案：${activePlan.constraints.requireConfirmation}\n当前数据格式：${turnDataTable?.format || '未知'}\n当前工作表：${turnDataTable?.sheetName || '默认/无'}\n当前字段：${turnDataTable?.columns.join(', ') || '无'}`,
              },
            ],
          })
          const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
          const transform = retried?.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data' && action.dataMode !== 'synthetic')
          if (transform) reconciled.push(transform)
          else reconcileFailed = true
        }

        if (!reconcileFailed && needsAnalysis && !reconciled.some((action) => action.type === 'run-analysis')) {
          setAiStage('Planner 要求继续分析，正在补齐独立的真实分析步骤…')
          const retry = await window.vib.chatAI({
            provider: aiProvider,
            jsonMode: true,
            thinking: 'disabled',
            maxTokens: 5200,
            temperature: 0,
            messages: [
              {
                role: 'system',
                content: '你只负责 Planner 计划中的“统计分析”步骤。必须返回 exactly one run-analysis action，禁止 transform-data、generate-figure。若前面存在 transform-data，执行层会自动把变换后的工作副本作为 VIB_DATA_PATH 传给你，所以不要重复实现清洗。代码必须读取完整 VIB_DATA_PATH，并至少写 VIB_OUTPUT_CSV 与 VIB_OUTPUT_TEXT。analysisKind 必须符合用户要求；描述统计就只做描述统计，回归则尊重明确的 modelSpec。不要编造结果。返回 action 只是准备可执行方案，不等于现在执行；即使用户说等确认/先别执行，也必须返回真实 action，VIB 会用 requireConfirmation gate 阻止确认前执行。这是 json 输出协议。必须严格使用这个 envelope，不得返回顶层 type、steps、operations、伪代码或纯方案：{"reply":"简短说明","actions":[{"type":"run-analysis","backend":"python","analysisKind":"descriptive|correlation|ols|fixed-effects|custom","dataMode":"attached","title":"任务名","modelSpec":{"dependent":"y","independent":["x"],"fixedEffects":[],"clusterBy":[],"standardErrors":"conventional"},"code":"完整可执行 Python 代码"}]}。modelSpec 只有在语义适用时填写真实字段。',
              },
              {
                role: 'user',
                content: `用户原话：${userMessage.content}\nPlanner 分析步骤：${JSON.stringify(activePlan.steps.filter((step) => step.type === 'run-analysis'))}\n是否只准备待确认方案：${activePlan.constraints.requireConfirmation}\n当前字段：${turnDataTable?.columns.join(', ') || '无'}\n程序侧统计合同：${JSON.stringify(inferredAnalysisSpec || null)}\n当前数据格式：${turnDataTable?.format || '未知'}`,
              },
            ],
          })
          const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
          const analysis = retried?.actions.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
          if (analysis) reconciled.push(analysis)
          else reconcileFailed = true
        }

        if (!reconcileFailed && needsArtifactFigure) {
          const analysisForFigure = reconciled.find((action): action is AiAnalysisAction => action.type === 'run-analysis')
          const artifactFigureText = [previousUserMessage, activePlan.goal, userMessage.content].filter(Boolean).join('\n')
          const artifactBuildStrategy = resolveFigureBuildStrategy({
            userText: userMessage.content,
            specText: artifactFigureText,
            semantic: semanticFigureWorkflow.semantic,
            source: 'analysis-artifact',
            analysisKind: analysisForFigure?.analysisKind || lastAnalysisResult?.analysisKind,
            hasReferenceContext: Boolean(referenceImage?.observation),
          })
          const artifactFigureSemantic = artifactBuildStrategy.semantic
          const artifactFigureSpec = artifactBuildStrategy.figureSpec
          const deterministicEmission = artifactBuildStrategy.deterministicEmission
          if (!analysisForFigure && !lastAnalysisResult) {
            reconcileFailed = true
          } else if (deterministicEmission) {
            setAiStage('FigureSpec 已完整，正在使用确定性 renderer 生成结果图步骤…')
            reconciled = reconciled.filter((action) => action.type !== 'generate-figure')
            reconciled.push({
              type: 'generate-figure',
              backend: deterministicEmission.backend,
              filename: deterministicEmission.filename,
              title: deterministicEmission.title,
              code: deterministicEmission.code,
              emitterId: deterministicEmission.emitterId,
              semanticContract: artifactFigureSemantic,
              figureSpec: artifactFigureSpec,
              intentResolution,
            })
          } else {
            const existingGeneration = reconciled.find((action): action is AiFigureAction => action.type === 'generate-figure')
            if (!existingGeneration || !generationReadsAnalysisArtifacts(existingGeneration)) {
              setAiStage('Planner 要求最后基于分析结果出图，正在补齐只读 artifact 的绘图步骤…')
              const retry = await window.vib.chatAI({
                provider: aiProvider,
                jsonMode: true,
                thinking: 'disabled',
                maxTokens: 4600,
                temperature: 0,
                messages: [
                  {
                    role: 'system',
                    content: '你只负责 Planner 计划中的“基于分析结果出图”步骤。必须返回 exactly one generate-figure action。前序 run-analysis 会先真实执行并提供 VIB_ANALYSIS_CSV/TEXT/JSON/DIR。绘图代码必须实际读取至少一个 VIB_ANALYSIS_*，严禁 VIB_DATA_PATH，严禁重新清洗数据、重新计算描述统计、重新估计模型。优先读取 VIB_ANALYSIS_CSV，根据运行时真实列名做稳健绘图。最终只写 VIB_OUTPUT_PATH；Python 设置 svg.fonttype="none"。返回 action 只是准备可执行方案，不等于现在执行；即使用户说等确认/先别执行，也必须返回真实 action，VIB 会用 requireConfirmation gate 阻止确认前执行。这是 json 输出协议。必须严格使用这个 envelope：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"python","filename":"analysis_result.svg","title":"分析结果图","code":"完整可执行 Python 代码"}]}。不得返回顶层 type、steps、operations 或纯方案。',
                  },
                  {
                    role: 'user',
                    content: `用户原话：${userMessage.content}\nPlanner 出图步骤：${JSON.stringify(activePlan.steps.filter((step) => step.type === 'figure-from-analysis'))}\n是否只准备待确认方案：${activePlan.constraints.requireConfirmation}\n前序分析类型：${analysisForFigure?.analysisKind || lastAnalysisResult?.analysisKind || 'custom'}\n前序分析标题：${analysisForFigure?.title || lastAnalysisResult?.title || '数据分析'}\n统计合同：${JSON.stringify(analysisForFigure?.modelSpec || lastAnalysisResult?.modelSpec || null)}\nFigureSpec：${JSON.stringify(artifactFigureSpec)}\nFigureSpec 是程序侧执行合同：默认不允许整图/总标题；analysis-artifact 出图只能读取 VIB_ANALYSIS_*，不能读取 VIB_DATA_PATH；若合同要求 CI/零线必须真实绘出。\n${analysisForFigure ? `前序分析代码仅用于理解输出 schema，不得复制其数据读取：\n${analysisForFigure.code.slice(0, 12000)}` : `最近分析产物：${lastAnalysisResult?.artifacts.map((artifact) => artifact.name).join(', ') || '未知'}`}`,
                  },
                ],
              })
              const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
              const generation = retried?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
              if (generation && generationReadsAnalysisArtifacts(generation)) {
                reconciled = reconciled.filter((action) => action.type !== 'generate-figure')
                reconciled.push({
                  ...generation,
                  semanticContract: artifactFigureSemantic,
                  figureSpec: artifactFigureSpec,
                  intentResolution: generation.intentResolution || intentResolution,
                })
              } else reconcileFailed = true
            }
          }
        }

        const syntheticBeforeGenerateNew = activePlan.steps.findIndex((step) => step.type === 'synthetic-data') >= 0
          && activePlan.steps.findIndex((step) => step.type === 'synthetic-data') < activePlan.steps.findIndex((step) => step.type === 'generate-new')
        const generateNewUsesCurrentData = activePlan.steps.find((step) => step.type === 'generate-new')?.source === 'current-data'
        const semanticFigureText = [previousUserMessage, activePlan.goal, userMessage.content].filter(Boolean).join('\n')
        const generateNewSource = syntheticBeforeGenerateNew ? 'synthetic' : generateNewUsesCurrentData ? 'current-data' : 'self-contained'
        const generateNewBuildStrategy = resolveFigureBuildStrategy({
          userText: userMessage.content,
          specText: semanticFigureText,
          semantic: semanticFigureWorkflow.semantic,
          source: generateNewSource,
          hasReferenceContext: Boolean(referenceImage?.observation),
        })
        const generateNewFigureSpec = generateNewBuildStrategy.figureSpec
        const deterministicGenerateNewEmission = generateNewBuildStrategy.deterministicEmission
        const syntheticForGenerate = reconciled.find((action): action is AiDataTransformAction => action.type === 'transform-data' && action.dataMode === 'synthetic')
        const existingGenerateNew = reconciled.find((action): action is AiFigureAction => action.type === 'generate-figure')
        const generateNewNeedsDataContractRepair = Boolean(
          existingGenerateNew
          && (
            (syntheticBeforeGenerateNew && !generationConsumesTransformOutput(existingGenerateNew, syntheticForGenerate, semanticFigureWorkflow.semantic))
            || (generateNewUsesCurrentData && !generationReadsCurrentData(existingGenerateNew))
          )
        )
        if (!reconcileFailed && needsGenerateNew && (syntheticBeforeGenerateNew || !existingGenerateNew || generateNewNeedsDataContractRepair || Boolean(deterministicGenerateNewEmission))) {
          let generation: AiFigureAction | undefined
          if (deterministicGenerateNewEmission && (syntheticBeforeGenerateNew ? Boolean(syntheticForGenerate) : generateNewUsesCurrentData)) {
            setAiStage('FigureSpec 已完整，正在使用确定性 renderer 生成新图步骤…')
            generation = {
              type: 'generate-figure',
              backend: deterministicGenerateNewEmission.backend,
              filename: deterministicGenerateNewEmission.filename,
              title: deterministicGenerateNewEmission.title,
              code: deterministicGenerateNewEmission.code,
              emitterId: deterministicGenerateNewEmission.emitterId,
              semanticContract: semanticFigureWorkflow.semantic,
              figureSpec: generateNewFigureSpec,
              intentResolution,
            }
          } else {
            setAiStage('Planner 要求生成一张新图，正在补齐独立的 generate-figure 步骤…')
          }
          for (let builderAttempt = 0; builderAttempt < 2 && !generation; builderAttempt += 1) {
            const retry = await window.vib.chatAI({
              provider: aiProvider,
              jsonMode: true,
              thinking: 'disabled',
              maxTokens: 5200,
              temperature: 0,
              messages: buildFigureMessages({
                userText: userMessage.content,
                goal: activePlan.goal,
                semantic: semanticFigureWorkflow.semantic,
                figureSpec: generateNewFigureSpec,
                previousFigureRequest: isGenerationFollowup(userMessage.content, previousUserMessage) ? previousUserMessage : undefined,
                plannerSteps: activePlan.steps.filter((step) => step.type === 'generate-new'),
                requireConfirmation: activePlan.constraints.requireConfirmation,
                source: generateNewSource,
                syntheticOutput: syntheticForGenerate ? {
                  filename: syntheticForGenerate.filename || 'synthetic-data.csv',
                  format: syntheticForGenerate.outputFormat || 'csv',
                  code: syntheticForGenerate.code,
                } : undefined,
                canvasOverview: canvasOverviewPayload,
                dataColumns: turnDataTable?.columns || [],
                attempt: builderAttempt,
              }),
            })
            const retried = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
            const candidate = retried?.actions.find((action): action is AiFigureAction => action.type === 'generate-figure')
            if (candidate) {
              if (syntheticBeforeGenerateNew && syntheticForGenerate && generationConsumesTransformOutput(candidate, syntheticForGenerate, semanticFigureWorkflow.semantic)) generation = candidate
              else if (!syntheticBeforeGenerateNew && generateNewUsesCurrentData && generationReadsCurrentData(candidate)) generation = candidate
              else if (!syntheticBeforeGenerateNew && !generateNewUsesCurrentData) generation = candidate
            }
          }
          if (generation && (
            (syntheticBeforeGenerateNew && syntheticForGenerate && generationConsumesTransformOutput(generation, syntheticForGenerate, semanticFigureWorkflow.semantic))
            || (!syntheticBeforeGenerateNew && generateNewUsesCurrentData && generationReadsCurrentData(generation))
            || (!syntheticBeforeGenerateNew && !generateNewUsesCurrentData)
          )) {
            reconciled = reconciled.filter((action) => action.type !== 'generate-figure')
            reconciled.push(generation)
          }
          else if (!existingGenerateNew || generateNewNeedsDataContractRepair) reconcileFailed = true
        }

        if (!reconcileFailed) {
          reconciled = reconciled.map((action) => {
            if (action.type !== 'generate-figure') return action
            const figureSource = generationReadsAnalysisArtifacts(action)
              ? 'analysis-artifact'
              : generationReadsCurrentData(action)
                ? (syntheticBeforeGenerateNew ? 'synthetic' : 'current-data')
                : 'self-contained'
            return ensureFigureRuntimeContract(action, {
              userText: userMessage.content,
              previousUserText: previousUserMessage,
              semantic: action.semanticContract || semanticFigureWorkflow.semantic,
              workflowSource: figureSource === 'synthetic'
                ? 'synthetic'
                : figureSource === 'current-data'
                  ? 'current-data'
                  : figureSource === 'analysis-artifact'
                    ? 'analysis-artifact'
                    : 'none',
              intentResolution,
            })
          })
        }

        if (reconcileFailed) {
          proposal = {
            summary: 'Planner 已理解这是一条多步任务，但执行前校验发现至少一个必要步骤没有形成可验证 action，因此 VIB 没有半途执行或用其他步骤冒充。请直接重试刚才这句话。',
            actions: [],
            targetIds,
          }
        } else {
          const requiredTypes = activePlan.steps.filter((step) => step.type !== 'chat')
          const complete = requiredTypes.every((step) => {
            if (step.type === 'transform-data') return reconciled.some((action) => action.type === 'transform-data' && action.dataMode !== 'synthetic')
            if (step.type === 'synthetic-data') return reconciled.some((action) => action.type === 'transform-data' && action.dataMode === 'synthetic')
            if (step.type === 'run-analysis') return reconciled.some((action) => action.type === 'run-analysis')
            if (step.type === 'figure-from-analysis') return reconciled.some((action) => action.type === 'generate-figure' && generationReadsAnalysisArtifacts(action))
            if (step.type === 'generate-new') {
              const generation = reconciled.find((action): action is AiFigureAction => action.type === 'generate-figure')
              if (!generation) return false
              if (syntheticBeforeGenerateNew) return Boolean(syntheticForGenerate && generationConsumesTransformOutput(generation, syntheticForGenerate, semanticFigureWorkflow.semantic))
              if (generateNewUsesCurrentData) return generationReadsCurrentData(generation)
              return true
            }
            if (step.type === 'edit-current') return reconciled.some(isCanvasAction)
            if (step.type === 'app-action') return Boolean(step.appAction && reconciled.some((action) => action.type === step.appAction))
            return true
          })
          proposal = complete
            ? {
                ...(proposal || { summary: activePlan.goal, targetIds }),
                summary: needsSyntheticData
                  ? activePlan.goal
                  : activePlan.steps.some((step) => step.type !== 'chat') && !proposal?.actions.length
                  ? activePlan.goal
                  : (proposal?.summary || activePlan.goal),
                actions: orderActionsByTaskPlan(reconciled, activePlan),
                targetIds,
              }
            : { summary: 'Planner 任务步骤没有完整落成可执行 action，因此本轮没有执行。请直接重试。', actions: [], targetIds }
        }
      }
      if (proposal && !proposal.actions.length && summaryClaimsExecutionWithoutEvidence(proposal.summary)) {
        setAiStage('模型只给了执行计划，正在要求它返回真实动作或明确能力边界…')
        const retry = await window.vib.chatAI({
          provider: aiProvider,
          jsonMode: true,
          thinking: 'disabled',
          maxTokens: 1400,
          temperature: 0,
          messages: [
            {
              role: 'system',
              content: '你上一轮只说了“我来做/正在做/先做某事”，但 actions 为空，这在 Visual Intent Bridge 中属于错误。现在必须二选一：A. 返回至少一个真实支持的 action；B. 明确告诉用户当前版本不能直接执行该动作，并给可执行替代路径。支持的画布 action 只有 move/resize/style/shape/group/ungroup/split-series/hide/show/lock/unlock/undo/redo/duplicate/align/distribute/z-order/add-text/set-text/add-shape；另有 replay-r、generate-figure、transform-data、run-analysis、save-project、save-template、open-project、apply-template、open-svg、attach-data、attach-reference、visual-review、export-svg。transform-data 可带 dataMode="attached|synthetic"：attached 读取 VIB_DATA_PATH，synthetic 用固定随机种子直接生成新数据到 VIB_OUTPUT_DATA_PATH。run-analysis 可带 dataMode="attached|synthetic"；attached 读取 VIB_DATA_PATH，synthetic 用固定随机种子生成完整模拟数据并写 VIB_SYNTHETIC_DATA_PATH，同时写 VIB_OUTPUT_TEXT/CSV/JSON artifact。禁止再次写“我现在开始/我来处理”而不给动作。只返回合法 JSON：{"reply":"...","actions":[]}.',
            },
            ...nextMessages.slice(-6).map((m) => ({ role: m.role, content: m.content.length > 4000 ? `${m.content.slice(0, 4000)}\n[截断]` : m.content })),
            { role: 'user', content: context },
          ],
        })
        const corrected = parseAiProposal(retry.content, targetIds, turnDataTable?.columns)
        if (corrected && (corrected.actions.length || !summaryClaimsExecutionWithoutEvidence(corrected.summary))) proposal = corrected
        else proposal = { summary: capabilityBoundaryReply(nextMessages.slice(-4).map((message) => message.content).join('\n')), actions: [], targetIds }
      }
      if (plannerRequiresConfirmation && proposal?.actions.some((action) => action.type === 'transform-data' && action.dataMode !== 'synthetic')) {
        const pendingTransform = proposal.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data' && action.dataMode !== 'synthetic')
        if (pendingTransform) {
          setAiStage('正在核对待确认的数据方案与真实执行代码是否一致…')
          const audit = await window.vib.chatAI({
            provider: aiProvider,
            jsonMode: true,
            thinking: 'disabled',
            maxTokens: 4600,
            temperature: 0,
            messages: [
              {
                role: 'system',
                content: '你是待确认数据变换的 consistency auditor，没有执行权。必须返回 exactly one transform-data action，并让用户可见 reply 与 code 完全一致。这是 json 输出协议，只返回：{"reply":"准确描述这段代码确认后会执行的每一项数据变换，不得承诺代码没有实现的操作","actions":[{"type":"transform-data","dataMode":"attached","backend":"python|r","filename":"cleaned-data.csv|xlsx","outputFormat":"csv|xlsx","code":"完整可执行代码"}]}。代码只读 VIB_DATA_PATH，把新工作副本写到 VIB_OUTPUT_DATA_PATH，严禁覆盖原文件。你会收到“当前可见方案 + 当前代码 + 用户原话 + 数据预览”。若当前可见方案明确承诺了某个安全且可执行的操作，但当前代码遗漏了它，优先修代码来兑现已准备展示给用户的方案；只有某项承诺确实不安全、无法从当前数据可靠实现或明显违背用户原话时，才允许从最终 reply 中移除。反过来，当前代码若包含可见方案没有承诺、用户也没有要求的重要数据变换，优先从 code 中删除这些额外变换，而不是扩大 reply 去迁就旧代码；禁止自行新增新的清洗策略（例如把“删除缺失”改成“中位数填补”、额外排序、重命名字段）来替代已经明确的方案。最终 reply 只用面向用户的语言列出确认后真正会执行的操作与预期影响，禁止出现“原方案、当前代码、未实现、auditor、审计”等内部过程措辞。禁止统计分析、绘图或额外数据加工。输入 CSV/XLSX 要使用正确 reader；有 VIB_DATA_SHEET 时尊重工作表。',
              },
              {
                role: 'user',
                content: `用户原话：${userMessage.content}\n当前待确认可见方案：${proposal.summary}\n当前 transform backend：${pendingTransform.backend}\n当前 transform code：\n${pendingTransform.code.slice(0, 14000)}\n当前数据上下文：\n${dataContext.slice(0, 6000)}\n当前格式：${turnDataTable?.format || '未知'}\n当前工作表：${turnDataTable?.sheetName || '默认/无'}。请只修“方案说明与真实代码一致性”，不要改变用户任务域。`,
              },
            ],
          })
          const audited = parseAiProposal(audit.content, targetIds, turnDataTable?.columns)
          const auditedTransform = audited?.actions.find((action): action is AiDataTransformAction => action.type === 'transform-data' && action.dataMode !== 'synthetic')
          if (audited && auditedTransform) {
            proposal = {
              ...proposal,
              summary: audited.summary || proposal.summary,
              actions: proposal.actions.map((action) => action === pendingTransform ? auditedTransform : action),
            }
          } else {
            proposal = {
              summary: '待确认的数据方案与执行代码没有通过一致性校验，因此 VIB 没有把这份方案交给你确认。请直接重试刚才的要求。',
              actions: [],
              targetIds,
            }
          }
        }
      }
      if (proposal) {
        proposal = {
          ...proposal,
          actions: proposal.actions.map((action) => {
            if (action.type !== 'generate-figure') return action
            return ensureFigureRuntimeContract(action, {
              userText: userMessage.content,
              previousUserText: previousUserMessage,
              semantic: semanticFigureWorkflow.semantic,
              workflowSource: semanticFigureWorkflow.source,
              intentResolution,
            })
          }),
        }
        if (turnDataOverride) proposal = { ...proposal, dataOverride: turnDataOverride }
        proposal = { ...proposal, runId: ensureSemanticRunId(proposal.runId) }
        const finalProposal = proposal
        const confirmationSplit = splitActionsAtStepConfirmation({
          actions: finalProposal.actions,
          plan: taskPlan,
          wholePlanRequiresConfirmation: plannerRequiresConfirmation,
        })
        if (confirmationSplit) {
          const pendingProposal: AiProposal = {
            ...finalProposal,
            summary: '前面的步骤已经完成。后续步骤已准备好，等你确认后直接执行，不会重新让 AI 规划。',
            actions: confirmationSplit.pendingActions,
            dataOverride: confirmationSplit.prefixChangedData ? undefined : finalProposal.dataOverride,
          }
          if (confirmationSplit.prefixActions.length) {
            const prefixSucceeded = await applyAiProposal({
              ...finalProposal,
              summary: '先完成你要求在确认前执行的步骤。',
              actions: confirmationSplit.prefixActions,
            }, { auto: true, dataOverride: turnDataOverride, preservePending: pendingProposal })
            if (!prefixSucceeded) {
              setAiProposal(null)
              appendMessage({ role: 'assistant', content: '确认前的步骤没有全部成功，因此后续步骤没有进入待确认状态。先处理上面的失败原因，再继续。' })
              return
            }
          }
          setAiProposal(pendingProposal)
          appendMessage({ role: 'assistant', content: pendingProposal.summary })
          return
        }
        // Conversational replies and clarification questions do not need an empty
        // proposal card. Safe, explicit actions execute immediately; only actions
        // that still need a user confirmation remain as a pending proposal.
        if (finalProposal.actions.length && !plannerRequiresConfirmation && shouldAutoExecuteProposal(finalProposal, userMessage.content, generationRequested || syntheticDataGenerationRequested, analysisRequested, routerCanvasAuthorized, routerDataAuthorized, routerAppAuthorized)) {
          setAiProposal(null)
          await applyAiProposal(finalProposal, { auto: true, dataOverride: turnDataOverride })
        } else {
          const pendingProposal = finalProposal.actions.length ? finalProposal : null
          aiProposalRef.current = pendingProposal
          setAiProposal(pendingProposal)
          setMessages((current) => [...current, { role: 'assistant', content: finalProposal.summary }])
        }
      } else {
        const recoveredReply = extractVisibleReplyFromMalformedAiJson(result.content || '')
        const safeRawReply = sanitizeUnverifiedExecutionClaims(result.content || '')
        setMessages((current) => [...current, {
          role: 'assistant',
          content: recoveredReply || (/[{[]/.test(result.content || '') && /"actions"\s*:/.test(result.content || '')
            ? '模型返回了结构化方案，但格式损坏，VIB 没有执行其中代码。请直接重试刚才的指令，我会重新要求模型返回合法方案。'
            : safeRawReply || '这次模型没有返回有效正文，请再试一次快速模式。'),
        }])
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      const lower = detail.toLowerCase()
      const content = lower.includes('maximum context length') || lower.includes('requested') && lower.includes('tokens')
        ? `DeepSeek 已连接，但这次发送的工作上下文过大，超过模型长度限制。软件现在会自动压缩大规模对象选择和较长历史消息；请直接重试刚才的指令。\n\n${detail}`
        : lower.includes('401') || lower.includes('authentication') || lower.includes('api key')
          ? `AI 服务已连到服务器，但凭据校验失败。请打开“模型配置”检查 API Key / Base URL。\n\n${detail}`
          : lower.includes('fetch') || lower.includes('econn') || lower.includes('network') || lower.includes('timeout')
            ? `AI 服务连接失败，请检查网络、Base URL 或服务状态。\n\n${detail}`
            : `AI 请求失败，但这不等于 API 未连接。\n\n${detail}`
      setMessages((current) => [...current, { role: 'assistant', content }])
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
  const analysisCsvArtifact = lastAnalysisResult?.artifacts.find((artifact) => artifact.extension === '.csv' && artifact.preview)
  const analysisCsvTable = analysisCsvArtifact?.preview ? parseCsvPreviewTable(analysisCsvArtifact.preview) : null

  return (
    <div className={`app-shell theme-lab-glass${focusMode ? ' focus-mode' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><img src={logoUrl} alt="Visual Intent Bridge logo" /></div>
          <div><strong>Visual Intent Bridge</strong><span>视觉意图编辑器 · v0.1.6</span></div>
        </div>
        <div className="toolbar">
          <div className="toolbar-cluster toolbar-cluster-main">
            <button className="toolbar-primary" title="打开一张 SVG 图" onClick={openSvg}><FolderOpen size={14} /> 打开图</button>
            <div className="insert-menu-wrap">
              <button className={insertMenuOpen ? 'active' : ''} title="插入文字、形状、线条或箭头" onClick={() => setInsertMenuOpen((value) => !value)}><Plus size={14} /> 插入 <ChevronDown size={12} /></button>
              {insertMenuOpen && (
                <div className="insert-menu">
                  <strong>文字</strong>
                  <button aria-label="插入文本框" onClick={() => { issueCommand({ type: 'insert-text', text: '双击编辑文字' }); setInsertMenuOpen(false) }}><Type size={14} /> 文本框</button>
                  <strong>基础形状</strong>
                  <button aria-label="插入矩形" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'rect' }); setInsertMenuOpen(false) }}><Square size={14} /> 矩形</button>
                  <button aria-label="插入圆角矩形" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'round-rect' }); setInsertMenuOpen(false) }}><Square size={14} /> 圆角矩形</button>
                  <button aria-label="插入椭圆" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'ellipse' }); setInsertMenuOpen(false) }}><Circle size={14} /> 椭圆</button>
                  <button aria-label="插入三角形" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'triangle' }); setInsertMenuOpen(false) }}><span className="shape-glyph">△</span> 三角形</button>
                  <button aria-label="插入菱形" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'diamond' }); setInsertMenuOpen(false) }}><span className="shape-glyph">◇</span> 菱形</button>
                  <strong>线条</strong>
                  <button aria-label="插入直线" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'line' }); setInsertMenuOpen(false) }}><Minus size={14} /> 直线</button>
                  <button aria-label="插入箭头" onClick={() => { issueCommand({ type: 'insert-shape', shape: 'arrow' }); setInsertMenuOpen(false) }}><span className="shape-glyph">→</span> 箭头</button>
                  <small>标注会作为单独的科研注释层加入，后续可绑定对象/区域并交给 AI 理解。</small>
                </div>
              )}
            </div>
          </div>
          <div className="toolbar-cluster toolbar-cluster-project">
            <button title="保存当前这张图的编辑项目，之后继续从这里工作" onClick={saveIntent}><Save size={14} /> 保存项目</button>
            <button title="打开以前保存的编辑项目，继续同一张图" onClick={openIntent}><Braces size={14} /> 打开项目</button>
            <button title="把当前布局做成可复用模板，给同系列图使用" onClick={saveTemplate}><Save size={14} /> 做成模板</button>
            <button title="把以前保存的模板套到当前同系列图，只迁移布局结构" onClick={openTemplate}><Braces size={14} /> 套用模板</button>
          </div>
          <div className="toolbar-cluster toolbar-cluster-output">
            <button title="让 R 根据当前调整重新输出正式 SVG" onClick={replayWithR}><Wrench size={14} /> R 出图</button>
            <button className="toolbar-output" title="直接导出当前编辑后的 SVG" onClick={exportSvg}><Download size={14} /> 导出图</button>
          </div>
          <div className="toolbar-cluster toolbar-cluster-zoom">
            <button title="缩小（Ctrl+-）" aria-label="缩小" onClick={() => setZoom((v) => Math.max(0.2, v - 0.1))}><ZoomOut size={14} /></button>
            <span className="zoom-readout">{Math.round(zoom * 100)}%</span>
            <button title="放大（Ctrl++ / Ctrl+滚轮）" aria-label="放大" onClick={() => setZoom((v) => Math.min(3, v + 0.1))}><ZoomIn size={14} /></button>
            <button title="适合窗口（Ctrl+0）" aria-label="适合窗口" onClick={() => setFitSignal((value) => value + 1)}><Maximize2 size={14} /></button>
          </div>
          <div className="toolbar-cluster toolbar-cluster-view">
            <button className={aiOpen ? 'view-toggle active' : 'view-toggle'} title="切换 AI 面板" aria-label="切换 AI 面板" onClick={() => setAiOpen((value) => !value)}><PanelLeft size={14} /> AI</button>
            <button className={inspectorOpen ? 'view-toggle active' : 'view-toggle'} title="切换属性面板（Alt+F10）" aria-label="切换属性面板" onClick={() => setInspectorOpen((value) => !value)}><PanelRight size={14} /> 属性</button>
            <button className="view-toggle" title="专注模式（H）" aria-label="专注模式" onClick={() => setFocusMode(true)}><Focus size={14} /> 专注</button>
            <button className="view-toggle" title="查看常用快捷键" onClick={() => setShortcutsOpen((value) => !value)}><Keyboard size={14} /> 快捷键</button>
          </div>
        </div>
      </header>

      <main className={`workspace-grid${!aiOpen || focusMode ? ' ai-collapsed' : ''}${!inspectorOpen || focusMode ? ' inspector-collapsed' : ''}`}>
        <aside className={`ai-panel${!aiOpen || focusMode ? ' panel-hidden' : ''}`}>
          <div className="panel-heading"><Bot size={17} /><span>AI 协作</span></div>
          <div className="conversation-bar">
            <div className="conversation-switcher">
              <button className={conversationSwitcherOpen ? 'conversation-current active' : 'conversation-current'} aria-label="切换 AI 对话" onClick={() => { setConversationSwitcherOpen((value) => !value); setConversationManagerOpen(false) }}>
                <span><strong>{conversationTitle}</strong><small>{conversationFolder || '未分组'} · {conversationList.find((item) => item.id === conversationId)?.messageCount || messages.length} 条</small></span>
                <ChevronDown size={13} />
              </button>
              {conversationSwitcherOpen && (
                <div className="conversation-menu">
                  <div className="conversation-menu-head"><strong>对话</strong><span>{conversationList.length} 条本地记录</span></div>
                  <div className="conversation-menu-scroll">
                    {conversationGroups.map(([group, items]) => (
                      <section key={group}>
                        <small>{group}</small>
                        {items.map((item) => (
                          <button key={item.id} className={item.id === conversationId ? 'active' : ''} onClick={() => void switchConversation(item.id)}>
                            <span><strong>{item.title}</strong><small>{item.messageCount} 条消息</small></span>
                            {item.id === conversationId && <i>✓</i>}
                          </button>
                        ))}
                      </section>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <button className="conversation-icon-button" aria-label="新建对话" title="新建空白 AI 对话" onClick={() => void createNewConversation()}><Plus size={15} /></button>
            <button className={conversationManagerOpen ? 'conversation-icon-button active' : 'conversation-icon-button'} aria-label="对话设置" title="重命名、分组或删除当前对话" onClick={() => { setConversationManagerOpen((value) => !value); setConversationSwitcherOpen(false) }}>•••</button>
          </div>
          {conversationManagerOpen && (
            <div className="conversation-manager">
              <div><strong>{conversationTitle}</strong><span>{conversationFolder ? `分组：${conversationFolder}` : '未分组'} · {conversationList.find((item) => item.id === conversationId)?.messageCount || messages.length} 条消息</span></div>
              {conversationMetaEditing ? (
                <>
                  <label><span>对话名称</span><input value={conversationTitleDraft} onChange={(event) => setConversationTitleDraft(event.target.value)} /></label>
                  <label><span>分组（可选）</span><input value={conversationFolderDraft} onChange={(event) => setConversationFolderDraft(event.target.value)} placeholder="例如：论文A / 客户项目 / 临时讨论" /></label>
                  <div><button onClick={() => void saveConversationMeta()}>保存名称</button><button className="secondary" onClick={() => { setConversationMetaEditing(false); setConversationTitleDraft(conversationTitle); setConversationFolderDraft(conversationFolder) }}>取消</button></div>
                </>
              ) : <div className="conversation-manager-actions"><button className="secondary" onClick={() => setConversationMetaEditing(true)}>编辑名称与分组</button><button className="secondary danger" disabled={conversationList.length <= 1} onClick={() => void deleteCurrentConversation()}>删除对话</button></div>}
              <small>对话只由你主动新建或切换。打开图不会改变聊天；“分组”只是整理聊天记录，不是项目文件夹。</small>
            </div>
          )}
          <div className="ai-tools-slot">
          <div className="ai-provider-box">
            <label>
              <span>模型服务</span>
              <select value={aiProvider} onChange={(event) => setAiProvider(event.target.value as 'deepseek' | 'ark' | 'openai')}>
                <option value="deepseek">DeepSeek</option>
                <option value="ark">Ark / Doubao</option>
                <option value="openai">OpenAI</option>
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
              <span>{activeAi?.model || '模型未知'} · {activeAi?.transport === 'responses' ? 'Responses API' : 'Chat Completions'} · {activeAi?.capabilities?.thinkingControl ? (aiMode === 'fast' ? '关闭长思考' : '开启深度思考') : '模型自主推理'}</span>
            </div>
            <div className="ai-tool-section-label">
              <strong>当前素材</strong>
              <span>{referenceImage || dataTable ? `${referenceImage ? '参考图' : ''}${referenceImage && dataTable ? ' · ' : ''}${dataTable ? `数据 ${dataTable.columns.length}列` : ''}` : '这条对话还没有挂素材'}</span>
            </div>
            <div className="ai-primary-tools">
              <button onClick={attachReferenceImage}>参考图</button>
              <button onClick={attachDataTable}>数据</button>
              <button onClick={reviewCurrentAgainstReference} disabled={visualReviewBusy || !referenceImage?.observation || (referenceMode === 'style' && !referenceImage?.styleCapsule) || !visionStatus.configured || !activeAi?.configured}>视觉质检</button>
            </div>
            {referenceImage && (
              <label className="reference-mode-control">
                <span>参考方式</span>
                <select value={referenceMode} onChange={(event) => { setReferenceMode(event.target.value as 'style' | 'same-type'); setVisualReview(null) }}>
                  <option value="style">只参考风格 · 默认</option>
                  <option value="same-type">同图型结构 + 风格</option>
                </select>
              </label>
            )}
            {referenceImage?.styleCapsule && (
              <div className="reference-style-summary">
                <button className="secondary" onClick={() => setReferenceStyleOpen((value) => !value)}>
                  {referenceStyleOpen ? '收起风格规则' : '查看风格规则'}
                </button>
                {referenceStyleOpen && (
                  <div className="reference-style-card">
                    <div><strong>配色</strong><span>{referenceImage.styleCapsule.palette.join('、') || '未识别'}</span></div>
                    <div><strong>字体</strong><span>{referenceImage.styleCapsule.fontFamily || '未识别'} · {referenceImage.styleCapsule.fontHierarchy || '层级未识别'}</span></div>
                    <div><strong>面板字母</strong><span>{referenceImage.styleCapsule.panelLabelStyle || '未识别'}</span></div>
                    <div><strong>线 / 点</strong><span>{referenceImage.styleCapsule.lineAndPointStyle || '未识别'}</span></div>
                    <div><strong>网格 / 背景</strong><span>{[referenceImage.styleCapsule.gridStyle, referenceImage.styleCapsule.borderAndBackground].filter(Boolean).join('；') || '未识别'}</span></div>
                    <div><strong>留白</strong><span>{referenceImage.styleCapsule.spacingAndWhitespace || '未识别'}</span></div>
                    <div><strong>图例 / 色条</strong><span>{referenceImage.styleCapsule.legendAndColorbarStyle || '未识别'}</span></div>
                    <div><strong>强调方式</strong><span>{referenceImage.styleCapsule.emphasisStyle || '未识别'}</span></div>
                    <small>默认“只参考风格”时，绘图 AI 只能看到这里这些规则，看不到参考图的面板数量、具体图型或数据结构。</small>
                  </div>
                )}
              </div>
            )}
            {dataTable && (
              <div className="data-preview-summary">
                <div className="data-preview-head">
                  <div className="data-preview-title">
                    <strong>{dataTable.name}</strong>
                    <span className={`data-link-state${lastGeneratedSource?.dataPath && filePath === lastGeneratedSource.outputPath ? ' linked' : ''}`}>
                      {lastGeneratedSource?.dataPath && filePath === lastGeneratedSource.outputPath
                        ? (intent.edits.length > 0 ? '已关联 · 人工编辑保护' : '已关联 · 可回源')
                        : '仅数据上下文'}
                    </span>
                  </div>
                  <div>
                    {dataEditing ? (
                      <>
                        <button onClick={saveDataAndRegenerate} disabled={dataSaving}>{dataSaving ? '正在重算…' : '保存并重新生成'}</button>
                        <button className="secondary" onClick={cancelDataEdit} disabled={dataSaving}>取消</button>
                      </>
                    ) : (
                      <button onClick={beginDataEdit} disabled={!linkedDataRoundTripReady() || intent.edits.length > 0}>编辑数据</button>
                    )}
                    {lineageDataView && !dataEditing && <button className="secondary" onClick={() => setLineageDataView(null)}>查看整表</button>}
                    <button className="secondary" onClick={() => setDataOpen((value) => !value)}>{dataOpen ? '收起数据' : '查看数据'}</button>
                  </div>
                </div>
                <span>{dataTable.sheetName ? `${dataTable.sheetName} · ` : ''}{dataTable.rowCount}{dataTable.sampled ? '+' : ''} 行预览 · {dataTable.columns.length} 列</span>
                {dataTable.sheetNames && dataTable.sheetNames.length > 1 && (
                  <label className="data-sheet-control">
                    <span>工作表</span>
                    <select value={dataTable.sheetName || dataTable.sheetNames[0]} disabled={dataEditing || dataSaving} onChange={(event) => switchDataSheet(event.target.value)}>
                      {dataTable.sheetNames.map((sheet) => <option key={sheet} value={sheet}>{sheet}</option>)}
                    </select>
                  </label>
                )}
                {dataOpen && (
                  <div className="data-preview-card">
                    {lastGeneratedSource?.dataLineage?.bindings?.length && filePath === lastGeneratedSource.outputPath ? (
                      <div className="data-lineage-card">
                        <div className="data-lineage-head">
                          <strong>图形 ↔ 数据关系</strong>
                          <span>{selectedLineageBindings.length ? `当前选择 · ${selectedLineageBindings.length} 条` : `${lastGeneratedSource.dataLineage.bindings.length} 条显式映射`}</span>
                        </div>
                        {(selectedLineageBindings.length ? selectedLineageBindings : lastGeneratedSource.dataLineage.bindings).slice(0, 10).map((binding) => (
                          <div className="data-lineage-binding" key={binding.id}>
                            <div>
                              <span className="data-lineage-scope">{binding.scope === 'series' ? '系列' : binding.scope === 'panel' ? '面板' : '整图'}</span>
                              <strong>{binding.label}</strong>
                            </div>
                            <span>字段：{binding.columns.join('、')}</span>
                            {binding.encodings && Object.keys(binding.encodings).length > 0 && (
                              <span>编码：{Object.entries(binding.encodings).map(([key, value]) => `${key}=${value}`).join(' · ')}</span>
                            )}
                            {binding.filters?.length ? (
                              <span>筛选：{binding.filters.map((filter) => `${filter.column} ${filter.operator} ${filter.expression || JSON.stringify(filter.value ?? '')}`).join('；')}</span>
                            ) : null}
                          </div>
                        ))}
                        {(selectedLineageBindings.length ? selectedLineageBindings : lastGeneratedSource.dataLineage.bindings).length > 10 && <small>其余 {(selectedLineageBindings.length ? selectedLineageBindings : lastGeneratedSource.dataLineage.bindings).length - 10} 条映射已折叠。</small>}
                        {lineageDataBusy && <small>正在从 outcome 数据副本读取当前系列 / 面板对应的数据行…</small>}
                        {lineageDataView && selectedLineageBindings.length > 0 && (
                          <small>
                            当前只展示关联字段 {lineageDataView.columns.join('、')}；扫描 {lineageDataView.scannedRowCount}{lineageDataView.sampled ? '+' : ''} 行，匹配 {lineageDataView.matchedRowCount} 行。
                            {lineageDataView.unsupportedFilters.length ? ` ${lineageDataView.unsupportedFilters.length} 条 expr 筛选仅记录、未自动执行。` : ''}
                          </small>
                        )}
                      </div>
                    ) : null}
                    <div className="data-field-chips">
                      {displayedDataStats.slice(0, 12).map((field) => (
                        <span key={field.name}><strong>{field.name}</strong>{field.type === 'number' ? '数值' : field.type === 'date' ? '日期' : '文本'} · 缺失 {field.missing}</span>
                      ))}
                    </div>
                    <div className="data-preview-scroll">
                      <table>
                        <thead><tr>{displayedDataColumns.slice(0, 8).map((column) => <th key={column}>{column}</th>)}</tr></thead>
                        <tbody>
                          {displayedDataRows.slice(0, 20).map((row, rowIndex) => (
                            <tr key={rowIndex}>{row.slice(0, 8).map((value, columnIndex) => (
                              <td key={columnIndex}>
                                {dataEditing ? (
                                  <input
                                    aria-label={`数据 ${rowIndex + 1}-${columnIndex + 1}`}
                                    value={String(value ?? '')}
                                    onChange={(event) => setDataDraftRows((current) => current.map((draftRow, draftRowIndex) => draftRowIndex === rowIndex
                                      ? draftRow.map((cell, draftColumnIndex) => draftColumnIndex === columnIndex ? event.target.value : cell)
                                      : draftRow))}
                                  />
                                ) : String(value ?? '')}
                              </td>
                            ))}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {!dataEditing && <button onClick={() => { setPrompt('请先检查这份数据的字段、缺失和可能的分析维度，然后建议最合适的科研图；先解释选择，不要立刻生成。'); window.setTimeout(() => promptRef.current?.focus(), 0) }}>让 AI 先分析这份数据</button>}
                    <small>{linkedDataRoundTripReady()
                      ? `当前图关联的是 outcome 内的数据工作副本；${intent.edits.length > 0 ? '检测到人工画布编辑，因此暂不允许数据重生成。' : '可编辑当前预览单元格，保存后会用原 R/Python 脚本重新计算。'}`
                      : lastGeneratedSource?.dataPath && filePath === lastGeneratedSource.outputPath
                        ? '当前图有数据副本，但生成脚本没有通过 VIB_DATA_PATH 读取它，因此只能查看，不能安全回源。'
                        : 'AI 上下文只包含字段摘要和前 8 行样本；正式出图时由 R/Python 在本地读取原始数据。'}</small>
                  </div>
                )}
              </div>
            )}
            <div className="ai-tool-section-label compact"><strong>工具与设置</strong><span>低频</span></div>
            <div className="ai-secondary-tools">
              <button onClick={testAiConnection} disabled={asking || !activeAi?.configured}>测试连接</button>
              <button onClick={() => setAiConfigOpen((value) => !value)}>模型配置</button>
              <button onClick={() => setQwenConfigOpen((value) => !value)}>视觉配置</button>
              <button onClick={() => setPreferencesOpen((value) => !value)}>偏好</button>
            </div>
            <div className="provider-status ai-context-status">
              <strong>上下文</strong>
              <span>偏好 {savedPreferences.length} 条 · 视觉{visionStatus.configured ? `${visionStatus.provider === 'auto' ? '自动路由' : '已配置'}${visionStatus.deepseekVisionConfigured ? ' · DS✓' : ''}${visionStatus.qwenConfigured ? ' · Qwen✓' : ''}` : '未配置'}{referenceImage ? ` · 已挂参考图${referenceImage.styleCapsule ? ' · 风格胶囊✓' : ''}` : ''}{dataTable ? ` · 数据 ${dataTable.columns.length}列` : ''}</span>
            </div>
            {aiConfigOpen && (
              <div className="vision-config-panel">
                <div className="vision-config-head">
                  <strong>{activeAi?.label || (aiProvider === 'ark' ? '豆包 / Ark' : aiProvider === 'openai' ? 'OpenAI' : 'DeepSeek')} API</strong>
                  <span>{activeAi?.configured ? `已配置 · ${activeAi.model}` : '未配置'}</span>
                </div>
                <p>密钥只写入本机 <code>.env.local</code>，不会进入项目、聊天记录或 Git。语义规划、Builder 与 Validator 不绑定具体模型；不同 API 只通过 Provider Adapter 提供请求协议与结构化输出能力。</p>
                {!window.vib?.configureAIProvider && <p className="vision-restart-warning">当前窗口的 Electron 主进程还是旧版。请完全关闭软件并重新启动后再保存密钥。</p>}
                <label><span>{activeAi?.label || '模型'} API Key</span><input type="password" autoComplete="off" value={aiConfigKey} onChange={(event) => setAiConfigKey(event.target.value)} placeholder="在这里粘贴你的 Key" /></label>
                <label><span>模型</span><input value={aiConfigModel} onChange={(event) => setAiConfigModel(event.target.value)} /></label>
                <label><span>Base URL</span><input value={aiConfigBaseUrl} onChange={(event) => setAiConfigBaseUrl(event.target.value)} /></label>
                <div className="vision-config-actions">
                  <button onClick={configureCurrentAIProvider} disabled={aiConfigBusy || !aiConfigKey.trim()}>保存到本机</button>
                  <button onClick={testCurrentAIProvider} disabled={aiConfigBusy || !activeAi?.configured}>测试连接</button>
                </div>
                {aiConfigMessage && <p className="vision-test-message">{aiConfigMessage}</p>}
              </div>
            )}
            {qwenConfigOpen && (
              <div className="vision-config-panel">
                <div className="vision-config-head">
                  <strong>Qwen 精细视觉</strong>
                  <span>{visionStatus.qwenConfigured ? `已配置 · ${visionStatus.qwenModel || qwenModel}` : '未配置'}</span>
                </div>
                <p>Qwen 作为小字密集、复杂多面板与最终精细复核的高分辨率视觉后备；普通图默认优先 DeepSeek 快速视觉。</p>
                {!window.vib?.configureQwenVision && <p className="vision-restart-warning">当前窗口的 Electron 主进程还是旧版。请完全关闭软件并重新启动后再保存密钥。</p>}
                <label><span>DashScope API Key</span><input type="password" autoComplete="off" value={qwenKey} onChange={(event) => setQwenKey(event.target.value)} placeholder="在这里粘贴你的 Key" /></label>
                <label><span>视觉模型</span><input value={qwenModel} onChange={(event) => setQwenModel(event.target.value)} /></label>
                <label><span>Base URL</span><input value={qwenBaseUrl} onChange={(event) => setQwenBaseUrl(event.target.value)} /></label>
                <p>北京默认可用 dashscope.aliyuncs.com；新加坡地域可改为 dashscope-intl.aliyuncs.com，业务空间专属域名也可以直接填这里。</p>
                <div className="vision-config-actions">
                  <button onClick={configureQwenVision} disabled={visionBusy || !qwenKey.trim()}>保存到本机</button>
                  <button onClick={testVisionConnection} disabled={visionBusy || !visionStatus.configured}>测试视觉连接</button>
                </div>
                {visionTestMessage && <p className="vision-test-message">{visionTestMessage}</p>}
              </div>
            )}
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
          </div>
          <div
            className="message-list"
            ref={messageListRef}
            onScroll={(event) => {
              const node = event.currentTarget
              const distanceFromBottom = node.scrollHeight - node.scrollTop - node.clientHeight
              messageAutoFollowRef.current = distanceFromBottom <= 72
            }}
          >
            {messages.map((message, i) => (
              <div key={i} className={`message ${message.role}`}>
                <span>{message.role === 'assistant' ? 'AI' : '你'}</span>
                <div className="message-body">{renderChatMessage(message.content)}</div>
              </div>
            ))}
            {pendingPreferenceRules.length > 0 && (
              <div className="preference-suggestion-card">
                <strong>检测到可复用偏好</strong>
                {pendingPreferenceRules.slice(0, 3).map((rule) => <p key={rule.id}>• {rule.label}：{rule.rule}</p>)}
                <div className="preference-suggestion-actions">
                  <button onClick={acceptPendingPreferences}>保存偏好</button>
                  <button className="secondary" onClick={ignorePendingPreferences}>忽略</button>
                </div>
              </div>
            )}
            {lastAnalysisResult && (
              <div className="analysis-result-card">
                <div className="analysis-result-head">
                  <div><strong>{lastAnalysisResult.title}</strong><span>{lastAnalysisResult.backend === 'stata' ? 'Stata' : lastAnalysisResult.backend === 'r' ? 'R' : 'Python'} · {lastAnalysisResult.analysisKind}</span></div>
                  <button className="secondary" onClick={() => void window.vib?.revealPath?.(lastAnalysisResult.artifacts[0]?.path || lastAnalysisResult.metaPath)}>打开位置</button>
                </div>
                {lastAnalysisResult.modelSpec && (
                  <div className="analysis-model-spec">
                    {lastAnalysisResult.modelSpec.dependent && <span><strong>Y</strong>{lastAnalysisResult.modelSpec.dependent}</span>}
                    {lastAnalysisResult.modelSpec.independent?.length ? <span><strong>X</strong>{lastAnalysisResult.modelSpec.independent.join('、')}</span> : null}
                    {lastAnalysisResult.modelSpec.fixedEffects?.length ? <span><strong>FE</strong>{lastAnalysisResult.modelSpec.fixedEffects.join(' + ')}</span> : null}
                    {lastAnalysisResult.modelSpec.clusterBy?.length ? <span><strong>聚类</strong>{lastAnalysisResult.modelSpec.clusterBy.join(' + ')}</span> : null}
                    {lastAnalysisResult.modelSpec.standardErrors && <span><strong>SE</strong>{lastAnalysisResult.modelSpec.standardErrors}</span>}
                  </div>
                )}
                <div className="analysis-artifact-list">
                  {lastAnalysisResult.artifacts.slice(0, 6).map((artifact) => (
                    <button key={artifact.path} onClick={() => void window.vib?.revealPath?.(artifact.path)}>
                      <strong>{artifact.name}</strong><span>{artifact.extension.replace('.', '').toUpperCase() || 'FILE'} · {Math.max(1, Math.round(artifact.size / 1024))} KB</span>
                    </button>
                  ))}
                </div>
                {analysisCsvTable ? (
                  <div className="analysis-table-scroll">
                    <table className="analysis-table">
                      <thead><tr>{analysisCsvTable.header.map((cell, index) => <th key={`${cell}-${index}`}>{cell || `列${index + 1}`}</th>)}</tr></thead>
                      <tbody>{analysisCsvTable.body.map((row, rowIndex) => <tr key={rowIndex}>{analysisCsvTable.header.map((_, colIndex) => <td key={colIndex}>{row[colIndex] ?? ''}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                ) : lastAnalysisResult.artifacts.find((artifact) => artifact.preview)?.preview ? (
                  <pre>{lastAnalysisResult.artifacts.find((artifact) => artifact.preview)?.preview?.slice(0, 1800)}</pre>
                ) : null}
                <div className="analysis-result-actions">
                  <button disabled={asking} onClick={() => void askAi('请基于刚才已经完成的真实分析结果生成最合适的科研图。优先直接读取最近分析 artifact，不要重新估计另一套统计结果。')}>据此出图</button>
                  <button className="secondary" disabled={analysisExporting || !window.vib?.exportAnalysisArtifacts} onClick={async () => {
                    if (!window.vib?.exportAnalysisArtifacts) return
                    setAnalysisExporting(true)
                    try {
                      const exported = await window.vib.exportAnalysisArtifacts({ title: lastAnalysisResult.title, metaPath: lastAnalysisResult.metaPath, artifacts: lastAnalysisResult.artifacts })
                      if (exported) setToast(`分析结果已导出：${exported.directory}`)
                    } catch (error) {
                      setToast(`导出失败：${error instanceof Error ? error.message : String(error)}`)
                    } finally {
                      setAnalysisExporting(false)
                    }
                  }}>{analysisExporting ? '正在导出…' : '导出结果'}</button>
                  <button className="secondary" onClick={() => setLastAnalysisResult(null)}>收起结果</button>
                </div>
              </div>
            )}
            {visualReview && (
              <div className="visual-review-card">
                <div className="visual-review-head">
                  <strong>参考图视觉质检</strong>
                  <span>{visualReview.score.toFixed(1)} / 10</span>
                </div>
                <div className="visual-review-confidence">
                  <span>置信度 {visualReview.confidence === 'high' ? '高' : visualReview.confidence === 'low' ? '低' : '中'}</span>
                  <span>建议区间 {visualReview.scoreRange[0].toFixed(1)}–{visualReview.scoreRange[1].toFixed(1)}</span>
                </div>
                <p>{visualReview.summary}</p>
                {visualReview.issues.slice(0, 4).map((issue, index) => (
                  <div className={`visual-review-issue ${issue.severity}`} key={`${issue.area}-${index}`}>
                    <strong>{issue.area}</strong>
                    <span>{issue.problem}</span>
                    {issue.evidence && <em>依据：{issue.evidence}</em>}
                    {issue.fix && <small>建议：{issue.fix}</small>}
                  </div>
                ))}
                <div className="visual-review-actions">
                  <button onClick={repairFromVisualReview} disabled={visualReviewBusy || !lastGeneratedSource || intent.edits.length > 0 || Boolean(lastGeneratedSource && /VIB_DATA_PATH/.test(lastGeneratedSource.code) && !dataTable?.filePath)}>
                    {visualReviewBusy ? '正在修正…' : '按质检一键修正'}
                  </button>
                  <button className="secondary" onClick={reviewCurrentAgainstReference} disabled={visualReviewBusy}>重新质检</button>
                </div>
                {!lastGeneratedSource && <small>当前图没有可追溯的 R/Python 生成脚本，因此可以质检，但暂不能一键改源代码。</small>}
                {lastGeneratedSource && /VIB_DATA_PATH/.test(lastGeneratedSource.code) && !dataTable?.filePath && <small>这个生成脚本依赖关联数据；项目重开后请先重新关联数据工作副本，再执行一键修正。</small>}
                {lastGeneratedSource && intent.edits.length > 0 && <small>检测到生成后的人工修改。为保护你的编辑，一键重生成已暂停。</small>}
                <small>{visualReview.provider} / {visualReview.model} · {(visualReview.elapsedMs / 1000).toFixed(1)} 秒</small>
              </div>
            )}
            {aiProposal && (
              <div className="ai-proposal-card">
                <div className="ai-proposal-head">
                  <strong>{aiProposal.actions.some((action) => action.type === 'generate-figure') ? '准备生成科研图' : aiProposal.actions.some((action) => action.type === 'save-project' || action.type === 'save-template') ? '准备保存' : '准备修改当前图'}</strong>
                  <span>{aiProposal.actions.length} 个动作</span>
                </div>
                <p>{aiProposal.summary}</p>
                <small>{aiProposal.actions.some((action) => action.type === 'generate-figure') ? '将在本机运行 R / Python，成功后自动加载 SVG；脚本与产物保留在 outcome。' : '动作尚未执行；确认后才会写入当前画布或项目。'}</small>
                <div className="ai-proposal-actions">
                  <button onClick={() => applyAiProposal()} disabled={!aiProposal.actions.length || applyingProposal}>{applyingProposal ? '正在执行…' : aiProposal.actions.some((action) => action.type === 'generate-figure') ? '确认生成并加载' : aiProposal.actions.some((action) => action.type === 'save-project' || action.type === 'save-template') ? '确认执行' : '应用到当前选择'}</button>
                  <button className="secondary" onClick={() => setAiProposal(null)}>取消</button>
                </div>
              </div>
            )}
            {aiStage && <div className="ai-progress"><i /><span>{aiStage}</span></div>}
          </div>
          <div className="prompt-box">
            <div className="prompt-composer">
              <textarea ref={promptRef} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="给 AI 一个任务：生成科研图、修改当前图、分析数据，或者直接问问题…" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askAi() } }} />
              <div className="prompt-composer-footer">
                <div className="prompt-add-wrap">
                  <input type="button" className={promptMenuOpen ? 'prompt-add active' : 'prompt-add'} aria-label="AI 输入选项" title="添加数据、参考图或开始一个科研任务" value="＋" onClick={() => setPromptMenuOpen((value) => !value)} />
                  {promptMenuOpen && (
                    <div className="prompt-add-menu">
                      <button onClick={() => { setPrompt('我想生成一张科研图。请根据我接下来提供的数据或研究问题，先判断合适的图型，再用本地 R / Python 生成可编辑 SVG。'); setPromptMenuOpen(false); window.setTimeout(() => promptRef.current?.focus(), 0) }}><Sparkles size={14} />生成科研图</button>
                      <button onClick={() => { setPrompt(filePath ? '请根据我当前打开的科研图和我接下来的要求进行修改。优先在当前画布上增量编辑，不要无故重画。' : '我想修改一张科研图，请先让我打开 SVG。'); setPromptMenuOpen(false); window.setTimeout(() => promptRef.current?.focus(), 0) }}><Wrench size={14} />修改当前图</button>
                      <button onClick={() => { setPromptMenuOpen(false); void attachDataTable() }}><Plus size={14} />挂数据</button>
                      <button onClick={() => { setPromptMenuOpen(false); void attachReferenceImage() }}><Plus size={14} />挂参考图</button>
                      <button onClick={() => { if (dataTable) { setPrompt('请先分析当前挂载的数据：字段类型、缺失、可能的研究维度和适合的科研图。先解释你的判断，不要立刻生成。'); window.setTimeout(() => promptRef.current?.focus(), 0) } else { void attachDataTable() } setPromptMenuOpen(false) }}><Braces size={14} />{dataTable ? '分析当前数据' : '导入数据并分析'}</button>
                    </div>
                  )}
                </div>
                <span className="prompt-mode-label">{aiMode === 'fast' ? '快速' : '深度'}</span>
                <button className="prompt-send" aria-label="发送给 AI" onClick={askAi} disabled={asking || !prompt.trim()}><Sparkles size={15} /><span>{asking ? (aiMode === 'fast' ? '处理中' : '分析中') : '发送'}</span></button>
              </div>
            </div>
          </div>
        </aside>

        <section className="canvas-panel">
          <div className="canvas-head">
            <div><strong>{filePath ? filePath.split(/[\\/]/).pop() : '内置示例 · 直接试用'}</strong><span>{filePath ? `${objects.length} 个可编辑对象 · ${intent.edits.length} 次结构化修改${largeFigureMode ? ` · 原始数据 primitive ${aggregateMemberCount}` : ''}` : '点选、拖动、改字都可以直接试；真正工作时用“打开图”载入你的 SVG'}</span></div>
            <span className="status-dot"><i /> {largeFigureMode ? '高密度图 · 数据层模式' : filePath ? '直接编辑已启用' : '示例工作台'}</span>
          </div>
          <VisualCanvas
            svgText={svgText}
            filePath={filePath}
            loadToken={canvasLoadToken}
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            onObjectsChange={handleObjectsChange}
            onCanvasReady={handleCanvasReady}
            onCommandComplete={handleCommandComplete}
            onSelectionMetricsChange={setSelectionMetrics}
            onEdit={addEdit}
            onRequestInspector={() => { setFocusMode(false); setInspectorOpen(true) }}
            onRequestAI={requestAiForSelection}
            hasLinkedData={Boolean(dataTable && lastGeneratedSource?.dataPath && filePath === lastGeneratedSource.outputPath)}
            onRequestData={openLinkedDataPanel}
            zoom={zoom}
            onZoomChange={setZoom}
            fitSignal={fitSignal}
            command={command}
            intent={intent}
          />
        </section>

        <aside className={`inspector-panel${!inspectorOpen || focusMode ? ' panel-hidden' : ''}`}>
          <div className="panel-heading inspector-heading">
            <div><Braces size={17} /><span>属性</span></div>
            <small>{selectedObjects.length === 1 ? `${selectedObjects[0].label} · ${tagLabel(selectedObjects[0].tag)}` : selectedObjects.length > 1 ? `已选择 ${selectedObjects.length} 个对象` : '未选择对象'}</small>
          </div>
          <section className="inspector-section inspector-primary">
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
              {selectedObjects.length ? <>
                {selectedObjects.slice(0, 20).map((o) => <div key={o.id}><strong>{o.label}</strong><code>{o.hidden ? '已隐藏' : '可见'} · {o.locked ? '已锁定' : '可编辑'}{o.groupId ? ' · 已组合' : ''}</code></div>)}
                {selectedObjects.length > 20 && <p>已选择 {selectedObjects.length} 个对象；这里只显示前 20 个，避免大型图选择时拖慢界面。</p>}
              </> : <div className="selection-empty-state"><strong>还没有选择对象</strong><span>直接点击图形或文字；Ctrl / Shift 多选；Tab 可逐个切换可编辑对象。</span></div>}
            </div>
          </section>

          <section className="inspector-section inspector-primary">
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

          <section className="inspector-section inspector-secondary">
            <div className="section-title">对齐 / 等距</div>
            <div className="button-grid button-grid-text">
              <button title="左对齐" onClick={() => issueCommand({ type: 'align', kind: 'left' })}>左对齐</button>
              <button title="水平中心" onClick={() => issueCommand({ type: 'align', kind: 'cx' })}>水平居中</button>
              <button title="右对齐" onClick={() => issueCommand({ type: 'align', kind: 'right' })}>右对齐</button>
              <button title="顶对齐" onClick={() => issueCommand({ type: 'align', kind: 'top' })}>顶对齐</button>
              <button title="垂直中心" onClick={() => issueCommand({ type: 'align', kind: 'cy' })}>垂直居中</button>
              <button title="底对齐" onClick={() => issueCommand({ type: 'align', kind: 'bottom' })}>底对齐</button>
              <button title="水平等距" onClick={() => issueCommand({ type: 'distribute', axis: 'horizontal' })}>横等距</button>
              <button title="垂直等距" onClick={() => issueCommand({ type: 'distribute', axis: 'vertical' })}>纵等距</button>
            </div>
          </section>

          <section className="inspector-section inspector-secondary">
            <div className="section-title">组合 / 显示 / 层级</div>
            <div className="button-grid button-grid-text">
              <button title="成组" onClick={() => issueCommand({ type: 'group' })}>组合</button>
              <button title="解组" onClick={() => issueCommand({ type: 'ungroup' })}>解组</button>
              <button title="把自动识别的数据系列拆成可单独选择的线、点等对象" disabled={!selectedObjects.some((object) => object.semanticGroupId)} onClick={() => issueCommand({ type: 'split-series' })}>拆系列</button>
              <button title="锁定" onClick={() => issueCommand({ type: 'lock' })}>锁定</button>
              <button title="解锁" onClick={() => issueCommand({ type: 'unlock' })}>解锁</button>
              <button title="隐藏" onClick={() => issueCommand({ type: 'hide' })}>隐藏</button>
              <button title="显示" onClick={() => issueCommand({ type: 'show' })}>显示</button>
              <button title="上移一层" onClick={() => issueCommand({ type: 'z-order', kind: 'forward' })}>上一层</button>
              <button title="下移一层" onClick={() => issueCommand({ type: 'z-order', kind: 'backward' })}>下一层</button>
              <button title="置顶" onClick={() => issueCommand({ type: 'z-order', kind: 'front' })}>置顶</button>
              <button title="置底" onClick={() => issueCommand({ type: 'z-order', kind: 'back' })}>置底</button>
            </div>
          </section>

          <section className="inspector-section layer-section inspector-workspace">
            <div className="section-title">图层 <span>{objects.length}</span></div>
            <input
              className="layer-search"
              value={layerQuery}
              onChange={(event) => setLayerQuery(event.target.value)}
              placeholder="搜索图层"
            />
            <div className="layer-list">
              {largeFigureMode && !layerQuery.trim() && (
                <div className="layer-density-note large-figure-note">
                  <strong>高密度图 · 数据层模式</strong>
                  <span>{aggregateMemberCount} 个原始数据 primitive 已聚合为 {aggregateLayerCount} 个可编辑数据层；文字、标题和其他关键对象仍独立保留。</span>
                  <span>为保持流畅，数据层支持整层选择、移动、改色和隐藏；逐点修改建议使用关联数据 / 源脚本重新生成。</span>
                </div>
              )}
              {denseLayerMode && !layerQuery.trim() && (
                <div className="layer-density-note">
                  <strong>高密度图层 · {objects.length} 个对象</strong>
                  <span>{layerDensitySummary.map((item) => `${item.key} ${item.count}`).join(' · ')}</span>
                  <span>为保证性能这里只展示文字、背景、当前选择和每类少量代表对象；搜索名称或 obj-ID 时可定位具体图层。</span>
                </div>
              )}
              {layerObjects.map((object) => (
                <button key={object.id} className={selectedIds.includes(object.id) ? 'active' : ''} onClick={(e) => {
                  const additive = e.ctrlKey || e.metaKey || e.shiftKey
                  if (!additive) return setSelectedIds([object.id])
                  setSelectedIds(selectedIds.includes(object.id) ? selectedIds.filter((id) => id !== object.id) : [...selectedIds, object.id])
                }}>
                  <span className="layer-type">{tagLabel(object.tag)}</span>
                  <span className="layer-name">{object.hidden ? '[隐藏] ' : ''}{object.locked ? '[锁定] ' : ''}{object.label}</span>
                  {object.groupId && <span className="group-chip">组</span>}
                </button>
              ))}
              {layerQuery.trim() && layerObjects.length === 300 && <div className="layer-density-note"><span>匹配结果很多，只显示前 300 条；可继续输入更具体的名称或 obj-ID。</span></div>}
            </div>
          </section>

          <section className="inspector-section inspector-aux">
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

          <section className="inspector-section tools-section inspector-aux">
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
