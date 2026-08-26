/// <reference types="vite/client" />

type ToolInfo = {
  id: string
  name: string
  executable: string | null
  available: boolean
  version?: string | null
}

type AiProviderStatus = {
  provider: 'deepseek' | 'ark' | 'openai'
  label: string
  baseUrl: string
  model: string
  configured: boolean
  transport?: 'chat-completions' | 'responses'
  capabilities?: { jsonObject: boolean; jsonSchema: boolean; thinkingControl: boolean }
}

type DataTablePreview = {
  filePath: string
  name: string
  format: string
  sheetName?: string
  sheetNames?: string[]
  columns: string[]
  stats: { name: string; type: 'number' | 'date' | 'text'; missing: number; distinct: number }[]
  rowCount: number
  sampled: boolean
  rows: unknown[][]
}

type VibArtifactRef = {
  id: string
  kind: 'data' | 'analysis' | 'figure'
  sha256: string
  name: string
  extension: string
  size: number
  role?: string
  rowCount?: number
  columns?: string[]
  semanticKind?: string
}

type VibExecutionVerification = {
  version: 'vib-execution-verification/v0.1'
  status: 'passed' | 'failed'
  checks: {
    figureSpecNormalized?: boolean
    inputDependencies?: boolean
    staticCodeContract?: boolean
    validSvg?: boolean
    runtimePostconditions?: boolean
  }
  inputFacts?: {
    dataArtifactIncluded?: boolean
    analysisArtifactCount?: number
    analysisTableColumns?: string[]
    dataTableColumns?: string[]
  }
}

type VibArtifactGraph = {
  version: 'vib-artifact-graph/v0.1'
  createdAt: string
  runId?: string
  stepId?: string
  operation: string
  consumes: VibArtifactRef[]
  produces: VibArtifactRef[]
  semanticContract?: import('./lib/semanticContract').FigureSemanticContract
  figureSpec?: import('./lib/figureSpec').FigureSpec
  intentResolution?: import('./lib/intentGrill').IntentResolutionSnapshot
  emitterId?: string
  verification?: VibExecutionVerification
  modelSpec?: { dependent?: string; independent?: string[]; fixedEffects?: string[]; clusterBy?: string[]; standardErrors?: 'conventional' | 'robust' | 'clustered' }
}

type VibStyleFactEntry = { value: string; count: number }
type VibDeterministicStyleFacts = {
  sampledPrimitiveStyles: number
  sampledTextStyles: number
  strokeColors: VibStyleFactEntry[]
  fillColors: VibStyleFactEntry[]
  strokeWidths: VibStyleFactEntry[]
  dashPatterns: VibStyleFactEntry[]
  fontFamilies: VibStyleFactEntry[]
  fontSizes: VibStyleFactEntry[]
  textColors: VibStyleFactEntry[]
  numericDecimalDigits: VibStyleFactEntry[]
  circleRadii?: VibStyleFactEntry[]
  circleRadiiPer1000?: VibStyleFactEntry[]
  horizontalSegmentLengths?: VibStyleFactEntry[]
  horizontalSegmentLengthsPer1000?: VibStyleFactEntry[]
  verticalSegmentLengths?: VibStyleFactEntry[]
  verticalSegmentLengthsPer1000?: VibStyleFactEntry[]
  contentBounds?: { x: number; y: number; width: number; height: number } | null
  outerWhitespace?: { leftPx: number; topPx: number; rightPx: number; bottomPx: number; leftFraction: number; topFraction: number; rightFraction: number; bottomFraction: number } | null
}
type VibDeterministicTextFacts = {
  textCount: number
  capturedCount: number
  complete: boolean
  entries: { text: string; fontSize?: number | null; x?: number | null; y?: number | null }[]
}

