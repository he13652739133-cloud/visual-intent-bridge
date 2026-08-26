const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-intent-grill-'))

function compileTestModules() {
  const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [
    tsc,
    path.join(ROOT, 'src', 'lib', 'semanticContract.ts'),
    path.join(ROOT, 'src', 'lib', 'intentGrill.ts'),
    '--ignoreConfig',
    '--module', 'commonjs',
    '--target', 'es2020',
    '--outDir', TEMP_DIR,
    '--esModuleInterop',
    '--skipLibCheck',
  ], { cwd: ROOT, stdio: 'pipe' })
  return require(path.join(TEMP_DIR, 'intentGrill.js'))
}

function context(overrides = {}) {
  return {
    generationRequested: true,
    hasCurrentData: false,
    hasRecentAnalysis: false,
    ...overrides,
  }
}

function main() {
  const { assessIntentGrill, createIntentResolutionSnapshot } = compileTestModules()

  const ambiguous = assessIntentGrill({ userText: '生成一个树状图', context: context() })
  assert.equal(ambiguous.status, 'needs-clarification')
  assert.equal(ambiguous.question?.id, 'figure-kind')
  assert.equal(ambiguous.completeness, 0)

  const hierarchy = assessIntentGrill({ userText: '层级关系树', session: ambiguous.session, context: context() })
  assert.equal(hierarchy.status, 'needs-clarification')
  assert.equal(hierarchy.question?.id, 'data-source')
  assert.equal(hierarchy.semantic.kind, 'hierarchy-tree')
  assert.equal(hierarchy.semantic.requiredComputation, undefined)
  assert.equal(hierarchy.completeness, 0.5)

  const hierarchyReady = assessIntentGrill({ userText: '用模拟数据', session: hierarchy.session, context: context() })
  assert.equal(hierarchyReady.status, 'ready')
  assert.equal(hierarchyReady.semantic.kind, 'hierarchy-tree')
  assert.equal(hierarchyReady.source, 'synthetic')
  assert.equal(hierarchyReady.completeness, 1)
  const hierarchyResolution = createIntentResolutionSnapshot(hierarchyReady)
  assert.deepEqual(hierarchyResolution?.decisions, [
    { gap: 'figure-kind', resolvedValue: 'hierarchy-tree' },
    { gap: 'data-source', resolvedValue: 'synthetic' },
  ])

  const explicitDendrogram = assessIntentGrill({ userText: '生成层次聚类 dendrogram', context: context() })
  assert.equal(explicitDendrogram.status, 'needs-clarification')
  assert.equal(explicitDendrogram.question?.id, 'data-source')
  assert.equal(explicitDendrogram.semantic.kind, 'dendrogram')

  const scatterWithData = assessIntentGrill({
    userText: '生成散点图',
    context: context({ hasCurrentData: true, currentDataColumns: ['x', 'y'] }),
  })
  assert.equal(scatterWithData.status, 'ready')
  assert.equal(scatterWithData.question, undefined)
  assert.equal(scatterWithData.semantic.kind, 'scatter')
  assert.equal(scatterWithData.source, 'current-data')
  assert.equal(scatterWithData.completeness, 1)
  assert.equal(createIntentResolutionSnapshot(scatterWithData), undefined)

  const coefficientRawData = assessIntentGrill({
    userText: '生成系数图',
    context: context({ hasCurrentData: true, currentDataColumns: ['x', 'y'] }),
  })
  assert.equal(coefficientRawData.status, 'needs-input')
  assert.equal(coefficientRawData.requirement?.id, 'prepare-analysis-result')
  assert.deepEqual(coefficientRawData.requirement?.missingColumns, ['term', 'estimate', 'ci_low', 'ci_high'])
  assert.equal(coefficientRawData.completeness, 1)
  assert.equal(coefficientRawData.session?.awaitingResultArtifact, true)
  const coefficientResumeFromAnalysis = assessIntentGrill({
    userText: '继续',
    session: coefficientRawData.session,
    context: context({ hasCurrentData: true, currentDataColumns: ['x', 'y'], hasRecentAnalysis: true }),
  })
  assert.equal(coefficientResumeFromAnalysis.status, 'ready')
  assert.equal(coefficientResumeFromAnalysis.source, 'analysis-artifact')

  const coefficientResultTable = assessIntentGrill({
    userText: '生成系数图',
    context: context({ hasCurrentData: true, currentDataColumns: ['term', 'estimate', 'ci_low', 'ci_high'] }),
  })
  assert.equal(coefficientResultTable.status, 'ready')
  assert.equal(coefficientResultTable.source, 'current-data')

  const analysisPreferred = assessIntentGrill({
    userText: '拿刚才分析结果画成系数图',
    context: context({ hasCurrentData: true, currentDataColumns: ['x', 'y'], hasRecentAnalysis: true, reuseRecentAnalysis: true }),
  })
  assert.equal(analysisPreferred.status, 'ready')
  assert.equal(analysisPreferred.source, 'analysis-artifact')

  const forest = assessIntentGrill({ userText: '生成一个森林图', context: context() })
  assert.equal(forest.status, 'needs-clarification')
  assert.equal(forest.question?.id, 'forest-effect-scale')
  assert.equal(forest.semantic.kind, 'forest')
  assert.equal(forest.completeness, 1 / 3)
  const forestRatio = assessIntentGrill({ userText: 'OR/HR/RR 比值尺度', session: forest.session, context: context() })
  assert.equal(forestRatio.status, 'needs-clarification')
  assert.equal(forestRatio.question?.id, 'data-source')
  assert.equal(forestRatio.session?.resolvedForestEffectScale, 'ratio')
  assert.equal(forestRatio.completeness, 2 / 3)
  const forestReady = assessIntentGrill({ userText: '用模拟数据', session: forestRatio.session, context: context() })
  assert.equal(forestReady.status, 'ready')
  assert.equal(forestReady.source, 'synthetic')
  assert.equal(forestReady.completeness, 1)
  const forestResolution = createIntentResolutionSnapshot(forestReady)
  assert.deepEqual(forestResolution?.decisions, [
    { gap: 'forest-effect-scale', resolvedValue: 'ratio' },
    { gap: 'data-source', resolvedValue: 'synthetic' },
  ])
  const explicitRatioForest = assessIntentGrill({ userText: '生成 OR 森林图', context: context() })
  assert.equal(explicitRatioForest.status, 'needs-clarification')
  assert.equal(explicitRatioForest.question?.id, 'data-source')
  assert.equal(explicitRatioForest.session?.resolvedForestEffectScale, 'ratio')

  const eventStudy = assessIntentGrill({ userText: '生成事件研究图', context: context() })
  assert.equal(eventStudy.status, 'needs-clarification')
  assert.equal(eventStudy.question?.id, 'event-reference-period')
  assert.equal(eventStudy.completeness, 1 / 3)
  const eventRefLocked = assessIntentGrill({ userText: '1', session: eventStudy.session, context: context() })
  assert.equal(eventRefLocked.status, 'needs-clarification')
  assert.equal(eventRefLocked.question?.id, 'data-source')
  assert.equal(eventRefLocked.session?.resolvedEventReferencePeriod, '-1')
  assert.equal(eventRefLocked.completeness, 2 / 3)
  const eventReady = assessIntentGrill({ userText: '用模拟数据', session: eventRefLocked.session, context: context() })
  assert.equal(eventReady.status, 'ready')
  assert.equal(eventReady.completeness, 1)
  const eventResolution = createIntentResolutionSnapshot(eventReady)
  assert.deepEqual(eventResolution?.decisions, [
    { gap: 'event-reference-period', resolvedValue: '-1' },
    { gap: 'data-source', resolvedValue: 'synthetic' },
  ])
  const explicitEventRef = assessIntentGrill({ userText: '生成事件研究图，参考期=-2', context: context() })
  assert.equal(explicitEventRef.status, 'needs-clarification')
  assert.equal(explicitEventRef.question?.id, 'data-source')
  assert.equal(explicitEventRef.session?.resolvedEventReferencePeriod, '-2')

  const cancelled = assessIntentGrill({ userText: '取消', session: explicitDendrogram.session, context: context() })
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.session, null)

  const chooseRealData = assessIntentGrill({ userText: '1', session: explicitDendrogram.session, context: context() })
  assert.equal(chooseRealData.status, 'needs-input')
  assert.equal(chooseRealData.requirement?.id, 'attach-data')
  assert.equal(chooseRealData.completeness, 1)
  const dataAttachedLater = assessIntentGrill({
    userText: '数据已经挂好了',
    session: chooseRealData.session,
    context: context({ hasCurrentData: true }),
  })
  assert.equal(dataAttachedLater.status, 'ready')
  assert.equal(dataAttachedLater.source, 'current-data')
  assert.equal(dataAttachedLater.completeness, 1)

  console.log(JSON.stringify({
    passed: true,
    cases: {
      ambiguousTree: { status: ambiguous.status, question: ambiguous.question?.id, completeness: ambiguous.completeness },
      hierarchyTree: { status: hierarchyReady.status, source: hierarchyReady.source, completeness: hierarchyReady.completeness },
      explicitDendrogram: { status: explicitDendrogram.status, question: explicitDendrogram.question?.id },
      scatterWithData: { status: scatterWithData.status, source: scatterWithData.source, completeness: scatterWithData.completeness },
      renderOnlyReadiness: {
        rawDataStatus: coefficientRawData.status,
        requirement: coefficientRawData.requirement?.id,
        resultTableStatus: coefficientResultTable.status,
        resumedAfterAnalysisSource: coefficientResumeFromAnalysis.source,
        analysisPreferredSource: analysisPreferred.source,
      },
      forestScale: { firstQuestion: forest.question?.id, ratioQuestion: forestRatio.question?.id, completeness: forestReady.completeness, decisions: forestResolution?.decisions },
      explicitRatioForest: { question: explicitRatioForest.question?.id, scale: explicitRatioForest.session?.resolvedForestEffectScale },
      eventStudyReference: { firstQuestion: eventStudy.question?.id, secondQuestion: eventRefLocked.question?.id, decisions: eventResolution?.decisions },
      explicitEventReference: { question: explicitEventRef.question?.id, period: explicitEventRef.session?.resolvedEventReferencePeriod },
      cancellation: cancelled.status,
      attachDataContinuation: { waitingStatus: chooseRealData.status, completeness: chooseRealData.completeness, finalStatus: dataAttachedLater.status, source: dataAttachedLater.source },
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
