export type PlannerIntent =
  | 'chat'
  | 'edit_current'
  | 'generate_new'
  | 'figure_from_analysis'
  | 'analysis'
  | 'data_transform'
  | 'synthetic_data'
  | 'app_action'
  | 'unknown'

export type PlannerAppAction =
  | 'save-project'
  | 'save-template'
  | 'open-project'
  | 'apply-template'
  | 'open-svg'
  | 'attach-data'
  | 'attach-reference'
  | 'visual-review'
  | 'export-svg'

export type PlannerStep = {
  type: 'chat' | 'edit-current' | 'generate-new' | 'figure-from-analysis' | 'run-analysis' | 'transform-data' | 'synthetic-data' | 'app-action'
  appAction?: PlannerAppAction
  source?: 'current-canvas' | 'current-data' | 'latest-analysis' | 'synthetic' | 'none'
  note?: string
  confirmBefore?: boolean
}

export type TaskPlan = {
  intent: PlannerIntent
  confidence: number
  goal: string
  steps: PlannerStep[]
  constraints: {
    reestimate: 'allow' | 'forbid' | 'require'
    preserveCanvas: boolean
    mutateOriginalData: boolean
    useRecentAnalysis: boolean
    useCurrentData: boolean
    requireConfirmation: boolean
  }
  clarification?: string
}

export type WorkflowActionDescriptor = {
  type: string
  dataMode?: 'attached' | 'synthetic'
  artifactCompletion?: string
}

export type TaskPlanRequirements = {
  attachedTransform: boolean
  syntheticData: boolean
  analysis: boolean
  artifactFigure: boolean
  generateNew: boolean
  canvasEdit: boolean
  appActions: PlannerAppAction[]
}

const CANVAS_ACTION_TYPES = new Set([
  'move', 'resize', 'style', 'shape', 'add-text', 'set-text', 'add-shape',
  'group', 'ungroup', 'split-series', 'hide', 'show', 'lock', 'unlock',
  'undo', 'redo', 'duplicate', 'align', 'distribute', 'z-order',
])

const APP_ACTION_TYPES = new Set<PlannerAppAction>([
  'save-project', 'save-template', 'open-project', 'apply-template', 'open-svg',
  'attach-data', 'attach-reference', 'visual-review', 'export-svg',
])

export function isCanvasActionType(type: string) {
  return CANVAS_ACTION_TYPES.has(type)
}

export function plannerStepForAction(action: WorkflowActionDescriptor): PlannerStep['type'] | null {
  if (isCanvasActionType(action.type)) return 'edit-current'
  if (action.type === 'generate-figure') return 'generate-new'
  if (action.type === 'run-analysis') return 'run-analysis'
  if (action.type === 'transform-data') return action.dataMode === 'synthetic' ? 'synthetic-data' : 'transform-data'
  if (action.type === 'replay-r') return 'generate-new'
  if (APP_ACTION_TYPES.has(action.type as PlannerAppAction)) return 'app-action'
  return null
}

export function actionAllowedByTaskPlan(action: WorkflowActionDescriptor, plan: TaskPlan) {
  if (plan.confidence < 0.78) return true
  const stepTypes = new Set(plan.steps.map((step) => step.type))
  if (action.type === 'generate-figure') return stepTypes.has('generate-new') || stepTypes.has('figure-from-analysis')
  if (action.type === 'run-analysis') {
    if (action.artifactCompletion === 'year-fixed-effects-coefficients') return stepTypes.has('figure-from-analysis')
    return stepTypes.has('run-analysis') && plan.constraints.reestimate !== 'forbid'
  }
  if (action.type === 'transform-data') return action.dataMode === 'synthetic' ? stepTypes.has('synthetic-data') : stepTypes.has('transform-data')
  if (isCanvasActionType(action.type)) return stepTypes.has('edit-current')
  if (action.type === 'replay-r') return stepTypes.has('generate-new')
  if (APP_ACTION_TYPES.has(action.type as PlannerAppAction)) {
    return plan.steps.some((step) => step.type === 'app-action' && (!step.appAction || step.appAction === action.type))
  }
  return true
}

export function plannerStepIndexForAction(action: WorkflowActionDescriptor, plan: TaskPlan) {
  if (action.type === 'generate-figure') {
    const resultRank = plan.steps.findIndex((step) => step.type === 'figure-from-analysis')
    const newRank = plan.steps.findIndex((step) => step.type === 'generate-new')
    return resultRank >= 0 ? resultRank : newRank >= 0 ? newRank : 999
  }
  if (action.type === 'run-analysis' && action.artifactCompletion === 'year-fixed-effects-coefficients') {
    const resultRank = plan.steps.findIndex((step) => step.type === 'figure-from-analysis')
    if (resultRank >= 0) return resultRank
  }
  const type = plannerStepForAction(action)
  if (!type) return 999
  const index = plan.steps.findIndex((step) => step.type === type && (type !== 'app-action' || !step.appAction || step.appAction === action.type))
  return index >= 0 ? index : 999
}

