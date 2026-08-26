const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-analysis-artifacts-'))

function compileModule() {
  const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [
    tsc,
    path.join(ROOT, 'src', 'lib', 'analysisArtifacts.ts'),
    '--ignoreConfig',
    '--module', 'commonjs',
    '--target', 'es2020',
    '--outDir', TEMP_DIR,
    '--esModuleInterop',
    '--skipLibCheck',
  ], { cwd: ROOT, stdio: 'pipe' })
  return require(path.join(TEMP_DIR, 'analysisArtifacts.js'))
}

try {
  const artifacts = compileModule()
  const columns = artifacts.DESCRIPTIVE_RESULT_COLUMNS
  assert.deepEqual(columns, ['variable', 'n_valid', 'missing', 'mean', 'std', 'min', 'p25', 'p50', 'p75', 'max'])
  assert.deepEqual(artifacts.ESTIMATE_RESULT_COLUMNS, ['term', 'estimate', 'ci_low', 'ci_high'])
  assert.deepEqual(artifacts.requiredRenderOnlyResultColumns('coefficient'), artifacts.ESTIMATE_RESULT_COLUMNS)
  assert.deepEqual(artifacts.requiredRenderOnlyResultColumns('forest'), artifacts.ESTIMATE_RESULT_COLUMNS)
  assert.deepEqual(artifacts.requiredRenderOnlyResultColumns('event-study'), artifacts.ESTIMATE_RESULT_COLUMNS)
  assert.deepEqual(artifacts.requiredRenderOnlyResultColumns('fixed-effect-trend'), artifacts.ESTIMATE_RESULT_COLUMNS)
  assert.deepEqual(artifacts.requiredRenderOnlyResultColumns('descriptive-summary'), columns)
  assert.deepEqual(artifacts.requiredRenderOnlyResultColumns('scatter'), [])
  assert.deepEqual(artifacts.defaultAnalysisArtifactContract('descriptive'), { requiredCsvColumns: columns })
  assert.equal(artifacts.defaultAnalysisArtifactContract('ols'), undefined)

  const descriptiveCsv = '"variable","n_valid","missing","mean","std","min","p25","p50","p75","max"\n"x",6,0,3.5,1.2,1,2,3,4,6\n'
  assert.equal(artifacts.analysisArtifactsMeetContract([
    { name: 'analysis-table.csv', extension: '.csv', preview: descriptiveCsv },
  ], artifacts.defaultAnalysisArtifactContract('descriptive')), true)
  assert.equal(artifacts.analysisArtifactsMeetContract([
    { name: 'analysis-table.csv', extension: '.csv', preview: 'variable,mean,std\nx,1,2\n' },
  ], artifacts.defaultAnalysisArtifactContract('descriptive')), false)
  assert.equal(artifacts.analysisArtifactsMeetContract([
    { name: 'analysis-table.csv', extension: '.csv', preview: 'term,estimate\nyear:2020,0\n' },
    { name: 'analysis-summary.txt', extension: '.txt', preview: 'year: baseline included' },
  ], { requiredCsvColumns: ['term', 'estimate'], requireAnyTextIncludes: ['year:'] }), true)
  assert.equal(artifacts.analysisArtifactsMeetContract([
    { name: 'analysis-table.csv', extension: '.csv', preview: 'term,estimate\nx,1\n' },
  ], { requiredCsvColumns: ['term', 'estimate'], requireAnyTextIncludes: ['year:'] }), false)

  const parsedPreview = artifacts.parseCsvPreviewTable('term,estimate,note\n"year:2020",0,"baseline, explicit"\n"year:2021",0.4,"next"\n', 12, 8)
  assert.deepEqual(parsedPreview.header, ['term', 'estimate', 'note'])
  assert.equal(parsedPreview.body[0][2], 'baseline, explicit')
  assert.equal(artifacts.analysisArtifactsHaveYearCoefficientRows([
    { name: 'analysis-table.csv', extension: '.csv', preview: 'term,estimate\nyear:2020,0\nyear:2021,0.4\n' },
  ]), true)
  assert.equal(artifacts.analysisArtifactsHaveYearCoefficientRows([
    { name: 'analysis-table.csv', extension: '.csv', preview: 'term,estimate\nx,0.4\n' },
  ]), false)

  const code = artifacts.stableDescriptiveAnalysisPython()
  for (const column of columns) assert.equal(code.includes(`\"${column}\"`), true)
  assert.match(code, /VIB_DATA_PATH/)
  assert.match(code, /VIB_OUTPUT_CSV/)
  assert.match(code, /VIB_OUTPUT_TEXT/)
  assert.match(code, /VIB_OUTPUT_JSON/)

  console.log(JSON.stringify({
    passed: true,
    descriptiveColumns: columns,
    estimateColumns: artifacts.ESTIMATE_RESULT_COLUMNS,
    sharedRenderOnlySchemaResolution: true,
    quotedCsvHeaderAccepted: true,
    missingColumnRejected: true,
    textEvidenceContractChecked: true,
    sharedCsvPreviewParser: true,
    yearCoefficientCapabilityCheck: true,
    stableAdapterUsesCanonicalSchema: true,
  }, null, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  fs.rmSync(TEMP_DIR, { recursive: true, force: true })
}
