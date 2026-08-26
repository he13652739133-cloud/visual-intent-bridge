const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')

function matchingOutcomeDirs(stem) {
  if (!fs.existsSync(OUTCOME)) return []
  return fs.readdirSync(OUTCOME, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.endsWith(`_${stem}`))
    .map((entry) => path.join(OUTCOME, entry.name))
    .sort()
}

async function attempt(page, payload) {
  return page.evaluate(async (input) => {
    try {
      const result = await window.vib.runGeneratedFigure(input)
      return { ok: true, result }
    } catch (error) {
      return { ok: false, error: String(error?.message || error) }
    }
  }, payload)
}

async function main() {
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')

    const titleStem = 'executor_gate_title_violation'
    const titleBefore = matchingOutcomeDirs(titleStem)
    const titleViolation = await attempt(page, {
      backend: 'python',
      filename: `${titleStem}.svg`,
      code: `import os\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots()\nax.scatter([1,2],[2,3])\nax.set_title('Unauthorized')\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\n`,
      figureSpec: {
        version: 'vib-figure-spec/v0.1',
        kind: 'scatter',
        source: 'self-contained',
        titlePolicy: 'forbid',
        evidence: ['executor-gate-test'],
      },
    })
    const titleAfter = matchingOutcomeDirs(titleStem)

    const sourceStem = 'executor_gate_source_violation'
    const sourceBefore = matchingOutcomeDirs(sourceStem)
    const sourceViolation = await attempt(page, {
      backend: 'python',
      filename: `${sourceStem}.svg`,
      code: `import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf = pd.read_csv(os.environ['VIB_DATA_PATH'])\nfig, ax = plt.subplots()\nax.scatter(df.iloc[:,0], df.iloc[:,1])\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\n`,
      figureSpec: {
        version: 'vib-figure-spec/v0.1',
        kind: 'scatter',
        source: 'self-contained',
        titlePolicy: 'forbid',
        evidence: ['executor-gate-test'],
      },
    })
    const sourceAfter = matchingOutcomeDirs(sourceStem)

    const renderOnlyStem = 'executor_gate_render_only_violation'
    const renderOnlyBefore = matchingOutcomeDirs(renderOnlyStem)
    const renderOnlyViolation = await attempt(page, {
      backend: 'python',
      filename: `${renderOnlyStem}.svg`,
      code: `import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf = pd.DataFrame({'term':['x','x'],'estimate':[1.0,1.2],'ci_low':[0.8,1.0],'ci_high':[1.2,1.4]})\nagg = df.groupby('term')['estimate'].agg(['mean','std'])\nfig, ax = plt.subplots()\nax.errorbar([1.1], [0], xerr=[[0.2],[0.2]], fmt='o')\nax.axvline(0)\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\n`,
      figureSpec: {
        version: 'vib-figure-spec/v0.1',
        kind: 'coefficient',
        source: 'self-contained',
        titlePolicy: 'forbid',
        uncertainty: { kind: 'confidence-interval', required: true, axis: 'x' },
        referenceLine: { axis: 'x', value: 0, required: true },
        renderMode: 'render-only',
        evidence: ['executor-render-only-test'],
      },
    })
    const renderOnlyAfter = matchingOutcomeDirs(renderOnlyStem)

    const invalidSpecStem = 'executor_gate_invalid_spec'
    const invalidSpecBefore = matchingOutcomeDirs(invalidSpecStem)
    const invalidSpec = await attempt(page, {
      backend: 'python',
      filename: `${invalidSpecStem}.svg`,
      code: `import os\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots()\nax.scatter([1],[1])\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\n`,
      figureSpec: { kind: 'not-a-real-kind', source: 'self-contained', titlePolicy: 'forbid' },
    })
    const invalidSpecAfter = matchingOutcomeDirs(invalidSpecStem)

    const emitterSpoofStem = 'executor_gate_fixed_effect_emitter_spoof'
    const emitterSpoofBefore = matchingOutcomeDirs(emitterSpoofStem)
    const emitterSpoof = await attempt(page, {
      backend: 'python',
      filename: `${emitterSpoofStem}.svg`,
      emitterId: 'vib-deterministic-fixed-effect-trend/v0.1',
      code: `import os\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots()\nax.errorbar([0,1], [0,0.2], yerr=[[0,0.1],[0,0.1]], fmt='o-')\nax.axhline(0)\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\n`,
      figureSpec: {
        version: 'vib-figure-spec/v0.1',
        kind: 'fixed-effect-trend',
        source: 'self-contained',
        titlePolicy: 'forbid',
        requiredColumns: ['term', 'estimate', 'ci_low', 'ci_high'],
        uncertainty: { kind: 'confidence-interval', required: true, axis: 'y' },
        referenceLine: { axis: 'y', value: 0, required: true },
        renderMode: 'render-only',
        evidence: ['executor-emitter-spoof-test'],
      },
    })
    const emitterSpoofAfter = matchingOutcomeDirs(emitterSpoofStem)

    const validStem = 'executor_gate_valid_scatter'
    const valid = await attempt(page, {
      backend: 'python',
      filename: `${validStem}.svg`,
      code: `import os\nimport matplotlib as mpl\nmpl.rcParams['svg.fonttype'] = 'none'\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots(figsize=(4,3))\nax.scatter([1,2,3],[2,3,5])\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\nplt.close(fig)\n`,
      figureSpec: {
        version: 'vib-figure-spec/v0.1',
        kind: 'scatter',
        source: 'self-contained',
        titlePolicy: 'forbid',
        evidence: ['executor-gate-test'],
      },
    })
    const validMeta = valid.ok && valid.result?.metaPath && fs.existsSync(valid.result.metaPath)
      ? JSON.parse(fs.readFileSync(valid.result.metaPath, 'utf8'))
      : null

    const legacyStem = 'executor_gate_legacy_derived'
    const legacy = await attempt(page, {
      backend: 'python',
      filename: `${legacyStem}.svg`,
      title: 'Legacy direct backend test',
      code: `import os\nimport matplotlib.pyplot as plt\nfig, ax = plt.subplots(figsize=(4,3))\nax.plot([1,2,3],[1,4,9])\nax.set_title('Legacy title')\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\nplt.close(fig)\n`,
    })
    const legacyMeta = legacy.ok && legacy.result?.metaPath && fs.existsSync(legacy.result.metaPath)
      ? JSON.parse(fs.readFileSync(legacy.result.metaPath, 'utf8'))
      : null

    const result = {
      titleViolationRejected: !titleViolation.ok && /FigureSpec/.test(titleViolation.error || ''),
      titleViolationNoOutcomeCreated: JSON.stringify(titleAfter) === JSON.stringify(titleBefore),
      selfContainedSourceViolationRejected: !sourceViolation.ok && /self-contained|FigureSpec/.test(sourceViolation.error || ''),
      sourceViolationNoOutcomeCreated: JSON.stringify(sourceAfter) === JSON.stringify(sourceBefore),
      renderOnlyComputationRejected: !renderOnlyViolation.ok && /render-only/.test(renderOnlyViolation.error || ''),
      renderOnlyViolationNoOutcomeCreated: JSON.stringify(renderOnlyAfter) === JSON.stringify(renderOnlyBefore),
      invalidSpecRejected: !invalidSpec.ok && /FigureSpec 无效/.test(invalidSpec.error || ''),
      invalidSpecNoOutcomeCreated: JSON.stringify(invalidSpecAfter) === JSON.stringify(invalidSpecBefore),
      fixedEffectEmitterSpoofRejected: !emitterSpoof.ok && /provenance marker|emitter/i.test(emitterSpoof.error || ''),
      fixedEffectEmitterSpoofNoOutcomeCreated: JSON.stringify(emitterSpoofAfter) === JSON.stringify(emitterSpoofBefore),
      validExplicitSpecExecuted: Boolean(valid.ok && valid.result?.outputPath && fs.existsSync(valid.result.outputPath)),
      validExplicitSpecPersisted: validMeta?.figureSpec?.kind === 'scatter'
        && validMeta?.figureSpec?.source === 'self-contained'
        && validMeta?.figureSpec?.titlePolicy === 'forbid',
      legacyDirectCallStillWorks: Boolean(legacy.ok && legacy.result?.outputPath && fs.existsSync(legacy.result.outputPath)),
      legacyCallGetsDerivedSpec: legacyMeta?.figureSpec?.kind === 'unknown'
        && legacyMeta?.figureSpec?.source === 'self-contained'
        && legacyMeta?.figureSpec?.titlePolicy === 'allow-explicit'
        && legacyMeta?.figureSpec?.evidence?.includes('executor-legacy-derived'),
      excerpts: {
        titleError: titleViolation.error || '',
        sourceError: sourceViolation.error || '',
        renderOnlyError: renderOnlyViolation.error || '',
        invalidSpecError: invalidSpec.error || '',
        emitterSpoofError: emitterSpoof.error || '',
        validOutput: valid.result?.outputPath || '',
        legacyOutput: legacy.result?.outputPath || '',
      },
    }
    result.passed = Object.entries(result)
      .filter(([key]) => key !== 'excerpts')
      .every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
