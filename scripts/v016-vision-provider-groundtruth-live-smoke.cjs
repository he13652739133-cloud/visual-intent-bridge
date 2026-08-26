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

function parseJson(raw) {
  const text = String(raw || '').trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let candidate = fenced?.[1]?.trim() || text
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
  return JSON.parse(candidate)
}

function hasText(value, expected) {
  return String(value || '').toLowerCase().includes(String(expected).toLowerCase())
}

function arrayHas(values, expected) {
  return Array.isArray(values) && values.some((value) => hasText(value, expected))
}

function scoreCase(id, data) {
  const checks = {}
  if (id === 'event-study') {
    checks.type = /event|事件|系数|coefficient|line|折线/i.test(String(data.chartType || ''))
    checks.xReference = Number(data.xReference) === -1
    checks.yZero = data.yZero === true || Number(data.yZero) === 0
    checks.darkRed = /dark.?red|maroon|8b0000|深红/i.test(`${data.seriesColor || ''}`)
    checks.blueTicks = /blue|3b64a5|蓝/i.test(`${data.tickColor || ''}`)
    checks.ciCaps = /cap|端帽|横/i.test(`${data.ciStyle || ''}`)
    checks.xRange = /-5/.test(`${data.xRange || ''}`) && /5/.test(`${data.xRange || ''}`)
    checks.noTitle = data.hasTitle === false
  } else if (id === 'genome-tracks') {
    checks.trackCount = Number(data.trackCount) === 5
    checks.track1 = arrayHas(data.trackLabels, 'Track 1')
    checks.track5 = arrayHas(data.trackLabels, 'Track 5')
    checks.title = hasText(data.title, 'Genome track stress')
    checks.xLabel = hasText(data.xLabel, 'Genomic coordinate')
    checks.trackStructure = /track|rectangle|block|vertical|mark|矩形|竖/i.test(`${data.structure || ''}`)
  } else if (id === 'forest') {
    checks.termCount = Number(data.termCount) === 36
    checks.title = hasText(data.title, 'R forest plot')
    checks.xLabel = hasText(data.xLabel, 'Estimate')
    checks.zeroLine = data.hasZeroLine === true
    checks.horizontalCI = /horizontal|横|errorbarh/i.test(`${data.ciOrientation || ''}`)
    checks.term1 = arrayHas(data.visibleTerms, 'Term 1')
    checks.term36 = arrayHas(data.visibleTerms, 'Term 36')
  } else if (id === 'circos') {
    checks.sectorCount = Number(data.sectorCount) === 12
    checks.c1 = arrayHas(data.sectorLabels, 'C1')
    checks.c12 = arrayHas(data.sectorLabels, 'C12')
    checks.title = hasText(data.title, 'Circos-like chord structure')
    checks.chords = /chord|curve|link|弦|连线/i.test(`${data.centerStructure || ''}`)
  } else if (id === 'multipanel') {
    checks.panelCount = Number(data.panelCount) === 6
    checks.layout = /2\s*[x×]\s*3|2.*3|two.*three|两.*三/i.test(`${data.layout || ''}`)
    for (const title of ['Line', 'Scatter', 'Histogram', 'Heatmap', 'Error bars', 'Bars']) checks[`title:${title}`] = arrayHas(data.panelTitles, title)
  } else if (id === 'phylogeny') {
    checks.leafCount = Number(data.leafCount) === 64
    checks.s1 = arrayHas(data.visibleLeafLabels, 'S1')
    checks.s64 = arrayHas(data.visibleLeafLabels, 'S64')
    checks.title = hasText(data.title, 'Phylogenetic tree stress')
    checks.xLabel = hasText(data.xLabel, 'Tree depth')
    checks.tree = /tree|branch|dendro|cladogram|phylogen|树|分支|支序/i.test(`${data.structure || ''}`)
  }
  const values = Object.values(checks)
  return { checks, score: values.filter(Boolean).length, total: values.length }
}

