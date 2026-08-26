const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-analysis-runtime-'))

function compileModule() {
  const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [
    tsc,
    path.join(ROOT, 'src', 'lib', 'analysisRuntime.ts'),
    '--ignoreConfig',
    '--module', 'commonjs',
    '--target', 'es2020',
    '--outDir', TEMP_DIR,
    '--esModuleInterop',
    '--skipLibCheck',
  ], { cwd: ROOT, stdio: 'pipe' })
  return require(path.join(TEMP_DIR, 'analysisRuntime.js'))
}

try {
  const runtime = compileModule()
  const attached = runtime.sanitizeAnalysisModelSpec({
    dependent: 'y',
    independent: ['x', 'missing', 'x'],
    fixedEffects: ['firm', 'unknown'],
    clusterBy: ['firm', 'bad'],
    standardErrors: 'clustered',
  }, ['y', 'x', 'firm', 'year'])
  assert.deepEqual(attached, {
    dependent: 'y',
    independent: ['x'],
    fixedEffects: ['firm'],
    clusterBy: ['firm'],
    standardErrors: 'clustered',
  })

  const invalid = runtime.sanitizeAnalysisModelSpec({ dependent: 'not_in_data', independent: ['also_bad'] }, ['x', 'y'])
  assert.equal(invalid, undefined)

  const synthetic = runtime.sanitizeSyntheticAnalysisModelSpec({
    dependent: 'outcome',
    independent: ['treatment', 'control'],
    fixedEffects: ['firm', 'year'],
    clusterBy: ['firm'],
    standardErrors: 'clustered',
  })
  assert.deepEqual(synthetic, {
    dependent: 'outcome',
    independent: ['treatment', 'control'],
    fixedEffects: ['firm', 'year'],
    clusterBy: ['firm'],
    standardErrors: 'clustered',
  })

  const locked = runtime.lockAnalysisModelSpec({
    dependent: 'y',
    independent: ['x'],
    fixedEffects: [],
    clusterBy: [],
    standardErrors: 'conventional',
  }, {
    dependent: 'wrong_y',
    independent: ['z'],
    fixedEffects: ['firm'],
    clusterBy: ['firm'],
    standardErrors: 'clustered',
  })
  assert.deepEqual(locked, {
    dependent: 'y',
    independent: ['x'],
    fixedEffects: ['firm'],
    clusterBy: ['firm'],
    standardErrors: 'conventional',
  })

  const proposedOnly = { dependent: 'y', independent: ['x'] }
  assert.equal(runtime.lockAnalysisModelSpec(undefined, proposedOnly), proposedOnly)

  const explicitTextSpec = runtime.inferAnalysisModelSpecFromText('y 为因变量，x 为自变量，控制 firm 和 year 固定效应，按 firm 聚类')
  assert.deepEqual(explicitTextSpec, {
    dependent: 'y',
    independent: ['x'],
    fixedEffects: ['firm', 'year'],
    clusterBy: ['firm'],
    standardErrors: 'clustered',
  })
  const genericOls = runtime.genericOlsSpecForCurrentData('跑个回归看看', ['x', 'y', 'Unnamed: 0'])
  assert.deepEqual(genericOls, { dependent: 'y', independent: ['x'], fixedEffects: [], clusterBy: [], standardErrors: 'conventional' })
  assert.equal(runtime.genericOlsSpecForCurrentData('跑个回归看看', ['x', 'y', 'z']), undefined)
  assert.equal(runtime.genericOlsSpecForCurrentData('跑个固定效应回归', ['x', 'y']), undefined)

  const stableOls = runtime.stableGenericOlsAction(genericOls)
  assert.equal(stableOls.analysisKind, 'ols')
  assert.equal(stableOls.dataMode, 'attached')
  assert.match(stableOls.code, /VIB_DATA_PATH/)
  assert.match(stableOls.code, /sm\.OLS/)
  assert.match(stableOls.code, /ci_low/)
  assert.match(stableOls.code, /VIB_OUTPUT_CSV/)

  const yearCoefficientAction = runtime.stableYearCoefficientAnalysisAction(explicitTextSpec)
  assert.ok(yearCoefficientAction)
  assert.equal(yearCoefficientAction.analysisKind, 'fixed-effects')
  assert.equal(yearCoefficientAction.artifactCompletion, 'year-fixed-effects-coefficients')
  assert.deepEqual(yearCoefficientAction.artifactContract.requiredCsvColumns, ['term', 'estimate', 'std_error', 'ci_low', 'ci_high'])
  assert.equal(yearCoefficientAction.artifactContract.requireAnyTextIncludes[0], 'year:')
  assert.match(yearCoefficientAction.code, /cov_type='cluster'/)
  assert.match(yearCoefficientAction.code, /estimate': 0\.0/)
  assert.equal(runtime.stableYearCoefficientAnalysisAction({ dependent: 'y', independent: ['x'], fixedEffects: ['firm'] }), undefined)

  const normalizedDescriptive = runtime.normalizeAnalysisAction({
    action: {
      backend: 'PYTHON',
      code: 'print(1)',
      analysisKind: 'DESCRIPTIVE',
      dataMode: 'attached',
      title: '描述统计',
      modelSpec: { dependent: 'y', independent: ['x', 'missing'] },
    },
    dataColumns: ['x', 'y'],
  })
  assert.equal(normalizedDescriptive.backend, 'python')
  assert.equal(normalizedDescriptive.analysisKind, 'descriptive')
  assert.equal(normalizedDescriptive.dataMode, 'attached')
  assert.deepEqual(normalizedDescriptive.modelSpec, { dependent: 'y', independent: ['x'], fixedEffects: undefined, clusterBy: undefined, standardErrors: undefined })
  assert.deepEqual(normalizedDescriptive.artifactContract.requiredCsvColumns, ['variable', 'n_valid', 'missing', 'mean', 'std', 'min', 'p25', 'p50', 'p75', 'max'])

  const normalizedSynthetic = runtime.normalizeAnalysisAction({
    action: {
      backend: 'r',
      code: 'cat(1)',
      analysisKind: 'ols',
      dataMode: 'synthetic',
      modelSpec: { dependent: 'outcome', independent: ['treatment'], clusterBy: ['firm'], standardErrors: 'clustered' },
    },
  })
  assert.equal(normalizedSynthetic.dataMode, 'synthetic')
  assert.deepEqual(normalizedSynthetic.modelSpec, {
    dependent: 'outcome', independent: ['treatment'], fixedEffects: undefined, clusterBy: ['firm'], standardErrors: 'clustered',
  })
  assert.equal(normalizedSynthetic.artifactContract, undefined)

  const malformedKind = runtime.normalizeAnalysisAction({
    action: { backend: 'stata', code: 'display 1', analysisKind: 'made-up-kind', dataMode: 'whatever' },
    dataColumns: ['x', 'y'],
  })
  assert.equal(malformedKind.analysisKind, 'custom')
  assert.equal(malformedKind.dataMode, 'attached')
  assert.equal(runtime.normalizeAnalysisAction({ action: { backend: 'javascript', code: 'x' } }), undefined)
  assert.equal(runtime.normalizeAnalysisAction({ action: { backend: 'python', code: '   ' } }), undefined)

  const preparedDescriptive = runtime.prepareAnalysisExecution({
    action: normalizedDescriptive,
    activeData: { filePath: 'D:/data/input.xlsx', sheetName: 'Sheet2' },
  })
  assert.equal(preparedDescriptive.runnable.backend, 'python')
  assert.match(preparedDescriptive.runnable.code, /VIB_OUTPUT_CSV/)
  assert.match(preparedDescriptive.runnable.code, /n_valid/)
  assert.equal(preparedDescriptive.dataPath, 'D:/data/input.xlsx')
  assert.equal(preparedDescriptive.dataSheet, 'Sheet2')
  assert.equal(preparedDescriptive.dataFormat, 'xlsx')
  assert.equal(preparedDescriptive.issue, undefined)

  const missingAttached = runtime.prepareAnalysisExecution({
    action: normalizedDescriptive,
  })
  assert.match(missingAttached.issue, /当前没有挂载数据/)

  const preparedSynthetic = runtime.prepareAnalysisExecution({ action: normalizedSynthetic })
  assert.equal(preparedSynthetic.dataFormat, 'synthetic')
  assert.equal(preparedSynthetic.dataPath, undefined)
  assert.equal(preparedSynthetic.issue, undefined)

  const originalForRepair = {
    ...normalizedDescriptive,
    artifactCompletion: 'locked-completion',
    modelSpec: { dependent: 'y', independent: ['x'], standardErrors: 'conventional' },
  }
  const repaired = runtime.lockAnalysisRepairAction(originalForRepair, {
    type: 'run-analysis',
    backend: 'r',
    code: 'cat("fixed")',
    title: '修复代码',
    analysisKind: 'fixed-effects',
    dataMode: 'synthetic',
    modelSpec: { dependent: 'wrong', independent: ['z'], standardErrors: 'clustered' },
    artifactContract: { requiredCsvColumns: ['wrong'] },
    artifactCompletion: 'changed-completion',
  })
  assert.equal(repaired.backend, 'r')
  assert.equal(repaired.code, 'cat("fixed")')
  assert.equal(repaired.analysisKind, originalForRepair.analysisKind)
  assert.equal(repaired.dataMode, originalForRepair.dataMode)
  assert.deepEqual(repaired.modelSpec, originalForRepair.modelSpec)
  assert.deepEqual(repaired.artifactContract, originalForRepair.artifactContract)
  assert.equal(repaired.artifactCompletion, 'locked-completion')

  console.log(JSON.stringify({
    passed: true,
    attachedFieldWhitelist: attached,
    invalidSpecRejected: true,
    syntheticSpecSanitized: synthetic,
    inferredFieldsLockedAgainstModelDrift: locked,
    analysisIntentCompilation: {
      explicitTextSpec,
      genericOls,
      stableOlsTitle: stableOls.title,
      yearCoefficientArtifactContract: yearCoefficientAction.artifactContract,
    },
    providerActionNormalization: {
      descriptive: normalizedDescriptive,
      synthetic: normalizedSynthetic,
      malformedKindFallsBackToCustom: malformedKind.analysisKind,
      invalidBackendOrEmptyCodeRejected: true,
    },
    executionPreparation: {
      descriptiveUsesStableAdapterImmediately: preparedDescriptive.runnable.backend === 'python',
      attachedDataBinding: { path: preparedDescriptive.dataPath, sheet: preparedDescriptive.dataSheet, format: preparedDescriptive.dataFormat },
      missingAttachedDataRejected: Boolean(missingAttached.issue),
      syntheticNeedsNoAttachedData: preparedSynthetic.dataFormat === 'synthetic',
    },
    repairContractLock: {
      backendMayChange: repaired.backend,
      analysisKindLocked: repaired.analysisKind,
      dataModeLocked: repaired.dataMode,
      modelSpecLocked: repaired.modelSpec,
      artifactContractLocked: repaired.artifactContract,
      artifactCompletionLocked: repaired.artifactCompletion,
    },
  }, null, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  fs.rmSync(TEMP_DIR, { recursive: true, force: true })
}
