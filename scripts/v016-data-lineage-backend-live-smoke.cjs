const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v016-data-lineage-backend')
  fs.mkdirSync(outDir, { recursive: true })
  const dataPath = path.join(outDir, 'lineage.csv')
  fs.writeFileSync(dataPath, 'year,group,value\n2020,A,1\n2021,A,2\n2020,B,4\n2021,B,5\n', 'utf8')

  const code = [
    'import csv, os',
    'import matplotlib.pyplot as plt',
    'with open(os.environ["VIB_DATA_PATH"], newline="", encoding="utf-8") as f:',
    ' rows=list(csv.DictReader(f))',
    'fig, ax = plt.subplots(figsize=(5,3))',
    'for group, color, gid in [("A", "#4477AA", "vib-series-a"), ("B", "#CC6677", "vib-series-b")]:',
    ' subset=[r for r in rows if r["group"]==group]',
    ' line, = ax.plot([int(r["year"]) for r in subset], [float(r["value"]) for r in subset], marker="o", color=color, label=group)',
    ' line.set_gid(gid)',
    'bars=ax.bar([2019.82, 2020.82], [0.45, 0.65], width=0.12, color="#999999", alpha=0.35)',
    'for i, patch in enumerate(bars.patches): patch.set_gid(f"vib-bars-a-{i}")',
    'ax.legend(frameon=False)',
    'fig.savefig(os.environ["VIB_OUTPUT_PATH"], format="svg", bbox_inches="tight")',
    'plt.close(fig)',
  ].join('\n')

  const rCode = [
    'library(ggplot2)',
    'library(svglite)',
    'd <- read.csv(Sys.getenv("VIB_DATA_PATH"), stringsAsFactors=FALSE)',
    'p <- ggplot(d, aes(x=year, y=value, color=group, group=group)) + geom_line() + geom_point() + theme_minimal(base_size=10)',
    'svglite::svglite(Sys.getenv("VIB_OUTPUT_PATH"), width=5, height=3)',
    'print(p)',
    'dev.off()',
  ].join('\n')

  const dataLineage = {
    schema: 'vib-data-lineage/v0.1',
    bindings: [
      { id:'figure', scope:'figure', label:'整图', columns:['year','group','value'], encodings:{ x:'year', y:'value', color:'group' } },
      { id:'series-a', scope:'series', label:'A 组', columns:['year','group','value'], sourceIds:['vib-series-a','ghost-id'], encodings:{ x:'year', y:'value', color:'group' }, filters:[{ column:'group', operator:'eq', value:'A' }] },
      { id:'series-b', scope:'series', label:'B 组', columns:['year','group','value'], sourceIds:['vib-series-b'], encodings:{ x:'year', y:'value', color:'group' }, filters:[{ column:'group', operator:'eq', value:'B' }] },
      { id:'bars-a', scope:'series', label:'A 组辅助柱', columns:['year','group','value'], sourceIdPrefixes:['vib-bars-a-','ghost-prefix-'], filters:[{ column:'group', operator:'eq', value:'A' }] },
    ],
  }

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const result = await page.evaluate(({ code, dataPath, dataLineage }) => window.vib.runGeneratedFigure({
      backend:'python', code, filename:'lineage_backend.svg', dataPath, dataLineage,
    }), { code, dataPath, dataLineage })

    const bindingA = result.dataLineage?.bindings?.find((binding) => binding.id === 'series-a')
    const bindingB = result.dataLineage?.bindings?.find((binding) => binding.id === 'series-b')
    const bindingBars = result.dataLineage?.bindings?.find((binding) => binding.id === 'bars-a')
    const meta = JSON.parse(fs.readFileSync(result.metaPath, 'utf8'))
    const viewA = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: result.dataPath,
      columns: ['year','group','value'],
      filters: [{ column:'group', operator:'eq', value:'A' }],
      limit: 100,
    })
    const rangeA = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: result.dataPath,
      columns: ['year','value'],
      filters: [{ column:'group', operator:'eq', value:'A' }, { column:'year', operator:'range', value:[2021,2021] }],
      limit: 100,
    })
    const exprA = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: result.dataPath,
      columns: ['year','value'],
      filters: [{ column:'group', operator:'eq', value:'A' }, { column:'value', operator:'expr', expression:'value > mean(value)' }],
      limit: 100,
    })
    const rLineage = {
      schema: 'vib-data-lineage/v0.1',
      bindings: [
        { id:'r-figure', scope:'figure', label:'R 整图', columns:['year','group','value'], encodings:{ x:'year', y:'value', color:'group' } },
        { id:'r-a', scope:'series', label:'R A 组', columns:['year','group','value'], sourceIds:['vib-series-a'], filters:[{ column:'group', operator:'eq', value:'A' }] },
      ],
    }
    const rResult = await page.evaluate(({ code, dataPath, dataLineage }) => window.vib.runGeneratedFigure({
      backend:'r', code, filename:'lineage_r.svg', dataPath, dataLineage,
    }), { code:rCode, dataPath, dataLineage:rLineage })
    const rSeries = rResult.dataLineage?.bindings?.find((binding) => binding.id === 'r-a')
    const rViewA = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: rResult.dataPath,
      columns: ['year','value'],
      filters: [{ column:'group', operator:'eq', value:'A' }],
      limit: 100,
    })

    const test = {
      matplotlibGidWritten: result.content.includes('id="vib-series-a"') && result.content.includes('id="vib-series-b"'),
      ghostIdRemoved: JSON.stringify(bindingA?.sourceIds || []) === JSON.stringify(['vib-series-a']),
      realIdsKept: bindingB?.sourceIds?.[0] === 'vib-series-b',
      prefixIdsWritten: result.content.includes('id="vib-bars-a-0"') && result.content.includes('id="vib-bars-a-1"'),
      realPrefixKept: JSON.stringify(bindingBars?.sourceIdPrefixes || []) === JSON.stringify(['vib-bars-a-']),
      metaUsesValidatedLineage: meta.dataLineage?.bindings?.find((binding) => binding.id === 'series-a')?.sourceIds?.includes('ghost-id') === false,
      filteredColumns: JSON.stringify(viewA.columns) === JSON.stringify(['year','group','value']),
      filteredRows: viewA.matchedRowCount === 2 && viewA.rows.length === 2 && viewA.rows.every((row) => row[1] === 'A'),
      rangeFilter: rangeA.matchedRowCount === 1 && String(rangeA.rows[0]?.[0]) === '2021' && String(rangeA.rows[0]?.[1]) === '2',
      exprNotEvaluated: exprA.matchedRowCount === 2 && exprA.unsupportedFilters.length === 1,
      rSvgGenerated: /<svg[\s>]/i.test(rResult.content),
      rFakeSourceIdDowngraded: !rSeries?.sourceIds?.length,
      rSemanticLineagePreserved: rSeries?.columns?.includes('group') && rSeries?.filters?.[0]?.value === 'A',
      rFilteredDataStillWorks: rViewA.matchedRowCount === 2 && rViewA.rows.length === 2,
    }
    test.passed = Object.values(test).every(Boolean)
    console.log(JSON.stringify(test, null, 2))
    if (!test.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