interface Window {
  vib?: {
    openSvg: () => Promise<{ filePath: string; content: string } | null>
    readSvgPath: (filePath: string) => Promise<{ filePath: string; content: string }>
    openJson: (payload?: { title?: string; buttonLabel?: string }) => Promise<{ filePath: string; content: string } | null>
    openReferenceImage: () => Promise<{ filePath: string; name: string } | null>
    openDataTable: () => Promise<DataTablePreview | null>
    readDataTablePath: (filePath: string) => Promise<DataTablePreview>
    readDataTableSheet: (payload: { filePath: string; sheetName: string }) => Promise<DataTablePreview>
    readDataLineageView: (payload: { filePath: string; sheetName?: string; columns: string[]; filters?: import('./lib/dataLineage').DataLineageFilter[]; filterGroups?: import('./lib/dataLineage').DataLineageFilter[][]; limit?: number }) => Promise<{ filePath: string; sheetName?: string; columns: string[]; rows: unknown[][]; matchedRowCount: number; scannedRowCount: number; sampled: boolean; unsupportedFilters: string[] }>
    updateDataCells: (payload: { filePath: string; sheetName?: string; edits: { rowIndex: number; columnIndex: number; value: string | number }[] }) => Promise<DataTablePreview>
    runDataTransform: (payload: { backend: 'r' | 'python'; code: string; dataMode?: 'attached' | 'synthetic'; dataPath?: string; dataSheet?: string; filename?: string; title?: string; outputFormat?: 'csv' | 'xlsx'; outputSheet?: string; executionContext?: { runId: string; stepId: string } }) => Promise<{ code: number; stdout: string; stderr: string; backend: string; dataMode?: 'attached' | 'synthetic'; inputPath?: string; outputPath: string; scriptPath: string; jobDir: string; metaPath: string; manifestPath: string; runLedgerPath?: string; artifactGraph: VibArtifactGraph; outputArtifact: VibArtifactRef; preview: DataTablePreview }>
    runAnalysis: (payload: { backend: 'r' | 'python' | 'stata'; code: string; dataPath?: string; dataSheet?: string; dataMode?: 'attached' | 'synthetic'; title?: string; analysisKind?: 'descriptive' | 'correlation' | 'ols' | 'fixed-effects' | 'custom'; modelSpec?: { dependent?: string; independent?: string[]; fixedEffects?: string[]; clusterBy?: string[]; standardErrors?: 'conventional' | 'robust' | 'clustered' }; executionContext?: { runId: string; stepId: string } }) => Promise<{ code: number; stdout: string; stderr: string; backend: string; dataMode?: 'attached' | 'synthetic'; inputPath?: string; syntheticDataPath?: string; scriptPath: string; jobDir: string; metaPath: string; manifestPath: string; runLedgerPath?: string; artifactGraph: VibArtifactGraph; producedArtifacts: VibArtifactRef[]; artifacts: { name: string; path: string; extension: string; size: number; preview?: string }[]; modelSpec?: { dependent?: string; independent?: string[]; fixedEffects?: string[]; clusterBy?: string[]; standardErrors?: 'conventional' | 'robust' | 'clustered' } }>
    exportAnalysisArtifacts: (payload: { title?: string; metaPath?: string; artifacts: { name: string; path: string }[] }) => Promise<{ directory: string; files: string[] } | null>
    revealPath: (filePath: string) => Promise<boolean>
    saveSvg: (payload: { content: string; defaultPath?: string }) => Promise<string | null>
    saveJson: (payload: { content: string; defaultPath?: string; title?: string; buttonLabel?: string }) => Promise<string | null>
    replayR: (payload: {
      sourceSvgPath: string
      intent: import('./lib/visualIntent').VisualIntentDocument
      intentPath?: string
      outputPath?: string
    }) => Promise<{ code: number; stdout: string; stderr: string; sourcePath: string; intentPath: string; outputPath: string }>
    discoverTools: () => Promise<ToolInfo[]>
    checkPackages: (payload: { backend: 'r' | 'python'; packages: string[] }) => Promise<Record<string, boolean>>
    installPackages: (payload: { backend: 'r' | 'python'; packages: string[] }) => Promise<{ code: number; stdout: string; stderr: string }>
    readPreferences: () => Promise<{ version: number; rules: import('./lib/visualIntent').PreferenceRule[] }>
    writePreferences: (payload: { rules: import('./lib/visualIntent').PreferenceRule[] }) => Promise<{ version: number; rules: import('./lib/visualIntent').PreferenceRule[] }>
    listConversations: () => Promise<{ version: number; activeId: string; conversations: { id: string; title: string; folder?: string; filePath?: string; createdAt?: string; updatedAt?: string; messageCount: number }[] }>
    readConversation: (payload?: { id?: string }) => Promise<{ version: number; id: string; title: string; folder?: string; messages: { role: 'user' | 'assistant'; content: string }[]; filePath?: string; createdAt?: string; updatedAt?: string }>
    createConversation: (payload?: { title?: string; folder?: string; filePath?: string }) => Promise<{ version: number; id: string; title: string; folder?: string; messages: { role: 'user' | 'assistant'; content: string }[]; filePath?: string; createdAt?: string; updatedAt?: string }>
    updateConversationMeta: (payload: { id: string; title?: string; folder?: string }) => Promise<{ version: number; id: string; title: string; folder?: string; messages: { role: 'user' | 'assistant'; content: string }[]; filePath?: string; createdAt?: string; updatedAt?: string }>
    removeConversation: (payload: { id: string }) => Promise<{ version: number; activeId: string; removed: boolean; reason?: string; conversations: { id: string; title: string; folder?: string; filePath?: string; createdAt?: string; updatedAt?: string; messageCount: number }[] }>
    writeConversation: (payload: { id?: string; title?: string; folder?: string; messages: { role: 'user' | 'assistant'; content: string }[]; filePath?: string; updatedAt?: string }) => Promise<{ version: number; id: string; title: string; folder?: string; messages: { role: 'user' | 'assistant'; content: string }[]; filePath?: string; createdAt?: string; updatedAt?: string }>
    visionStatus: () => Promise<{ configured: boolean; provider?: string; baseUrl: string; model: string; duhaiInstalled?: boolean; paddleConfigured?: boolean; qwenConfigured?: boolean; qwenModel?: string; deepseekVisionConfigured?: boolean; deepseekVisionModel?: string }>
    configureQwenVision: (payload: { apiKey: string; model?: string; baseUrl?: string }) => Promise<{ configured: boolean; provider: string; model: string }>
    testVision: () => Promise<{ provider: string; model: string; observation: string; elapsedMs: number; usage?: unknown; route?: { provider: string | null; strategy: string; reason: string; riskScore: number; reasons: { code: string; points: number; detail: string }[]; regionCount: number } }>
    inspectReferenceImage: (payload: { filePath?: string; svgContent?: string; prompt?: string; provider?: 'auto' | 'deepseek' | 'qwen' | 'custom'; taskKind?: 'style' | 'same-type' | 'review'; strategy?: 'single' | 'overview+crops' }) => Promise<{ provider: string; model: string; observation: string; elapsedMs: number; usage?: unknown; deterministicStyleFacts?: VibDeterministicStyleFacts; deterministicTextFacts?: VibDeterministicTextFacts; route?: { provider: string | null; strategy: string; reason: string; riskScore: number; reasons: { code: string; points: number; detail: string }[]; regionCount: number } }>
    analyzeVisionInput: (payload: { filePath?: string; svgContent?: string; taskKind?: 'style' | 'same-type' | 'review' }) => Promise<{ taskKind: string; riskScore: number; recommendedRoute: string; reasons: { code: string; points: number; detail: string }[]; metrics: { sourceKind: 'svg' | 'raster'; width: number; height: number; primitiveCount: number; textCount: number; minTextPer1000?: number | null; medianTextPer1000?: number | null; smallTextFraction?: number; panelCandidateCount: number; panelLabelCount: number; imageCount: number; clipPathCount: number; pathCount: number; useCount: number; regionConfidence: 'high' | 'medium' | 'low'; regions?: { x: number; y: number; width: number; height: number }[]; deterministicStyleFacts?: VibDeterministicStyleFacts; deterministicTextFacts?: VibDeterministicTextFacts } }>
    reviewSvgVision: (payload: { svgContent: string; prompt?: string; provider?: 'auto' | 'deepseek' | 'qwen' | 'custom' }) => Promise<{ provider: string; model: string; observation: string; elapsedMs: number; usage?: unknown; deterministicStyleFacts?: VibDeterministicStyleFacts; deterministicTextFacts?: VibDeterministicTextFacts; route?: { provider: string | null; strategy: string; reason: string; riskScore: number; reasons: { code: string; points: number; detail: string }[]; regionCount: number } }>
    aiStatus: () => Promise<{ defaultProvider: string; providers: AiProviderStatus[] }>
    configureAIProvider: (payload: { provider: 'deepseek' | 'ark' | 'openai'; apiKey: string; model?: string; baseUrl?: string }) => Promise<AiProviderStatus>
    chatAI: (payload: { provider: string; messages: { role: string; content: string }[]; maxTokens?: number; temperature?: number; jsonMode?: boolean; jsonSchema?: Record<string, unknown>; jsonSchemaName?: string; thinking?: 'enabled' | 'disabled' }) => Promise<{ provider: string; model: string; content: string; usage?: unknown; finishReason?: string; thinking?: string }>
    testAI: (payload: { provider: string }) => Promise<{ provider: string; model: string; content: string; usage?: unknown }>
    askDeepSeek: (payload: { messages: { role: string; content: string }[] }) => Promise<string>
    runGeneratedFigure: (payload: { backend: 'r' | 'python'; code: string; filename?: string; title?: string; emitterId?: string; dataPath?: string; dataSheet?: string; dataLineage?: import('./lib/dataLineage').FigureDataLineage; semanticContract?: import('./lib/semanticContract').FigureSemanticContract; figureSpec?: import('./lib/figureSpec').FigureSpec; intentResolution?: import('./lib/intentGrill').IntentResolutionSnapshot; analysisArtifacts?: { name: string; path: string; extension?: string; size?: number }[]; analysisMetaPath?: string; executionContext?: { runId: string; stepId: string } }) => Promise<{ code: number; stdout: string; stderr: string; backend: string; outputPath: string; scriptPath: string; jobDir: string; content: string; executedCode?: string; emitterId?: string; dataPath?: string; dataSheet?: string; dataLineage?: import('./lib/dataLineage').FigureDataLineage; semanticContract?: import('./lib/semanticContract').FigureSemanticContract; figureSpec?: import('./lib/figureSpec').FigureSpec; intentResolution?: import('./lib/intentGrill').IntentResolutionSnapshot; executionVerification?: VibExecutionVerification; metaPath?: string; manifestPath?: string; runLedgerPath?: string; artifactGraph?: VibArtifactGraph; figureArtifact?: VibArtifactRef; analysisDir?: string; analysisArtifacts?: { name: string; path: string; extension: string; size: number }[] }>
    runTool: (payload: { executable: string; args?: string[]; cwd?: string }) => Promise<{ code: number; stdout: string; stderr: string }>
  }
}
