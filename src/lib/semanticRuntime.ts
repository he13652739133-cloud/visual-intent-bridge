import { orderActionsByTaskPlan, plannerStepIndexForAction, type TaskPlan, type WorkflowActionDescriptor } from './agentWorkflow'
import { compileFigureSpec, normalizeFigureCodeToSpec, validateFigureSpecCode, type FigureSpec, type FigureSpecSource } from './figureSpec'
import { canUseDeterministicFigureEmitter, emitDeterministicFigure, type DeterministicFigureEmission } from './deterministicFigureEmitter'
import type { IntentResolutionSnapshot } from './intentGrill'
import { resolveAnalysisResultSemanticContract, type FigureSemanticContract } from './semanticContract'
import { createSemanticRunId, type SemanticDataSource } from './semanticExecution'

export type RuntimeFigureActionLike = {
  type: 'generate-figure'
  code: string
  semanticContract?: FigureSemanticContract
  figureSpec?: FigureSpec
  intentResolution?: IntentResolutionSnapshot
}

export type FigureContractContext = {
  userText: string
  previousUserText?: string
  semantic: FigureSemanticContract
  workflowSource: SemanticDataSource
  intentResolution?: IntentResolutionSnapshot
}

export type StepConfirmationSplit<T> = {
  barrierIndex: number
  prefixActions: T[]
  pendingActions: T[]
  prefixChangedData: boolean
}

export type FigureInputRequirements = {
  data: boolean
  analysis: boolean
}

export type RuntimeDataBinding = {
  filePath: string
  sheetName?: string
}

export type RuntimeAnalysisArtifact = {
  name: string
  path: string
  extension: string
  size: number
  preview?: string
}

export type RuntimeAnalysisBinding = {
  artifacts: RuntimeAnalysisArtifact[]
  metaPath: string
}

export type FigureExecutionBindings = {
  dataPath?: string
  dataSheet?: string
  analysisArtifacts?: RuntimeAnalysisArtifact[]
  analysisMetaPath?: string
}

export type FigureExecutionContext = {
  runId: string
  stepId: 'figure-from-analysis' | 'generate-figure'
}

export type FigurePreflightResult = {
  code: string
  changes: string[]
  issues: string[]
}

export type FigureBuildStrategy = {
  semantic: FigureSemanticContract
  figureSpec: FigureSpec
  deterministicEmission: DeterministicFigureEmission | null
}

export function resolveFigureBuildStrategy(input: {
  userText: string
  specText?: string
  semantic: FigureSemanticContract
  source: FigureSpecSource
  analysisKind?: string
  hasReferenceContext?: boolean
}): FigureBuildStrategy {
  const semantic = input.source === 'analysis-artifact'
    ? resolveAnalysisResultSemanticContract({ semantic: input.semantic, analysisKind: input.analysisKind })
    : input.semantic
  const figureSpec = compileFigureSpec({
    userText: input.specText || input.userText,
    semantic,
    source: input.source,
  })
  const deterministicEmission = canUseDeterministicFigureEmitter({
    spec: figureSpec,
    userText: input.userText,
    hasReferenceContext: input.hasReferenceContext,
  }) ? emitDeterministicFigure(figureSpec) : null
  return { semantic, figureSpec, deterministicEmission }
}

export function ensureSemanticRunId(runId?: string) {
  return runId || createSemanticRunId()
}

export function codeReadsAnalysisArtifact(code: string) {
  return /VIB_ANALYSIS_(?:CSV|TEXT|JSON|DIR)/.test(code)
}

export function codeReadsDataArtifact(code: string) {
  return /VIB_DATA_PATH/.test(code)
}

export function inferFigureSpecSource(code: string, workflowSource: SemanticDataSource): FigureSpecSource {
  if (codeReadsAnalysisArtifact(code)) return 'analysis-artifact'
  if (codeReadsDataArtifact(code)) return workflowSource === 'synthetic' ? 'synthetic' : 'current-data'
  return 'self-contained'
}

export function captureFigureInputRequirements(code: string): FigureInputRequirements {
  return {
    data: codeReadsDataArtifact(code),
    analysis: codeReadsAnalysisArtifact(code),
  }
}