export function orderActionsByTaskPlan<T extends WorkflowActionDescriptor>(actions: T[], plan: TaskPlan) {
  if (plan.confidence < 0.78 || plan.steps.length < 2) return actions
  return actions.map((action, index) => ({ action, index, rank: plannerStepIndexForAction(action, plan) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.action)
}

export function plannerIntentForStep(step: PlannerStep | undefined): PlannerIntent {
  if (!step) return 'unknown'
  return ({
    'chat': 'chat',
    'edit-current': 'edit_current',
    'generate-new': 'generate_new',
    'figure-from-analysis': 'figure_from_analysis',
    'run-analysis': 'analysis',
    'transform-data': 'data_transform',
    'synthetic-data': 'synthetic_data',
    'app-action': 'app_action',
  } as const)[step.type]
}

export function summarizeTaskPlanRequirements(plan: TaskPlan): TaskPlanRequirements {
  return {
    attachedTransform: plan.steps.some((step) => step.type === 'transform-data'),
    syntheticData: plan.steps.some((step) => step.type === 'synthetic-data'),
    analysis: plan.steps.some((step) => step.type === 'run-analysis'),
    artifactFigure: plan.steps.some((step) => step.type === 'figure-from-analysis'),
    generateNew: plan.steps.some((step) => step.type === 'generate-new'),
    canvasEdit: plan.steps.some((step) => step.type === 'edit-current'),
    appActions: plan.steps.flatMap((step) => step.type === 'app-action' && step.appAction ? [step.appAction] : []),
  }
}

export function parseTaskPlan(content: string): TaskPlan | null {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = (fenced?.[1] || content).trim()
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const intent = String(parsed.intent || '') as PlannerIntent
    if (!['chat', 'edit_current', 'generate_new', 'figure_from_analysis', 'analysis', 'data_transform', 'synthetic_data', 'app_action', 'unknown'].includes(intent)) return null
    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence)))
    if (!Number.isFinite(confidence)) return null
    const allowedSteps = new Set<PlannerStep['type']>(['chat', 'edit-current', 'generate-new', 'figure-from-analysis', 'run-analysis', 'transform-data', 'synthetic-data', 'app-action'])
    const allowedAppActions = new Set<PlannerAppAction>([
      'save-project', 'save-template', 'open-project', 'apply-template', 'open-svg',
      'attach-data', 'attach-reference', 'visual-review', 'export-svg',
    ])
    const allowedSources = new Set<NonNullable<PlannerStep['source']>>(['current-canvas', 'current-data', 'latest-analysis', 'synthetic', 'none'])
    const steps = Array.isArray(parsed.steps)
      ? parsed.steps.slice(0, 8).flatMap((value) => {
          if (!value || typeof value !== 'object') return []
          const item = value as Record<string, unknown>
          const type = String(item.type || '') as PlannerStep['type']
          if (!allowedSteps.has(type)) return []
          const appAction = allowedAppActions.has(String(item.appAction || '') as PlannerAppAction)
            ? String(item.appAction) as PlannerAppAction
            : undefined
          const source = allowedSources.has(String(item.source || '') as NonNullable<PlannerStep['source']>)
            ? String(item.source) as NonNullable<PlannerStep['source']>
            : undefined
          return [{
            type,
            appAction,
            source,
            note: typeof item.note === 'string' ? item.note.slice(0, 220) : undefined,
            confirmBefore: Boolean(item.confirmBefore),
          }]
        })
      : []
    const rawConstraints = parsed.constraints && typeof parsed.constraints === 'object'
      ? parsed.constraints as Record<string, unknown>
      : {}
    const reestimate = ['allow', 'forbid', 'require'].includes(String(rawConstraints.reestimate))
      ? String(rawConstraints.reestimate) as TaskPlan['constraints']['reestimate']
      : 'allow'
    return {
      intent: steps.length ? plannerIntentForStep(steps[0]) : intent,
      confidence,
      goal: typeof parsed.goal === 'string' ? parsed.goal.slice(0, 300) : '',
      steps,
      constraints: {
        reestimate,
        preserveCanvas: Boolean(rawConstraints.preserveCanvas),
        mutateOriginalData: Boolean(rawConstraints.mutateOriginalData),
        useRecentAnalysis: Boolean(rawConstraints.useRecentAnalysis),
        useCurrentData: Boolean(rawConstraints.useCurrentData),
        requireConfirmation: Boolean(rawConstraints.requireConfirmation),
      },
      clarification: typeof parsed.clarification === 'string' ? parsed.clarification.slice(0, 300) : undefined,
    }
  } catch {
    return null
  }
}
