const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const FIXTURE = path.join(ROOT, 'demo', 'output', 'v016-event-study-spec')

function writeAnalysis(name, rows) {
  const dir = path.join(FIXTURE, name)
  fs.mkdirSync(dir, { recursive: true })
  const csvPath = path.join(dir, 'analysis-table.csv')
  const textPath = path.join(dir, 'analysis-summary.txt')
  fs.writeFileSync(csvPath, ['term,estimate,ci_low,ci_high', ...rows].join('\n'), 'utf8')
  fs.writeFileSync(textPath, 'Synthetic event-study analysis artifact for FigureSpec postcondition test.\n', 'utf8')
  return [
    { name: 'analysis-table.csv', path: csvPath, extension: '.csv', size: fs.statSync(csvPath).size },
    { name: 'analysis-summary.txt', path: textPath, extension: '.txt', size: fs.statSync(textPath).size },
  ]
}

function spec() {
  return {
    version: 'vib-figure-spec/v0.1',
    kind: 'event-study',
    source: 'analysis-artifact',
    titlePolicy: 'forbid',
    requiredColumns: ['term', 'estimate', 'ci_low', 'ci_high'],
    uncertainty: { kind: 'confidence-interval', required: true },
    referenceLine: { axis: 'y', value: 0, required: true },
    referencePeriod: '-1',
    renderMode: 'render-only',
    evidence: ['event-study-postcondition-test'],
  }
}

function semantic() {
  return {
    version: 'vib-semantic-contract/v0.1',
    kind: 'event-study',
    confidence: 1,
    requiresData: true,
    dataShape: 'analysis-table',
    evidence: ['event-study-postcondition-test'],
  }
}

