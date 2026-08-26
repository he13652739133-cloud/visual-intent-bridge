const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function parseJson(raw) {
  const text = String(raw || '').trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let candidate = fenced?.[1]?.trim() || text
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
  return JSON.parse(candidate)
}

const CASES = [
  {
    id: 'sankey',
    filePath: 'outcome/2026-08-23_09-59-36-061_py_plotly_sankey/py_plotly_sankey.svg',
    prompt: '只观察图中可见事实，返回JSON：{"chartType":"","title":"","nodeCount":0,"labels":[],"flowDirection":""}。nodeCount请尽量按实际节点框/标签计数；labels列出能读出的节点标签，尤其首尾编号。不要猜图片外信息。',
    score(data) {
      const text = JSON.stringify(data).toLowerCase()
      const checks = {
        sankey: /sankey|桑基/.test(text),
        title: /plotly sankey stress/i.test(JSON.stringify(data)),
        nodeCount: Number(data.nodeCount) === 28,
        n0: (data.labels || []).some((x) => String(x).toLowerCase() === 'n0'),
        n27: (data.labels || []).some((x) => String(x).toLowerCase() === 'n27'),
        flow: /left|right|左|右|水平/.test(String(data.flowDirection || '').toLowerCase()),
      }
      return { checks, score: Object.values(checks).filter(Boolean).length, total: 6 }
    },
  },
  {
    id: 'sunburst',
    filePath: 'outcome/2026-08-23_09-59-43-949_py_plotly_sunburst/py_plotly_sunburst.svg',
    prompt: '只观察图中可见事实，返回JSON：{"chartType":"","title":"","rootLabel":"","firstLevelCount":0,"childrenPerGroup":0,"labels":[]}。请尽量读取层级标签并据图计数，不要猜图片外信息。',
    score(data) {
      const text = JSON.stringify(data).toLowerCase()
      const labels = (data.labels || []).map((x) => String(x).toLowerCase())
      const checks = {
        sunburst: /sunburst|旭日|环形层级/.test(text),
        title: /plotly sunburst stress/i.test(JSON.stringify(data)),
        root: String(data.rootLabel || '').toLowerCase() === 'root' || labels.includes('root'),
        firstLevel: Number(data.firstLevelCount) === 8,
        children: Number(data.childrenPerGroup) === 5,
        g00: labels.includes('g0-0'),
        g74: labels.includes('g7-4'),
      }
      return { checks, score: Object.values(checks).filter(Boolean).length, total: 7 }
    },
  },
  {
    id: 'microscopy',
    filePath: 'outcome/2026-08-23_10-00-58-405_py_microscopy/py_microscopy.svg',
    prompt: '只观察图中可见事实，返回JSON：{"chartType":"","title":"","visibleText":[],"hasRoiRectangle":false,"hasHorizontalScaleBarLikeLine":false,"dominantSignalColor":"","signalLocation":""}。不要推断真实实验，只描述视觉。',
    score(data) {
      const text = JSON.stringify(data).toLowerCase()
      const visible = (data.visibleText || []).map((x) => String(x).toLowerCase())
      const checks = {
        microscopy: /micro|显微|image|图像/.test(text),
        title: /python microscopy annotation/i.test(JSON.stringify(data)),
        roiText: visible.includes('roi') || /\broi\b/.test(text),
        roiRect: data.hasRoiRectangle === true,
        bar: data.hasHorizontalScaleBarLikeLine === true,
        green: /green|绿色|绿/.test(String(data.dominantSignalColor || '').toLowerCase()),
        center: /center|central|中央|中心/.test(String(data.signalLocation || '').toLowerCase()),
      }
      return { checks, score: Object.values(checks).filter(Boolean).length, total: 7 }
    },
  },
  {
    id: 'clustered-heatmap',
    filePath: 'outcome/2026-08-23_09-59-27-135_py_clustered_heatmap/py_clustered_heatmap.svg',
    prompt: '只观察图中可见事实，返回JSON：{"chartType":"","title":"","hasHeatmap":false,"hasRowDendrogram":false,"hasColumnDendrogram":false,"hasColorbar":false,"visibleAxisLabels":[]}。不要猜未显示的行列名称。',
    score(data) {
      const text = JSON.stringify(data).toLowerCase()
      const labels = (data.visibleAxisLabels || []).map((x) => String(x).toLowerCase())
      const checks = {
        clustered: /cluster|聚类|heatmap|热图/.test(text),
        title: /seaborn clustered heatmap/i.test(JSON.stringify(data)),
        heatmap: data.hasHeatmap === true,
        rowTree: data.hasRowDendrogram === true,
        colTree: data.hasColumnDendrogram === true,
        colorbar: data.hasColorbar === true,
        samples: labels.some((x) => x.includes('samples')),
        features: labels.some((x) => x.includes('features')),
      }
      return { checks, score: Object.values(checks).filter(Boolean).length, total: 8 }
    },
  },
]

async function main() {
  const root = path.resolve(__dirname, '..')
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.visionStatus())
    if (!status.deepseekVisionConfigured || !status.qwenConfigured) throw new Error('DeepSeek Vision and Qwen must both be configured for this calibration')
    const results = []
    for (const fixture of CASES) {
      const absolutePath = path.join(root, fixture.filePath)
      const variants = fixture.id === 'clustered-heatmap'
        ? [
            { label: 'deepseek-single', provider: 'deepseek' },
            { label: 'qwen-single', provider: 'qwen' },
            { label: 'auto', provider: 'auto' },
          ]
        : [
            { label: 'deepseek-single', provider: 'deepseek' },
            { label: 'qwen-single', provider: 'qwen' },
          ]
      for (const variant of variants) {
        const response = await page.evaluate(({ filePath, provider, prompt }) => window.vib.inspectReferenceImage({ filePath, provider, taskKind: 'review', prompt }), { filePath: absolutePath, provider: variant.provider, prompt: fixture.prompt })
        let data = null
        let parseError = null
        try { data = parseJson(response.observation) } catch (error) { parseError = String(error) }
        const scored = data ? fixture.score(data) : { score: 0, total: 1, checks: {} }
        const row = { id: fixture.id, variant: variant.label, provider: response.provider, model: response.model, elapsedMs: response.elapsedMs, usage: response.usage, route: response.route, data, parseError, scored }
        results.push(row)
        console.log(fixture.id, variant.label, `${scored.score}/${scored.total}`, `${response.elapsedMs}ms`, response.route?.strategy || '')
      }
    }
    const byCase = Object.fromEntries(CASES.map((fixture) => [fixture.id, results.filter((row) => row.id === fixture.id).map((row) => ({ variant: row.variant, score: row.scored.score, total: row.scored.total, elapsedMs: row.elapsedMs, provider: row.provider, strategy: row.route?.strategy }))]))
    const passed = results.every((row) => !row.parseError) && results.length === 9
    console.log(JSON.stringify({ passed, status, byCase, results }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
