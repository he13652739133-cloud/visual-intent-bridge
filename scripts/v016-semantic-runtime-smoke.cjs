const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-semantic-runtime-'))

function compileModules() {
  const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [
    tsc,
    path.join(ROOT, 'src', 'lib', 'agentWorkflow.ts'),
    path.join(ROOT, 'src', 'lib', 'semanticContract.ts'),
    path.join(ROOT, 'src', 'lib', 'semanticExecution.ts'),
    path.join(ROOT, 'src', 'lib', 'intentGrill.ts'),
    path.join(ROOT, 'src', 'lib', 'figureSpec.ts'),
    path.join(ROOT, 'src', 'lib', 'semanticRuntime.ts'),
    '--ignoreConfig',
    '--module', 'commonjs',
    '--target', 'es2020',
    '--outDir', TEMP_DIR,
    '--esModuleInterop',
    '--skipLibCheck',
  ], { cwd: ROOT, stdio: 'pipe' })
  return {
    runtime: require(path.join(TEMP_DIR, 'semanticRuntime.js')),
    semantic: require(path.join(TEMP_DIR, 'semanticContract.js')),
  }
}

function plan(steps, overrides = {}) {
  return {
    intent: 'analysis',
    confidence: 0.99,
    goal: 'test workflow',
    steps,
    constraints: {
      reestimate: 'allow',
      preserveCanvas: true,
      mutateOriginalData: false,
      useRecentAnalysis: false,
      useCurrentData: true,
      requireConfirmation: false,
      ...(overrides.constraints || {}),
    },
    ...overrides,
  }
}

