const path = require('node:path')
const { _electron: electron } = require('playwright')

function values(entries) {
  return (entries || []).map((item) => ({ value: String(item.value || ''), count: Number(item.count) || 0 }))
}

function near(entry, expected, tolerance = 0.03) {
  const n = Number.parseFloat(String(entry?.value || ''))
  return Number.isFinite(n) && Math.abs(n - expected) <= tolerance
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const referencePath = path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const analysis = await page.evaluate((filePath) => window.vib.analyzeVisionInput({ filePath, taskKind: 'style' }), referencePath)
    const facts = analysis.metrics?.deterministicStyleFacts || {}
    const circleRadii = values(facts.circleRadii)
    const circleRadiiPer1000 = values(facts.circleRadiiPer1000)
    const horizontal = values(facts.horizontalSegmentLengths)
    const horizontalPer1000 = values(facts.horizontalSegmentLengthsPer1000)
    const checks = {
      circleRadius: circleRadii.some((entry) => near(entry, 3.19) && entry.count >= 10),
      normalizedCircleRadius: circleRadiiPer1000.some((entry) => near(entry, 8.86, 0.08) && entry.count >= 10),
      shortHorizontalCapLikeGeometry: horizontal.some((entry) => (near(entry, 6.78, 0.04) || near(entry, 6.79, 0.04)) && entry.count >= 10),
      normalizedHorizontalGeometry: horizontalPer1000.some((entry) => near(entry, 18.83, 0.15) && entry.count >= 10),
      marginsIntentionallyNotFaked: facts.contentBounds === null && facts.outerWhitespace === null,
    }
    const passed = Object.values(checks).every(Boolean)
    console.log(JSON.stringify({ passed, checks, facts: { circleRadii, circleRadiiPer1000, horizontalSegmentLengths: horizontal, horizontalSegmentLengthsPer1000: horizontalPer1000, verticalSegmentLengths: facts.verticalSegmentLengths, contentBounds: facts.contentBounds, outerWhitespace: facts.outerWhitespace } }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