export function preflightFigureRuntime(input: {
  backend: 'r' | 'python'
  code: string
  figureSpec?: FigureSpec
}): FigurePreflightResult {
  if (!input.figureSpec) return { code: input.code, changes: [], issues: [] }
  const normalized = normalizeFigureCodeToSpec({ backend: input.backend, code: input.code, spec: input.figureSpec })
  const validation = validateFigureSpecCode({ backend: input.backend, code: normalized.code, spec: input.figureSpec })
  return { code: normalized.code, changes: normalized.changes, issues: validation.issues }
}

export function resolveFigureExecutionContext(input: {
  workflowRunId: string
  code: string
  analysisResultRunId?: string
  recentAnalysisRunId?: string
}): FigureExecutionContext {
  const fromAnalysis = codeReadsAnalysisArtifact(input.code)
  return {
    runId: fromAnalysis ? (input.analysisResultRunId || input.recentAnalysisRunId || input.workflowRunId) : input.workflowRunId,
    stepId: fromAnalysis ? 'figure-from-analysis' : 'generate-figure',
  }
}

export function resolveFigureExecutionBindings(input: {
  code: string
  requirements: FigureInputRequirements
  dataOverride?: RuntimeDataBinding
  currentData?: RuntimeDataBinding
  analysisOverride?: RuntimeAnalysisBinding
  recentAnalysis?: RuntimeAnalysisBinding
}): { bindings: FigureExecutionBindings; issues: string[] } {
  const issues: string[] = []
  const readsData = codeReadsDataArtifact(input.code)
  const readsAnalysis = codeReadsAnalysisArtifact(input.code)
  if (input.requirements.data && !readsData) issues.push('修复后的绘图代码丢失了 VIB_DATA_PATH 数据输入，已阻止执行')
  if (input.requirements.analysis && !readsAnalysis) issues.push('修复后的绘图代码丢失了 VIB_ANALYSIS_* 分析产物输入，已阻止执行')

  const activeData = input.dataOverride || input.currentData
  const activeAnalysis = input.analysisOverride || input.recentAnalysis
  return {
    issues,
    bindings: {
      dataPath: readsData ? activeData?.filePath : undefined,
      dataSheet: readsData ? activeData?.sheetName : undefined,
      analysisArtifacts: input.requirements.analysis ? activeAnalysis?.artifacts : undefined,
      analysisMetaPath: input.requirements.analysis ? activeAnalysis?.metaPath : undefined,
    },
  }
}

export function ensureFigureRuntimeContract<T extends RuntimeFigureActionLike>(action: T, context: FigureContractContext): T {
  const semanticContract = action.semanticContract || context.semantic
  const source = inferFigureSpecSource(action.code || '', context.workflowSource)
  return {
    ...action,
    semanticContract,
    figureSpec: action.figureSpec || compileFigureSpec({
      userText: [context.previousUserText, context.userText].filter(Boolean).join('\n'),
      semantic: semanticContract,
      source,
    }),
    intentResolution: action.intentResolution || context.intentResolution,
  }
}

export function splitActionsAtStepConfirmation<T extends WorkflowActionDescriptor>(input: {
  actions: T[]
  plan?: TaskPlan | null
  wholePlanRequiresConfirmation?: boolean
}): StepConfirmationSplit<T> | null {
  const plan = input.plan
  if (!plan || plan.confidence < 0.78 || input.wholePlanRequiresConfirmation) return null
  const barrierIndex = plan.steps.findIndex((step) => step.confirmBefore)
  if (barrierIndex < 0 || !input.actions.length) return null

  const ordered = orderActionsByTaskPlan(input.actions, plan)
  const prefixActions = ordered.filter((action) => plannerStepIndexForAction(action, plan) < barrierIndex)
  const pendingActions = ordered.filter((action) => plannerStepIndexForAction(action, plan) >= barrierIndex)
  if (!pendingActions.length) return null

  return {
    barrierIndex,
    prefixActions,
    pendingActions,
    prefixChangedData: prefixActions.some((action) => action.type === 'transform-data' || action.type === 'attach-data'),
  }
}
