const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
const { scoreVisionComplexity } = require('../electron/vision-router.cjs')

function latestOutcome(root, suffix, filename) {
  const outcome = path.join(root, 'outcome')
  const matches = fs.readdirSync(outcome, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.endsWith(`_${suffix}`))
    .map((entry) => entry.name)
    .sort()
  if (!matches.length) throw new Error(`No outcome for ${suffix}`)
  return path.join(outcome, matches[matches.length - 1], filename)
}

async function measureSvg(page, filePath) {
  const svg = fs.readFileSync(filePath, 'utf8')
  await page.setContent(`<html><body style="margin:0">${svg}</body></html>`)
  return page.evaluate(() => {
    const svg = document.querySelector('svg')
    if (!svg) throw new Error('missing svg')
    const vb = svg.viewBox?.baseVal
    const width = vb?.width || svg.width?.baseVal?.value || svg.getBoundingClientRect().width || 1
    const height = vb?.height || svg.height?.baseVal?.value || svg.getBoundingClientRect().height || 1
    const minDim = Math.max(1, Math.min(width, height))
    const textNodes = Array.from(svg.querySelectorAll('text'))
    const measuredText = textNodes.map((node) => {
      const raw = Number.parseFloat(getComputedStyle(node).fontSize || node.getAttribute('font-size') || '0')
      let box = null
      try { box = node.getBBox() } catch {}
      return { node, raw, box, normalized: Number.isFinite(raw) && raw > 0 ? raw / minDim * 1000 : null }
    })
    const textSizes = measuredText.map((item) => item.normalized).filter((value) => value !== null).sort((a, b) => a - b)
    const medianRaw = measuredText.map((item) => item.raw).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b)
    const medianFont = medianRaw.length ? medianRaw[Math.floor(medianRaw.length / 2)] : 0
    const smallText = textSizes.filter((value) => value < 20).length
    const panelLabels = measuredText.filter(({ node, raw, box }) => {
      if (!/^[A-H]$/.test((node.textContent || '').trim()) || !box || !medianFont) return false
      const nearPanelEdge = box.x <= width * 0.22 || box.y <= height * 0.18
      return nearPanelEdge && raw >= medianFont * 1.15
    }).length
    const axesGroups = Array.from(svg.querySelectorAll('g[id^="axes_"]')).filter((group) => {
      try {
        const box = group.getBBox()
        return box.width * box.height > width * height * 0.02
      } catch {
        return false
      }
    })
    const clipRects = Array.from(svg.querySelectorAll('clipPath rect')).map((rect) => ({
      x: Number(rect.getAttribute('x') || 0),
      y: Number(rect.getAttribute('y') || 0),
      width: Number(rect.getAttribute('width') || 0),
      height: Number(rect.getAttribute('height') || 0),
    })).filter((box) => {
      const areaRatio = box.width * box.height / Math.max(1, width * height)
      return areaRatio >= 0.025 && areaRatio <= 0.62 && box.width >= width * 0.14 && box.height >= height * 0.12
    }).filter((box, index, all) => all.findIndex((other) => Math.abs(other.x - box.x) < 0.5 && Math.abs(other.y - box.y) < 0.5 && Math.abs(other.width - box.width) < 0.5 && Math.abs(other.height - box.height) < 0.5) === index)
    const leafClipRects = clipRects.filter((box, index, all) => !all.some((other, otherIndex) => {
      if (index === otherIndex) return false
      const boxArea = box.width * box.height
      const otherArea = other.width * other.height
      if (!(otherArea < boxArea * 0.86)) return false
      const left = Math.max(box.x, other.x)
      const top = Math.max(box.y, other.y)
      const right = Math.min(box.x + box.width, other.x + other.width)
      const bottom = Math.min(box.y + box.height, other.y + other.height)
      const overlap = Math.max(0, right - left) * Math.max(0, bottom - top)
      return overlap / Math.max(1, otherArea) >= 0.92
    }))
    const regionBoxes = axesGroups.length >= 2 ? axesGroups.map((group) => {
      const box = group.getBBox()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    }) : leafClipRects.length >= 2 && leafClipRects.length <= 10 ? leafClipRects : []
    const panelCandidateCount = regionBoxes.length || panelLabels
    return {
      sourceKind: 'svg',
      width,
      height,
      primitiveCount: svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,use,image').length,
      textCount: textNodes.length,
      minTextPer1000: textSizes[0] ?? null,
      medianTextPer1000: textSizes.length ? textSizes[Math.floor(textSizes.length / 2)] : null,
      smallTextFraction: textSizes.length ? smallText / textSizes.length : 0,
      panelCandidateCount,
      panelLabelCount: panelLabels,
      imageCount: svg.querySelectorAll('image').length,
      clipPathCount: svg.querySelectorAll('clipPath').length,
      pathCount: svg.querySelectorAll('path').length,
      useCount: svg.querySelectorAll('use').length,
      regionConfidence: axesGroups.length >= 2 ? 'high' : leafClipRects.length >= 2 && leafClipRects.length <= 10 ? 'medium' : panelLabels >= 2 ? 'medium' : 'low',
      regionBoxes: regionBoxes.map((box) => ({ x: Number(box.x.toFixed(2)), y: Number(box.y.toFixed(2)), width: Number(box.width.toFixed(2)), height: Number(box.height.toFixed(2)) })),
    }
  })
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const cases = [
    { id: 'event-study', path: path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg'), expected: 'simple' },
    { id: 'pie-donut', path: latestOutcome(root, 'py_pie_donut', 'py_pie_donut.svg'), expected: 'simple' },
    { id: 'violin-box', path: latestOutcome(root, 'py_violin_box', 'py_violin_box.svg'), expected: 'simple' },
    { id: 'forest', path: latestOutcome(root, 'r_forest', 'r_forest.svg'), expected: 'precise' },
    { id: 'survival', path: latestOutcome(root, 'r_survival', 'r_survival.svg'), expected: 'simple' },
    { id: 'facet', path: latestOutcome(root, 'r_facet', 'r_facet.svg'), expected: 'crop-or-precise' },
    { id: 'multipanel', path: latestOutcome(root, 'py_multipanel', 'py_multipanel.svg'), expected: 'crop-or-precise' },
    { id: 'patchwork', path: latestOutcome(root, 'r_patchwork_mixed', 'r_patchwork_mixed.svg'), expected: 'crop-or-precise' },
    { id: 'clustered-heatmap', path: latestOutcome(root, 'py_clustered_heatmap', 'py_clustered_heatmap.svg'), expected: 'crop-or-precise' },
    { id: 'genome-tracks', path: latestOutcome(root, 'py_genome_tracks', 'py_genome_tracks.svg'), expected: 'crop-or-precise' },
    { id: 'circos', path: latestOutcome(root, 'py_circos_like', 'py_circos_like.svg'), expected: 'crop-or-precise' },
    { id: 'microscopy', path: latestOutcome(root, 'py_microscopy', 'py_microscopy.svg'), expected: 'crop-or-precise' },
  ]

  const requestedIds = new Set(process.argv.slice(2))
  const selectedCases = requestedIds.size ? cases.filter((item) => requestedIds.has(item.id)) : cases
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
  const results = []
  try {
    for (const item of selectedCases) {
      const metrics = await measureSvg(page, item.path)
      const route = scoreVisionComplexity(metrics, { taskKind: 'review' })
      const acceptable = item.expected === 'simple'
        ? route.recommendedRoute === 'deepseek'
        : item.expected === 'precise'
          ? route.recommendedRoute === 'qwen'
          : route.recommendedRoute !== 'deepseek'
      results.push({ id: item.id, expected: item.expected, acceptable, route: route.recommendedRoute, risk: route.riskScore, metrics, reasons: route.reasons.slice(0, 4) })
    }
  } finally {
    await browser.close()
  }
  const passed = results.every((item) => item.acceptable)
  console.log(JSON.stringify({ passed, results }, null, 2))
  if (!passed) process.exitCode = 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
