const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-det-emitter-'))

function compileModules() {
  const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [
    tsc,
    path.join(ROOT, 'src', 'lib', 'semanticContract.ts'),
    path.join(ROOT, 'src', 'lib', 'figureSpec.ts'),
    path.join(ROOT, 'src', 'lib', 'deterministicFigureEmitter.ts'),
    '--ignoreConfig',
    '--module', 'commonjs',
    '--target', 'es2020',
    '--outDir', TEMP_DIR,
    '--esModuleInterop',
    '--skipLibCheck',
  ], { cwd: ROOT, stdio: 'pipe' })
  return {
    semantic: require(path.join(TEMP_DIR, 'semanticContract.js')),
    figureSpec: require(path.join(TEMP_DIR, 'figureSpec.js')),
    emitter: require(path.join(TEMP_DIR, 'deterministicFigureEmitter.js')),
  }
}

function findPython() {
  const localPrograms = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Python') : ''
  if (localPrograms && fs.existsSync(localPrograms)) {
    const direct = fs.readdirSync(localPrograms, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^Python\d+/i.test(entry.name))
      .map((entry) => path.join(localPrograms, entry.name, 'python.exe'))
      .filter((candidate) => fs.existsSync(candidate))
      .sort()
      .reverse()[0]
    if (direct) return { executable: direct, prefixArgs: [] }
    const launcher = path.join(localPrograms, 'Launcher', 'py.exe')
    if (fs.existsSync(launcher)) return { executable: launcher, prefixArgs: ['-3'] }
  }
  return { executable: 'python', prefixArgs: [] }
}

const PYTHON = findPython()

function runPythonEmission(emission, inputEnv, csvText, stem) {
  const csvPath = path.join(TEMP_DIR, `${stem}.csv`)
  const scriptPath = path.join(TEMP_DIR, `${stem}.py`)
  const outputPath = path.join(TEMP_DIR, `${stem}.svg`)
  fs.writeFileSync(csvPath, csvText, 'utf8')
  fs.writeFileSync(scriptPath, emission.code, 'utf8')
  execFileSync(PYTHON.executable, [...PYTHON.prefixArgs, scriptPath], {
    cwd: TEMP_DIR,
    env: { ...process.env, [inputEnv]: csvPath, VIB_OUTPUT_PATH: outputPath },
    stdio: 'pipe',
  })
  const svg = fs.readFileSync(outputPath, 'utf8')
  assert.match(svg, /<svg[\s>]/i)
  return { outputPath, svg }
}

