const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-figure-spec-'))

function compileTestModules() {
  const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
  execFileSync(process.execPath, [
    tsc,
    path.join(ROOT, 'src', 'lib', 'semanticContract.ts'),
    path.join(ROOT, 'src', 'lib', 'figureSpec.ts'),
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
  }
}

function main() {
  const { semantic, figureSpec } = compileTestModules()
  const {
    compileFigureSpec,
    normalizeFigureCodeToSpec,
    validateFigureSpecCode,
  } = figureSpec

  const descriptiveSemantic = semantic.inferFigureSemanticContract('把刚才分析结果画成图')
  const defaultSpec = compileFigureSpec({
    userText: '把刚才分析结果画成图',
    semantic: descriptiveSemantic,
    source: 'analysis-artifact',
  })
  assert.equal(defaultSpec.titlePolicy, 'forbid')

  const titledCode = [
    "import os",
    "import pandas as pd",
    "import matplotlib.pyplot as plt",
    "df = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
    "fig, ax = plt.subplots()",
    "ax.bar(['x'], [1])",
    "ax.set_title('Descriptive Statistics')",
    "fig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')",
  ].join('\n')
  const normalized = normalizeFigureCodeToSpec({ backend: 'python', code: titledCode, spec: defaultSpec })
  assert.equal(normalized.changes.length, 1)
  assert.equal(/set_title/.test(normalized.code), false)
  assert.equal(validateFigureSpecCode({ backend: 'python', code: normalized.code, spec: defaultSpec }).ok, true)

  const explicitTitleSpec = compileFigureSpec({
    userText: '画图，标题设为 Descriptive Statistics',
    semantic: descriptiveSemantic,
    source: 'analysis-artifact',
  })
  assert.equal(explicitTitleSpec.titlePolicy, 'allow-explicit')
  assert.equal(normalizeFigureCodeToSpec({ backend: 'python', code: titledCode, spec: explicitTitleSpec }).changes.length, 0)

  const coefficientSemantic = semantic.inferFigureSemanticContract('回归系数图')
  const coefficientSpec = compileFigureSpec({
    userText: '把刚才结果画成系数图',
    semantic: coefficientSemantic,
    source: 'analysis-artifact',
  })
  assert.equal(coefficientSpec.kind, 'coefficient')
  const validCoefficient = [
    "import os",
    "import pandas as pd",
    "import matplotlib.pyplot as plt",
    "df = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
    "required = {'term','estimate','ci_low','ci_high'}",
    "est = df['estimate']",
    "lo = df['ci_low']",
    "hi = df['ci_high']",
    "fig, ax = plt.subplots()",
    "ax.errorbar(est, range(len(df)), xerr=[est-lo, hi-est], fmt='o')",
    "ax.axvline(0, color='0.5')",
    "fig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')",
  ].join('\n')
  assert.equal(validateFigureSpecCode({ backend: 'python', code: validCoefficient, spec: coefficientSpec }).ok, true)

  const rawDataCoefficient = `${validCoefficient}\nraw = pd.read_csv(os.environ['VIB_DATA_PATH'])`
  const rawDataCheck = validateFigureSpecCode({ backend: 'python', code: rawDataCoefficient, spec: coefficientSpec })
  assert.equal(rawDataCheck.ok, false)
  assert.equal(rawDataCheck.issues.some((issue) => /artifact-only/.test(issue)), true)

  const noCiCoefficient = validCoefficient
    .replace("ax.errorbar(est, range(len(df)), xerr=[est-lo, hi-est], fmt='o')", "ax.plot(est, range(len(df)), 'o')")
  const noCiCheck = validateFigureSpecCode({ backend: 'python', code: noCiCoefficient, spec: coefficientSpec })
  assert.equal(noCiCheck.ok, false)
  assert.equal(noCiCheck.issues.some((issue) => /置信区间/.test(issue)), true)

  const forestSemantic = semantic.inferFigureSemanticContract('生成森林图')
  const genericForestSpec = compileFigureSpec({ userText: '生成森林图', semantic: forestSemantic, source: 'analysis-artifact' })
  assert.equal(genericForestSpec.kind, 'forest')
  assert.equal(genericForestSpec.effectScale, undefined)
  assert.equal(genericForestSpec.referenceLine, undefined)
  const ratioForestSpec = compileFigureSpec({ userText: '生成 OR/HR/RR 比值尺度森林图', semantic: forestSemantic, source: 'analysis-artifact' })
  assert.equal(ratioForestSpec.effectScale, 'ratio')
  assert.equal(ratioForestSpec.referenceLine?.value, 1)
  const differenceForestSpec = compileFigureSpec({ userText: '生成回归系数尺度森林图', semantic: forestSemantic, source: 'analysis-artifact' })
  assert.equal(differenceForestSpec.effectScale, 'difference')
  assert.equal(differenceForestSpec.referenceLine?.value, 0)

  const eventSemantic = semantic.inferFigureSemanticContract('生成事件研究图，参考期=-1')
  assert.equal(eventSemantic.kind, 'event-study')
  const eventSpec = compileFigureSpec({ userText: '生成事件研究图，参考期=-1', semantic: eventSemantic, source: 'analysis-artifact' })
  assert.equal(eventSpec.kind, 'event-study')
  assert.equal(eventSpec.referencePeriod, '-1')
  assert.equal(eventSpec.referenceLine?.axis, 'y')
  assert.equal(eventSpec.referenceLine?.value, 0)
  assert.equal(eventSpec.renderMode, 'render-only')
  const forbiddenEventComputation = [
    "import os",
    "import pandas as pd",
    "import matplotlib.pyplot as plt",
    "df = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])",
    "required = ['term','estimate','ci_low','ci_high']",
    "agg = df.groupby('term')['estimate'].agg(['mean','std'])",
    "fig, ax = plt.subplots()",
    "ax.errorbar(df['term'], df['estimate'], yerr=df['ci_high']-df['estimate'])",
    "ax.axhline(0)",
  ].join('\n')
  const renderOnlyCheck = validateFigureSpecCode({ backend: 'python', code: forbiddenEventComputation, spec: eventSpec })
  assert.equal(renderOnlyCheck.ok, false)
  assert.equal(renderOnlyCheck.issues.some((issue) => /render-only/.test(issue)), true)
  const eventDecisionSpec = compileFigureSpec({ userText: '生成事件研究图\nevent-reference-period=-2', semantic: eventSemantic, source: 'analysis-artifact' })
  assert.equal(eventDecisionSpec.referencePeriod, '-2')

  const heatmapSemantic = semantic.inferFigureSemanticContract('生成热图')
  const heatmapSpec = compileFigureSpec({ userText: '生成热图', semantic: heatmapSemantic, source: 'current-data' })
  const fakeHeatmap = [
    "import os",
    "import pandas as pd",
    "df = pd.read_csv(os.environ['VIB_DATA_PATH'])",
    "import matplotlib.pyplot as plt",
    "fig, ax = plt.subplots()",
    "ax.plot([1,2],[3,4])",
  ].join('\n')
  const fakeHeatmapCheck = validateFigureSpecCode({ backend: 'python', code: fakeHeatmap, spec: heatmapSpec })
  assert.equal(fakeHeatmapCheck.ok, false)
  assert.equal(fakeHeatmapCheck.issues.some((issue) => /heatmap/.test(issue)), true)

  const realHeatmap = `${fakeHeatmap.replace("ax.plot([1,2],[3,4])", "ax.imshow(df.select_dtypes('number').to_numpy())")}\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')`
  assert.equal(validateFigureSpecCode({ backend: 'python', code: realHeatmap, spec: heatmapSpec }).ok, true)

  console.log(JSON.stringify({
    passed: true,
    cases: {
      defaultTitleRemoved: normalized.changes,
      explicitTitleAllowed: explicitTitleSpec.titlePolicy,
      coefficientContract: coefficientSpec,
      artifactOnlyRejectedRawData: rawDataCheck.issues,
      missingCiRejected: noCiCheck.issues,
      forestContracts: { generic: genericForestSpec, ratio: ratioForestSpec, difference: differenceForestSpec },
      eventStudyContract: eventSpec,
      renderOnlyRejectedComputation: renderOnlyCheck.issues,
      fakeHeatmapRejected: fakeHeatmapCheck.issues,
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
