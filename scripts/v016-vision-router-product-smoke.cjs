const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function latestOutcome(root, suffix, filename) {
  const outcome = path.join(root, 'outcome')
  const matches = fs.readdirSync(outcome, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.endsWith(`_${suffix}`))
    .map((entry) => entry.name)
    .sort()
  if (!matches.length) throw new Error(`No outcome for ${suffix}`)
  return path.join(outcome, matches[matches.length - 1], filename)
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const cases = [
    { id: 'event-study', filePath: path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg'), expected: 'deepseek', regions: 0 },
    { id: 'forest', filePath: latestOutcome(root, 'r_forest', 'r_forest.svg'), expected: 'deepseek', regions: 0 },
    { id: 'facet', filePath: latestOutcome(root, 'r_facet', 'r_facet.svg'), expected: 'deepseek-crops', regions: 4 },
    { id: 'multipanel', filePath: latestOutcome(root, 'py_multipanel', 'py_multipanel.svg'), expected: 'deepseek-crops', regions: 6 },
    { id: 'patchwork', filePath: latestOutcome(root, 'r_patchwork_mixed', 'r_patchwork_mixed.svg'), expected: 'deepseek-crops', regions: 4 },
    { id: 'circos', filePath: latestOutcome(root, 'py_circos_like', 'py_circos_like.svg'), expected: 'deepseek', regions: 0 },
    { id: 'phylogeny', filePath: latestOutcome(root, 'py_phylogeny', 'py_phylogeny.svg'), expected: 'qwen', regions: 0 },
    { id: 'dense-labeled-clustermap', filePath: latestOutcome(root, 'dense_labeled_clustermap', 'dense_labeled_clustermap.svg'), expected: 'deepseek-crops', regions: 3 },
    { id: 'microscopy', filePath: latestOutcome(root, 'py_microscopy', 'py_microscopy.svg'), expected: 'qwen', regions: 0 },
    { id: 'logo-raster', filePath: path.join(root, 'logo.jpg'), expected: 'qwen', regions: 0 },
    { id: 'complex-raster-reference', filePath: path.join(root, 'demo', 'output', 'v016-complex-biology-python-live', 'pmc-single-cell-reference.jpg'), expected: 'qwen', regions: 0 },
  ]

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.visionStatus())
    const deterministic = []
    for (const item of cases) {
      const analysis = await page.evaluate(({ filePath }) => window.vib.analyzeVisionInput({ filePath, taskKind: 'review' }), { filePath: item.filePath })
      const ok = analysis.recommendedRoute === item.expected && (item.regions === 0 || (analysis.metrics.regions || []).length === item.regions)
      deterministic.push({ id: item.id, taskKind: 'review', expected: item.expected, actual: analysis.recommendedRoute, riskScore: analysis.riskScore, regionConfidence: analysis.metrics.regionConfidence, regionCount: (analysis.metrics.regions || []).length, nativeTextComplete: Boolean(analysis.metrics.nativeTextComplete), reasons: analysis.reasons.slice(0, 3), ok })
    }
    const complexRaster = cases.find((item) => item.id === 'complex-raster-reference')
    for (const [taskKind, expected] of [['same-type', 'qwen'], ['style', 'deepseek']]) {
      const analysis = await page.evaluate(({ filePath, taskKind }) => window.vib.analyzeVisionInput({ filePath, taskKind }), { filePath: complexRaster.filePath, taskKind })
      const ok = analysis.recommendedRoute === expected && analysis.metrics.regionConfidence !== 'high'
      deterministic.push({ id: 'complex-raster-reference', taskKind, expected, actual: analysis.recommendedRoute, riskScore: analysis.riskScore, regionConfidence: analysis.metrics.regionConfidence, regionCount: (analysis.metrics.regions || []).length, reasons: analysis.reasons.slice(0, 4), ok })
    }

    const live = []
    const skipLive = process.argv.includes('--no-live')
    if (!skipLive && status.deepseekVisionConfigured) {
      const event = cases.find((item) => item.id === 'event-study')
      const result = await page.evaluate(({ filePath }) => window.vib.inspectReferenceImage({ filePath, taskKind: 'review', prompt: '连接与自动路由测试：只用一句话说明这是一张什么类型的科研图。' }), { filePath: event.filePath })
      live.push({ id: 'event-study-auto', provider: result.provider, strategy: result.route?.strategy, riskScore: result.route?.riskScore, elapsedMs: result.elapsedMs, ok: result.provider === 'deepseek' && result.route?.strategy === 'single' })
    }
    if (!skipLive && status.qwenConfigured) {
      const phylogeny = cases.find((item) => item.id === 'phylogeny')
      const result = await page.evaluate(({ filePath }) => window.vib.inspectReferenceImage({ filePath, taskKind: 'review', prompt: '连接与自动路由测试：只用一句话说明这是一张什么类型的科研图。' }), { filePath: phylogeny.filePath })
      live.push({ id: 'phylogeny-auto', provider: result.provider, strategy: result.route?.strategy, riskScore: result.route?.riskScore, elapsedMs: result.elapsedMs, ok: result.provider === 'qwen' && result.route?.strategy === 'single' })
    }
    if (!skipLive && status.deepseekVisionConfigured) {
      const facet = cases.find((item) => item.id === 'facet')
      const result = await page.evaluate(({ filePath }) => window.vib.inspectReferenceImage({ filePath, taskKind: 'review', prompt: '连接与自动裁切测试：说明整图有几个主要面板，以及局部图是否帮助看清面板内部。' }), { filePath: facet.filePath })
      live.push({ id: 'facet-auto-crops', provider: result.provider, strategy: result.route?.strategy, regionCount: result.route?.regionCount, riskScore: result.route?.riskScore, elapsedMs: result.elapsedMs, ok: result.provider === 'deepseek' && result.route?.strategy === 'overview+crops' && result.route?.regionCount === 4 })
    }

    const passed = deterministic.every((item) => item.ok) && live.every((item) => item.ok)
    console.log(JSON.stringify({ passed, status: { provider: status.provider, model: status.model, deepseekVisionConfigured: status.deepseekVisionConfigured, qwenConfigured: status.qwenConfigured }, deterministic, live }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