function code({ forceReferenceLabel = true, hideTicks = false } = {}) {
  return `import os\nimport pandas as pd\nimport numpy as np\nimport matplotlib as mpl\nmpl.rcParams['svg.fonttype'] = 'none'\nimport matplotlib.pyplot as plt\n\ndf = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])\nrequired = ['term','estimate','ci_low','ci_high']\nperiods = df['term'].astype(str).str.replace('event_time:', '', regex=False).astype(float).to_numpy()\nest = df['estimate'].astype(float).to_numpy()\nlo = df['ci_low'].astype(float).to_numpy()\nhi = df['ci_high'].astype(float).to_numpy()\nfig, ax = plt.subplots(figsize=(6.5, 4))\nax.errorbar(periods, est, yerr=[est-lo, hi-est], fmt='o-', capsize=3)\nax.axhline(y=0, color='0.5', linestyle='--', linewidth=1)\n${hideTicks ? "ax.set_xticks([])" : forceReferenceLabel ? "ax.set_xticks(periods); ax.set_xticklabels([str(int(v)) if float(v).is_integer() else str(v) for v in periods])" : ''}\nax.set_xlabel('Event time')\nax.set_ylabel('Estimate')\nfig.tight_layout()\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\nplt.close(fig)\n`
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
  fs.mkdirSync(FIXTURE, { recursive: true })
  const complete = writeAnalysis('complete', [
    'event_time:-3,-0.18,-0.35,-0.01',
    'event_time:-2,-0.08,-0.22,0.06',
    'event_time:-1,0,0,0',
    'event_time:0,0.16,0.03,0.29',
    'event_time:1,0.31,0.15,0.47',
    'event_time:2,0.42,0.23,0.61',
  ])
  const missingReference = writeAnalysis('missing-reference', [
    'event_time:-3,-0.18,-0.35,-0.01',
    'event_time:-2,-0.08,-0.22,0.06',
    'event_time:0,0.16,0.03,0.29',
    'event_time:1,0.31,0.15,0.47',
  ])

  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')

    const valid = await attempt(page, {
      backend: 'python',
      filename: 'event_study_postcondition_valid.svg',
      code: code(),
      figureSpec: spec(),
      semanticContract: semantic(),
      analysisArtifacts: complete,
    })
    const validMeta = valid.ok && valid.result?.metaPath && fs.existsSync(valid.result.metaPath)
      ? JSON.parse(fs.readFileSync(valid.result.metaPath, 'utf8'))
      : null
    const validSvg = valid.ok && valid.result?.outputPath && fs.existsSync(valid.result.outputPath)
      ? fs.readFileSync(valid.result.outputPath, 'utf8')
      : ''

    const missingArtifactReference = await attempt(page, {
      backend: 'python',
      filename: 'event_study_missing_reference.svg',
      code: `import os\nimport pandas as pd\nimport numpy as np\nimport matplotlib as mpl\nmpl.rcParams['svg.fonttype'] = 'none'\nimport matplotlib.pyplot as plt\ndf = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])\nrequired = ['term','estimate','ci_low','ci_high']\nperiods = df['term'].astype(str).str.replace('event_time:', '', regex=False).astype(float).tolist()\nest = df['estimate'].astype(float).tolist()\nlo = df['ci_low'].astype(float).tolist()\nhi = df['ci_high'].astype(float).tolist()\n# Deliberately inject a visual -1 baseline that does not exist in the upstream artifact.\nperiods.insert(2, -1.0); est.insert(2, 0.0); lo.insert(2, 0.0); hi.insert(2, 0.0)\nperiods = np.array(periods); est = np.array(est); lo = np.array(lo); hi = np.array(hi)\nfig, ax = plt.subplots()\nax.errorbar(periods, est, yerr=[est-lo, hi-est], fmt='o-', capsize=3)\nax.axhline(0, color='0.5', linestyle='--')\nax.set_xticks(periods); ax.set_xticklabels([str(int(v)) for v in periods])\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\nplt.close(fig)\n`,
      figureSpec: spec(),
      semanticContract: semantic(),
      analysisArtifacts: missingReference,
    })

    const hiddenRenderedReference = await attempt(page, {
      backend: 'python',
      filename: 'event_study_hidden_reference.svg',
      code: code({ hideTicks: true }),
      figureSpec: spec(),
      semanticContract: semantic(),
      analysisArtifacts: complete,
    })

    const missingOutputMatch = String(missingArtifactReference.error || '').match(/FigureSpec 运行后验收失败/)
    const hiddenOutputMatch = String(hiddenRenderedReference.error || '').match(/FigureSpec 运行后验收失败/)

    const result = {
      validEventStudyExecuted: Boolean(valid.ok && valid.result?.outputPath && fs.existsSync(valid.result.outputPath)),
      validSemanticPersisted: validMeta?.semanticContract?.kind === 'event-study',
      validFigureSpecPersisted: validMeta?.figureSpec?.kind === 'event-study'
        && validMeta?.figureSpec?.referencePeriod === '-1'
        && validMeta?.figureSpec?.source === 'analysis-artifact',
      executionVerificationPersisted: validMeta?.executionVerification?.status === 'passed'
        && validMeta?.executionVerification?.checks?.runtimePostconditions === true
        && validMeta?.artifactGraph?.verification?.status === 'passed'
        && validMeta?.artifactGraph?.verification?.inputFacts?.analysisTableColumns?.includes('term'),
      referencePeriodRenderedInSvg: /(?:>|\s)[−-]1(?:<|\s)/.test(validSvg),
      missingReferenceArtifactRejected: !missingArtifactReference.ok
        && Boolean(missingOutputMatch)
        && /未在 analysis artifact/.test(missingArtifactReference.error || ''),
      hiddenReferenceLabelRejected: !hiddenRenderedReference.ok
        && Boolean(hiddenOutputMatch)
        && /未在最终 SVG 文本中呈现/.test(hiddenRenderedReference.error || ''),
      rejectedSvgRemoved: !fs.existsSync(path.join(ROOT, 'outcome', path.basename(path.dirname(missingArtifactReference.result?.outputPath || '')), 'event_study_missing_reference.svg'))
        && !fs.existsSync(path.join(ROOT, 'outcome', path.basename(path.dirname(hiddenRenderedReference.result?.outputPath || '')), 'event_study_hidden_reference.svg')),
      excerpts: {
        validOutput: valid.result?.outputPath || '',
        missingReferenceError: missingArtifactReference.error || '',
        hiddenReferenceError: hiddenRenderedReference.error || '',
      },
    }
    // Rejected calls do not return outputPath, so verify there is no successful SVG with the requested exact stem among latest outcome folders.
    const candidates = fs.readdirSync(path.join(ROOT, 'outcome'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(ROOT, 'outcome', entry.name))
    result.rejectedSvgRemoved = !candidates.some((dir) => fs.existsSync(path.join(dir, 'event_study_missing_reference.svg')))
      && !candidates.some((dir) => fs.existsSync(path.join(dir, 'event_study_hidden_reference.svg')))
    result.passed = Object.entries(result).filter(([key]) => !['excerpts'].includes(key)).every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