function main() {
  const { semantic, figureSpec, emitter } = compileModules()
  const { compileFigureSpec, validateFigureSpecCode } = figureSpec
  const { canUseDeterministicFigureEmitter, emitDeterministicFigure } = emitter

  const coefficientSemantic = semantic.inferFigureSemanticContract('生成回归系数图')
  const coefficientSpec = compileFigureSpec({ userText: '把刚才结果画成系数图', semantic: coefficientSemantic, source: 'analysis-artifact' })
  assert.equal(canUseDeterministicFigureEmitter({ spec: coefficientSpec, userText: '把刚才结果画成系数图' }), true)
  const coefficient = emitDeterministicFigure(coefficientSpec)
  assert.ok(coefficient)
  assert.match(coefficient.code, /VIB deterministic emitter v0\.1/)
  assert.match(coefficient.code, /xerr=/)
  assert.match(coefficient.code, /ax\.axvline\(x=0/)
  assert.equal(validateFigureSpecCode({ backend: 'python', code: coefficient.code, spec: coefficientSpec }).ok, true)
  const coefficientRun = runPythonEmission(coefficient, 'VIB_ANALYSIS_CSV', [
    'term,estimate,ci_low,ci_high',
    'const,0.12,0.01,0.23',
    'x,1.99,1.95,2.04',
  ].join('\n'), 'coefficient')

  const descriptiveSemantic = semantic.inferFigureSemanticContract('生成描述统计摘要图')
  const descriptiveSpec = compileFigureSpec({ userText: '把描述统计结果画成摘要图', semantic: descriptiveSemantic, source: 'analysis-artifact' })
  assert.equal(descriptiveSpec.kind, 'descriptive-summary')
  assert.equal(descriptiveSpec.uncertainty?.kind, 'standard-deviation')
  assert.equal(canUseDeterministicFigureEmitter({ spec: descriptiveSpec, userText: '把描述统计结果画成摘要图' }), true)
  const descriptive = emitDeterministicFigure(descriptiveSpec)
  assert.ok(descriptive)
  assert.match(descriptive.code, /xerr=sd_value/)
  assert.match(descriptive.code, /df\['p25'\]/)
  assert.match(descriptive.code, /df\['p50'\]/)
  assert.match(descriptive.code, /df\['p75'\]/)
  assert.equal(validateFigureSpecCode({ backend: 'python', code: descriptive.code, spec: descriptiveSpec }).ok, true)
  const descriptiveRun = runPythonEmission(descriptive, 'VIB_ANALYSIS_CSV', [
    'variable,n_valid,missing,mean,std,min,p25,p50,p75,max',
    'x,6,0,3.5,1.87,1,2.25,3.5,4.75,6',
    'y,6,0,7.15,3.73,2.1,4.725,7.15,9.65,12.1',
  ].join('\n'), 'descriptive-summary')

  const forestSemantic = semantic.inferFigureSemanticContract('生成 OR 森林图')
  const forestSpec = compileFigureSpec({ userText: '生成 OR/HR/RR 比值尺度森林图', semantic: forestSemantic, source: 'synthetic' })
  assert.equal(canUseDeterministicFigureEmitter({ spec: forestSpec, userText: '生成 OR 森林图' }), true)
  const forest = emitDeterministicFigure(forestSpec)
  assert.ok(forest)
  assert.match(forest.code, /set_xscale\('log'\)/)
  assert.match(forest.code, /ax\.axvline\(x=1/)
  assert.equal(validateFigureSpecCode({ backend: 'python', code: forest.code, spec: forestSpec }).ok, true)
  const forestRun = runPythonEmission(forest, 'VIB_DATA_PATH', [
    'term,estimate,ci_low,ci_high',
    'Study A,1.25,1.02,1.53',
    'Study B,0.82,0.68,0.99',
    'Study C,1.47,1.10,1.96',
  ].join('\n'), 'forest')

  const fixedEffectSemantic = semantic.inferFigureSemanticContract('把年份固定效应系数画成趋势图')
  const fixedEffectSpec = compileFigureSpec({ userText: '把年份固定效应系数画成趋势图', semantic: fixedEffectSemantic, source: 'analysis-artifact' })
  assert.equal(fixedEffectSpec.kind, 'fixed-effect-trend')
  assert.equal(fixedEffectSpec.renderMode, 'render-only')
  assert.equal(fixedEffectSpec.uncertainty.axis, 'y')
  assert.equal(fixedEffectSpec.referenceLine.value, 0)
  assert.equal(canUseDeterministicFigureEmitter({ spec: fixedEffectSpec, userText: '把年份固定效应系数画成趋势图' }), true)
  const fixedEffectTrend = emitDeterministicFigure(fixedEffectSpec)
  assert.ok(fixedEffectTrend)
  assert.equal(fixedEffectTrend.emitterId, 'vib-deterministic-fixed-effect-trend/v0.1')
  assert.match(fixedEffectTrend.code, /yerr=/)
  assert.match(fixedEffectTrend.code, /ax\.axhline\(y=0/)
  assert.match(fixedEffectTrend.code, /year\|年份\|年度/)
  assert.equal(validateFigureSpecCode({ backend: 'python', code: fixedEffectTrend.code, spec: fixedEffectSpec }).ok, true)
  const fixedEffectRun = runPythonEmission(fixedEffectTrend, 'VIB_ANALYSIS_CSV', [
    'term,estimate,ci_low,ci_high',
    'x,1.20,1.05,1.35',
    'year:2020,0,0,0',
    'year:2021,0.18,0.04,0.32',
    'year:2022,-0.09,-0.22,0.04',
  ].join('\n'), 'fixed-effect-trend')

  const eventSemantic = semantic.inferFigureSemanticContract('生成事件研究图，参考期=-1')
  const eventSpec = compileFigureSpec({ userText: '生成事件研究图，参考期=-1', semantic: eventSemantic, source: 'synthetic' })
  assert.equal(canUseDeterministicFigureEmitter({ spec: eventSpec, userText: '生成事件研究图' }), true)
  const eventStudy = emitDeterministicFigure(eventSpec)
  assert.ok(eventStudy)
  assert.match(eventStudy.code, /yerr=/)
  assert.match(eventStudy.code, /ax\.axhline\(y=0/)
  assert.match(eventStudy.code, /Reference period/)
  assert.equal(validateFigureSpecCode({ backend: 'python', code: eventStudy.code, spec: eventSpec }).ok, true)
  const eventRun = runPythonEmission(eventStudy, 'VIB_DATA_PATH', [
    'term,estimate,ci_low,ci_high',
    '-3,-0.18,-0.35,-0.01',
    '-2,-0.08,-0.22,0.06',
    '-1,0,0,0',
    '0,0.16,0.03,0.29',
    '1,0.31,0.15,0.47',
  ].join('\n'), 'event-study')
  assert.match(eventRun.svg, /Reference period/)

  assert.equal(canUseDeterministicFigureEmitter({ spec: coefficientSpec, userText: '画成红色系数图' }), false)
  assert.equal(canUseDeterministicFigureEmitter({ spec: coefficientSpec, userText: '系数图', hasReferenceContext: true }), false)
  assert.equal(canUseDeterministicFigureEmitter({ spec: { ...coefficientSpec, titlePolicy: 'allow-explicit' }, userText: '标题设为 Test' }), false)
  assert.equal(canUseDeterministicFigureEmitter({ spec: { ...eventSpec, referencePeriod: undefined }, userText: '事件研究图' }), false)

  console.log(JSON.stringify({
    passed: true,
    cases: {
      coefficient: { emitterId: coefficient.emitterId, output: coefficientRun.outputPath },
      descriptiveSummary: { emitterId: descriptive.emitterId, output: descriptiveRun.outputPath },
      fixedEffectTrend: { emitterId: fixedEffectTrend.emitterId, output: fixedEffectRun.outputPath },
      forest: { emitterId: forest.emitterId, output: forestRun.outputPath },
      eventStudy: { emitterId: eventStudy.emitterId, output: eventRun.outputPath },
      customizationFallsBackToBuilder: true,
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