const CASE_PROMPTS = {
  'event-study': '只看图，返回合法JSON，不要Markdown：{"chartType":"","hasTitle":true,"xRange":"","xReference":null,"yZero":false,"seriesColor":"","tickColor":"","ciStyle":""}。颜色和结构只写实际看到的；xReference 指垂直参考线位置。',
  'genome-tracks': '这是科研图识别测试。只返回合法JSON，不要Markdown：{"trackCount":null,"trackLabels":[],"title":"","xLabel":"","structure":""}。trackCount只数主要横向轨道；尽量逐字读取每条轨道左侧标签。',
  forest: '这是科研图小字识别测试。只返回合法JSON，不要Markdown：{"termCount":null,"visibleTerms":[],"title":"","xLabel":"","hasZeroLine":false,"ciOrientation":""}。termCount只数左侧Term数据行，不把标题/坐标文字算进去；visibleTerms尽量列出能读清的Term标签。',
  circos: '只返回合法JSON，不要Markdown：{"sectorCount":null,"sectorLabels":[],"title":"","centerStructure":""}。sectorCount只数外环独立扇区，逐字读取外环标签。',
  multipanel: '只返回合法JSON，不要Markdown：{"panelCount":null,"layout":"","panelTitles":[]}。panelCount只数主要绘图面板，layout写行列结构，panelTitles按从左到右、从上到下读取。',
  phylogeny: '这是小字密集树图识别测试。只返回合法JSON，不要Markdown：{"leafCount":null,"visibleLeafLabels":[],"title":"","xLabel":"","structure":""}。leafCount只数末端叶标签，visibleLeafLabels尽量列出能逐字读清的标签，尤其首尾标签。',
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const cases = [
    { id: 'event-study', filePath: path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg') },
    { id: 'genome-tracks', filePath: latestOutcome(root, 'py_genome_tracks', 'py_genome_tracks.svg') },
    { id: 'forest', filePath: latestOutcome(root, 'r_forest', 'r_forest.svg') },
    { id: 'circos', filePath: latestOutcome(root, 'py_circos_like', 'py_circos_like.svg') },
    { id: 'multipanel', filePath: latestOutcome(root, 'py_multipanel', 'py_multipanel.svg') },
    { id: 'phylogeny', filePath: latestOutcome(root, 'py_phylogeny', 'py_phylogeny.svg') },
  ]
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.visionStatus())
    const providers = []
    if (status.deepseekVisionConfigured) providers.push('deepseek')
    if (status.qwenConfigured) providers.push('qwen')
    if (!providers.length) throw new Error('No live visual provider configured')
    const results = []
    for (const item of cases) {
      for (const provider of providers) {
        const response = await page.evaluate(({ filePath, provider, prompt }) => window.vib.inspectReferenceImage({ filePath, provider, taskKind: 'review', prompt }), { filePath: item.filePath, provider, prompt: CASE_PROMPTS[item.id] })
        let data = null
        let parseError = null
        try { data = parseJson(response.observation) } catch (error) { parseError = String(error) }
        const scored = data ? scoreCase(item.id, data) : { checks: {}, score: 0, total: 1 }
        results.push({ id: item.id, provider, model: response.model, elapsedMs: response.elapsedMs, usage: response.usage, route: response.route, data, parseError, ...scored })
        console.log(item.id, provider, `${scored.score}/${scored.total}`, `${response.elapsedMs}ms`)
      }
    }
    const summary = providers.map((provider) => {
      const rows = results.filter((row) => row.provider === provider)
      return { provider, score: rows.reduce((sum, row) => sum + row.score, 0), total: rows.reduce((sum, row) => sum + row.total, 0), averageMs: Math.round(rows.reduce((sum, row) => sum + row.elapsedMs, 0) / Math.max(1, rows.length)) }
    })
    const passed = results.every((row) => !row.parseError)
    console.log(JSON.stringify({ passed, status: { deepseekVisionConfigured: status.deepseekVisionConfigured, qwenConfigured: status.qwenConfigured }, summary, results }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