function main() {
  const { runtime, semantic } = compileModules()
  const {
    captureFigureInputRequirements,
    ensureFigureRuntimeContract,
    ensureSemanticRunId,
    inferFigureSpecSource,
    preflightFigureRuntime,
    resolveFigureBuildStrategy,
    resolveFigureExecutionBindings,
    resolveFigureExecutionContext,
    splitActionsAtStepConfirmation,
  } = runtime

  assert.equal(inferFigureSpecSource("df=pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])", 'current-data'), 'analysis-artifact')
  assert.equal(inferFigureSpecSource("df=pd.read_csv(os.environ['VIB_DATA_PATH'])", 'synthetic'), 'synthetic')
  assert.equal(inferFigureSpecSource("df=pd.read_csv(os.environ['VIB_DATA_PATH'])", 'current-data'), 'current-data')
  assert.equal(inferFigureSpecSource('import matplotlib.pyplot as plt', 'none'), 'self-contained')

  const unknownResultSemantic = semantic.inferFigureSemanticContract('把刚才结果画出来')
  const descriptiveDefaultSemantic = semantic.resolveAnalysisResultSemanticContract({ semantic: unknownResultSemantic, analysisKind: 'descriptive' })
  assert.equal(descriptiveDefaultSemantic.kind, 'descriptive-summary')
  assert.equal(descriptiveDefaultSemantic.dataShape, 'analysis-table')
  const explicitBoxplotSemantic = semantic.inferFigureSemanticContract('把刚才描述统计结果画成箱线图')
  assert.equal(semantic.resolveAnalysisResultSemanticContract({ semantic: explicitBoxplotSemantic, analysisKind: 'descriptive' }).kind, 'boxplot')
  const descriptiveStrategy = resolveFigureBuildStrategy({
    userText: '可以',
    specText: 'Planner: 生成描述统计结果图，调整颜色和标题层级',
    semantic: unknownResultSemantic,
    source: 'analysis-artifact',
    analysisKind: 'descriptive',
  })
  assert.equal(descriptiveStrategy.semantic.kind, 'descriptive-summary')
  assert.equal(descriptiveStrategy.figureSpec.kind, 'descriptive-summary')
  assert.equal(descriptiveStrategy.deterministicEmission?.emitterId, 'vib-deterministic-descriptive-summary/v0.1')
  const customizedStrategy = resolveFigureBuildStrategy({
    userText: '把系数点和置信区间改成红色',
    specText: 'Planner: 生成系数图',
    semantic: semantic.inferFigureSemanticContract('生成系数图'),
    source: 'analysis-artifact',
    analysisKind: 'ols',
  })
  assert.equal(customizedStrategy.figureSpec.kind, 'coefficient')
  assert.equal(customizedStrategy.deterministicEmission, null)

  const coefficientSemantic = semantic.inferFigureSemanticContract('生成回归系数图')
  const resolution = {
    version: 'vib-intent-resolution/v0.1',
    method: 'semantic-gap-grill',
    completeness: 1,
    decisions: [{ gap: 'data-source', resolvedValue: 'analysis-artifact' }],
  }
  const contracted = ensureFigureRuntimeContract({
    type: 'generate-figure',
    code: "import os\nimport pandas as pd\ndf=pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
  }, {
    userText: '继续画成系数图',
    previousUserText: '跑个回归',
    semantic: coefficientSemantic,
    workflowSource: 'analysis-artifact',
    intentResolution: resolution,
  })
  assert.equal(contracted.semanticContract.kind, 'coefficient')
  assert.equal(contracted.figureSpec.kind, 'coefficient')
  assert.equal(contracted.figureSpec.source, 'analysis-artifact')
  assert.equal(contracted.figureSpec.renderMode, 'render-only')
  assert.equal(contracted.figureSpec.uncertainty.axis, 'x')
  assert.deepEqual(contracted.intentResolution, resolution)

  const existingSpec = { ...contracted.figureSpec, titlePolicy: 'allow-explicit' }
  const preserved = ensureFigureRuntimeContract({
    type: 'generate-figure',
    code: "df=pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
    figureSpec: existingSpec,
    semanticContract: coefficientSemantic,
    intentResolution: resolution,
  }, {
    userText: '继续',
    semantic: coefficientSemantic,
    workflowSource: 'analysis-artifact',
  })
  assert.equal(preserved.figureSpec, existingSpec)
  assert.deepEqual(preserved.intentResolution, resolution)

  assert.equal(ensureSemanticRunId('run:existing'), 'run:existing')
  assert.match(ensureSemanticRunId(), /^run:/)

  const titleCode = [
    "import os",
    "import pandas as pd",
    "import matplotlib.pyplot as plt",
    "df = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
    "required = ['term','estimate','ci_low','ci_high']",
    "est = df['estimate']",
    "lo = df['ci_low']",
    "hi = df['ci_high']",
    "fig, ax = plt.subplots()",
    "ax.errorbar(est, range(len(df)), xerr=[est-lo, hi-est], fmt='o')",
    "ax.axvline(0)",
    "ax.set_title('Unauthorized')",
  ].join('\n')
  const preflight = preflightFigureRuntime({ backend: 'python', code: titleCode, figureSpec: contracted.figureSpec })
  assert.equal(preflight.changes.length, 1)
  assert.equal(/set_title/.test(preflight.code), false)
  assert.deepEqual(preflight.issues, [])

  const wrongAxisCode = titleCode
    .replace("ax.errorbar(est, range(len(df)), xerr=[est-lo, hi-est], fmt='o')", "ax.errorbar(range(len(df)), est, yerr=[est-lo, hi-est], fmt='o')")
    .replace("ax.set_title('Unauthorized')", '')
  const wrongAxisPreflight = preflightFigureRuntime({ backend: 'python', code: wrongAxisCode, figureSpec: contracted.figureSpec })
  assert.equal(wrongAxisPreflight.issues.some((issue) => /x 轴表达/.test(issue)), true)

  const artifactContext = resolveFigureExecutionContext({
    workflowRunId: 'run:workflow',
    code: "df = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
    analysisResultRunId: 'run:analysis',
    recentAnalysisRunId: 'run:older',
  })
  assert.deepEqual(artifactContext, { runId: 'run:analysis', stepId: 'figure-from-analysis' })
  const normalContext = resolveFigureExecutionContext({
    workflowRunId: 'run:workflow',
    code: "df = pd.read_csv(os.environ['VIB_DATA_PATH'])",
    recentAnalysisRunId: 'run:older',
  })
  assert.deepEqual(normalContext, { runId: 'run:workflow', stepId: 'generate-figure' })

  const artifactCode = "import os\ndf = read(os.environ['VIB_ANALYSIS_CSV'])"
  const artifactRequirements = captureFigureInputRequirements(artifactCode)
  assert.deepEqual(artifactRequirements, { data: false, analysis: true })
  const analysisBinding = { artifacts: [{ name: 'analysis-table.csv', path: 'D:/analysis/table.csv', extension: '.csv', size: 42 }], metaPath: 'D:/analysis/meta.json' }
  const resolvedArtifact = resolveFigureExecutionBindings({
    code: artifactCode,
    requirements: artifactRequirements,
    dataOverride: { filePath: 'D:/should-not-be-used.csv' },
    analysisOverride: analysisBinding,
  })
  assert.deepEqual(resolvedArtifact.issues, [])
  assert.equal(resolvedArtifact.bindings.dataPath, undefined)
  assert.equal(resolvedArtifact.bindings.analysisMetaPath, analysisBinding.metaPath)
  assert.equal(resolvedArtifact.bindings.analysisArtifacts[0].path, analysisBinding.artifacts[0].path)

  const lostArtifact = resolveFigureExecutionBindings({
    code: 'import matplotlib.pyplot as plt',
    requirements: artifactRequirements,
    analysisOverride: analysisBinding,
  })
  assert.equal(lostArtifact.issues.some((issue) => /丢失了 VIB_ANALYSIS_/.test(issue)), true)

  const dataCode = "import os\ndf = read(os.environ['VIB_DATA_PATH'])"
  const dataRequirements = captureFigureInputRequirements(dataCode)
  const resolvedData = resolveFigureExecutionBindings({
    code: dataCode,
    requirements: dataRequirements,
    currentData: { filePath: 'D:/current.csv', sheetName: 'Sheet1' },
    recentAnalysis: analysisBinding,
  })
  assert.deepEqual(resolvedData.issues, [])
  assert.equal(resolvedData.bindings.dataPath, 'D:/current.csv')
  assert.equal(resolvedData.bindings.dataSheet, 'Sheet1')
  assert.equal(resolvedData.bindings.analysisArtifacts, undefined)

  const analysisThenConfirmFigure = plan([
    { type: 'run-analysis', source: 'current-data' },
    { type: 'figure-from-analysis', source: 'latest-analysis', confirmBefore: true },
  ])
  const split = splitActionsAtStepConfirmation({
    actions: [
      { type: 'generate-figure' },
      { type: 'run-analysis' },
    ],
    plan: analysisThenConfirmFigure,
  })
  assert.ok(split)
  assert.equal(split.barrierIndex, 1)
  assert.deepEqual(split.prefixActions.map((item) => item.type), ['run-analysis'])
  assert.deepEqual(split.pendingActions.map((item) => item.type), ['generate-figure'])
  assert.equal(split.prefixChangedData, false)

  const attachThenAnalysisThenConfirmFigure = plan([
    { type: 'app-action', appAction: 'attach-data' },
    { type: 'run-analysis', source: 'current-data' },
    { type: 'figure-from-analysis', source: 'latest-analysis', confirmBefore: true },
  ])
  const splitWithDataChange = splitActionsAtStepConfirmation({
    actions: [
      { type: 'generate-figure' },
      { type: 'run-analysis' },
      { type: 'attach-data' },
    ],
    plan: attachThenAnalysisThenConfirmFigure,
  })
  assert.ok(splitWithDataChange)
  assert.deepEqual(splitWithDataChange.prefixActions.map((item) => item.type), ['attach-data', 'run-analysis'])
  assert.deepEqual(splitWithDataChange.pendingActions.map((item) => item.type), ['generate-figure'])
  assert.equal(splitWithDataChange.prefixChangedData, true)

  assert.equal(splitActionsAtStepConfirmation({
    actions: [{ type: 'run-analysis' }, { type: 'generate-figure' }],
    plan: analysisThenConfirmFigure,
    wholePlanRequiresConfirmation: true,
  }), null)

  console.log(JSON.stringify({
    passed: true,
    cases: {
      sourceResolution: ['analysis-artifact', 'synthetic', 'current-data', 'self-contained'],
      descriptiveDefaultSemantic,
      buildStrategyRouting: {
        descriptiveEmitterId: descriptiveStrategy.deterministicEmission?.emitterId,
        userCustomizationFallsBack: customizedStrategy.deterministicEmission === null,
      },
      coefficientFigureSpec: contracted.figureSpec,
      runIdPreservation: ensureSemanticRunId('run:existing'),
      preflight: {
        normalizedChanges: preflight.changes,
        wrongAxisIssues: wrongAxisPreflight.issues,
      },
      executionContext: { artifact: artifactContext, normal: normalContext },
      executionBindings: {
        analysisOnly: resolvedArtifact.bindings,
        lostAnalysisInputIssues: lostArtifact.issues,
        dataOnly: resolvedData.bindings,
      },
      stepConfirmation: {
        prefix: split.prefixActions.map((item) => item.type),
        pending: split.pendingActions.map((item) => item.type),
        prefixChangedData: split.prefixChangedData,
      },
      dataChangingConfirmation: {
        prefix: splitWithDataChange.prefixActions.map((item) => item.type),
        pending: splitWithDataChange.pendingActions.map((item) => item.type),
        prefixChangedData: splitWithDataChange.prefixChangedData,
      },
    },
  }, null, 2))
}

try {
  main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  fs.rmSync(TEMP_DIR, { recursive: true, force: true })
}
