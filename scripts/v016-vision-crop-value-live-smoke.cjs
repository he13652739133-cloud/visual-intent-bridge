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

const CODE = `import matplotlib as mpl
mpl.rcParams['svg.fonttype'] = 'none'
import os, numpy as np, seaborn as sns, matplotlib.pyplot as plt
rng=np.random.default_rng(2301)
rows=[f'Gene_{i:02d}' for i in range(1,33)]
cols=[f'Sample_{i:02d}' for i in range(1,19)]
z=rng.normal(size=(len(rows),len(cols)))
g=sns.clustermap(z,figsize=(8,7),xticklabels=cols,yticklabels=rows,cmap='vlag',dendrogram_ratio=(.13,.13),cbar_pos=(.02,.82,.03,.15))
g.ax_heatmap.tick_params(axis='x',labelsize=5,rotation=90)
g.ax_heatmap.tick_params(axis='y',labelsize=5)
g.ax_heatmap.set_xlabel('Samples')
g.ax_heatmap.set_ylabel('Genes')
g.fig.suptitle('Dense labeled clustered heatmap',y=.995,fontsize=11)
g.fig.savefig(os.environ['VIB_OUTPUT_PATH'])`

const PROMPT = '只观察实际可见内容，返回JSON：{"title":"","rowLabelCount":0,"columnLabelCount":0,"rowLabels":[],"columnLabels":[],"hasRowDendrogram":false,"hasColumnDendrogram":false,"hasColorbar":false}。请尽量逐字读取小标签。rowLabels和columnLabels尽可能列全；不要根据编号规律补全看不清的标签。'

function score(data) {
  const rows = (data.rowLabels || []).map(String)
  const cols = (data.columnLabels || []).map(String)
  const checks = {
    title: /Dense labeled clustered heatmap/i.test(String(data.title || '')),
    rowCount: Number(data.rowLabelCount) === 32,
    colCount: Number(data.columnLabelCount) === 18,
    rowFirst: rows.includes('Gene_01'),
    rowLast: rows.includes('Gene_32'),
    colFirst: cols.includes('Sample_01'),
    colLast: cols.includes('Sample_18'),
    rowCoverage: new Set(rows.filter((x) => /^Gene_\d{2}$/.test(x))).size >= 28,
    colCoverage: new Set(cols.filter((x) => /^Sample_\d{2}$/.test(x))).size >= 16,
    rowTree: data.hasRowDendrogram === true,
    colTree: data.hasColumnDendrogram === true,
    colorbar: data.hasColorbar === true,
  }
  return { checks, score: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length, rowRead: new Set(rows).size, colRead: new Set(cols).size }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const run = await page.evaluate((code) => window.vib.runGeneratedFigure({ backend: 'python', filename: 'dense_labeled_clustermap.svg', title: 'dense labeled clustermap vision crop calibration', code }), CODE)
    if (run.code !== 0) throw new Error(run.stderr || run.stdout || 'generation failed')
    const analysis = await page.evaluate((filePath) => window.vib.analyzeVisionInput({ filePath, taskKind: 'review' }), run.outputPath)
    const variants = [
      { label: 'deepseek-single', provider: 'deepseek', strategy: 'single' },
      { label: 'deepseek-crops', provider: 'deepseek', strategy: 'overview+crops' },
      { label: 'auto', provider: 'auto', strategy: 'single' },
      { label: 'qwen-single', provider: 'qwen', strategy: 'single' },
    ]
    const results = []
    for (const variant of variants) {
      const response = await page.evaluate(({ filePath, provider, strategy }) => window.vib.inspectReferenceImage({ filePath, provider, strategy, taskKind: 'review', prompt: `只观察实际可见内容，返回JSON：{\"title\":\"\",\"rowLabelCount\":0,\"columnLabelCount\":0,\"rowLabels\":[],\"columnLabels\":[],\"hasRowDendrogram\":false,\"hasColumnDendrogram\":false,\"hasColorbar\":false}。请尽量逐字读取小标签。rowLabels和columnLabels尽可能列全；不要根据编号规律补全看不清的标签。` }), { filePath: run.outputPath, provider: variant.provider, strategy: variant.strategy })
      let data = null
      let parseError = null
      try { data = parseJson(response.observation) } catch (error) { parseError = String(error) }
      const scored = data ? score(data) : { score: 0, total: 12, checks: {}, rowRead: 0, colRead: 0 }
      results.push({ variant: variant.label, provider: response.provider, elapsedMs: response.elapsedMs, usage: response.usage, route: response.route, data, parseError, scored })
      console.log(variant.label, `${scored.score}/${scored.total}`, `rows=${scored.rowRead}`, `cols=${scored.colRead}`, `${response.elapsedMs}ms`, response.route?.strategy || '')
    }
    const single = results.find((x) => x.variant === 'deepseek-single')
    const crops = results.find((x) => x.variant === 'deepseek-crops')
    const auto = results.find((x) => x.variant === 'auto')
    const qwen = results.find((x) => x.variant === 'qwen-single')
    const passed = results.every((x) => !x.parseError) && auto && single && crops && qwen && crops.route?.strategy === 'overview+crops' && auto.provider === 'deepseek' && auto.route?.strategy === 'overview+crops'
    console.log(JSON.stringify({ passed, generated: run.outputPath, analysis, results, deltas: { cropsVsDs: crops.scored.score - single.scored.score, autoVsDs: auto.scored.score - single.scored.score, qwenVsDs: qwen.scored.score - single.scored.score } }, null, 2))
    if (!passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
