const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const CASES = [
  'py_dense_scatter','py_pcolormesh','py_heatmap_image','py_violin_box','py_pie_donut','py_contour_quiver','py_networkx','py_microscopy','py_multipanel',
  'r_dense_scatter','r_heatmap','r_violin_box','r_forest','r_facet','r_survival','r_sf_grid','r_polar',
  'py_circos_like','py_genome_tracks','py_phylogeny','py_clustered_heatmap','py_upset_like','py_plotly_sankey','py_plotly_sunburst','r_igraph_network','r_ggraph_network','r_patchwork_mixed',
]

function latestOutcome(root, caseName) {
  const outcome = path.join(root, 'outcome')
  const dirs = fs.readdirSync(outcome, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.endsWith(`_${caseName}`))
    .map((entry) => entry.name)
    .sort()
    .reverse()
  for (const dir of dirs) {
    const full = path.join(outcome, dir)
    const svg = fs.readdirSync(full).find((name) => name.toLowerCase().endsWith('.svg'))
    if (svg) return path.join(full, svg)
  }
  return null
}

function compact(result) {
  return {
    route: result.recommendedRoute,
    risk: result.riskScore,
    source: result.metrics.sourceKind,
    primitives: result.metrics.primitiveCount,
    texts: result.metrics.textCount,
    minText: result.metrics.minTextPer1000 == null ? null : Number(result.metrics.minTextPer1000.toFixed(1)),
    smallText: result.metrics.smallTextFraction == null ? null : Number(result.metrics.smallTextFraction.toFixed(2)),
    panels: result.metrics.panelCandidateCount,
    regionConfidence: result.metrics.regionConfidence,
    images: result.metrics.imageCount,
    reasons: result.reasons.map((item) => item.code),
  }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const fixtures = CASES.map((id) => ({ id, filePath: latestOutcome(root, id) }))
  const missing = fixtures.filter((item) => !item.filePath)
  if (missing.length) throw new Error(`Missing latest outcome for: ${missing.map((item) => item.id).join(', ')}`)

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const results = []
    for (const fixture of fixtures) {
      const row = { id: fixture.id, filePath: fixture.filePath }
      for (const taskKind of ['style','same-type','review']) {
        const result = await page.evaluate(({ filePath, taskKind }) => window.vib.analyzeVisionInput({ filePath, taskKind }), { filePath: fixture.filePath, taskKind })
        row[taskKind] = compact(result)
      }
      results.push(row)
      console.log(fixture.id, `style=${row.style.route}/${row.style.risk}`, `same=${row['same-type'].route}/${row['same-type'].risk}`, `review=${row.review.route}/${row.review.risk}`)
    }

    const summary = {}
    for (const taskKind of ['style','same-type','review']) {
      summary[taskKind] = results.reduce((acc, row) => {
        const route = row[taskKind].route
        acc[route] = (acc[route] || 0) + 1
        return acc
      }, {})
    }
    const qwenCases = results.filter((row) => row.review.route === 'qwen').map((row) => ({ id: row.id, review: row.review }))
    const cropCases = results.filter((row) => row.review.route === 'deepseek-crops').map((row) => ({ id: row.id, review: row.review }))
    const nearBoundary = results.filter((row) => row.review.risk >= 48 && row.review.risk < 72).map((row) => ({ id: row.id, review: row.review }))
    const passed = results.length === CASES.length && qwenCases.some((row) => row.id === 'py_phylogeny') && cropCases.some((row) => row.id === 'py_multipanel') && cropCases.some((row) => row.id === 'r_facet')
    console.log(JSON.stringify({ passed, count: results.length, summary, qwenCases, cropCases, nearBoundary, results }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
