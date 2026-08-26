const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v016-data-lineage-matrix')
  fs.mkdirSync(outDir, { recursive: true })
  const dataPath = path.join(outDir, 'matrix.csv')
  fs.writeFileSync(dataPath, [
    'panel,group,x,y,lo,hi',
    'scatter,A,1,2.0,1.8,2.2',
    'scatter,A,2,3.1,2.9,3.3',
    'scatter,B,1,4.0,3.7,4.3',
    'scatter,B,2,4.8,4.5,5.1',
    'bar,A,1,2.2,2.2,2.2',
    'bar,A,2,3.4,3.4,3.4',
    'bar,B,1,3.0,3.0,3.0',
    'bar,B,2,4.1,4.1,4.1',
    'forest,A,1,1.3,0.9,1.7',
    'forest,A,2,1.8,1.4,2.2',
    'forest,A,3,2.2,1.7,2.8',
    'line,A,1,1.0,1.0,1.0',
    'line,A,2,1.8,1.8,1.8',
    'line,B,1,2.7,2.7,2.7',
    'line,B,2,3.2,3.2,3.2',
  ].join('\n'), 'utf8')

  const code = [
    'import csv, os',
    'import matplotlib.pyplot as plt',
    'with open(os.environ["VIB_DATA_PATH"], newline="", encoding="utf-8") as f:',
    ' rows=list(csv.DictReader(f))',
    'fig, axs = plt.subplots(2, 2, figsize=(8, 6))',
    'for ax, gid in zip(axs.flat, ["vib-panel-scatter","vib-panel-bar","vib-panel-forest","vib-panel-line"]): ax.set_gid(gid)',
    '# scatter / PathCollection',
    'ax=axs[0,0]',
    'for group, color, gid in [("A","#4477AA","vib-scatter-a"),("B","#CC6677","vib-scatter-b")]:',
    ' s=[r for r in rows if r["panel"]=="scatter" and r["group"]==group]',
    ' artist=ax.scatter([float(r["x"]) for r in s],[float(r["y"]) for r in s],color=color,label=group)',
    ' artist.set_gid(gid)',
    'ax.set_title("scatter")',
    '# bar / many Rectangle patches',
    'ax=axs[0,1]',
    'for gi,(group,color) in enumerate([("A","#4477AA"),("B","#CC6677")]):',
    ' s=[r for r in rows if r["panel"]=="bar" and r["group"]==group]',
    ' bars=ax.bar([float(r["x"])+(gi-0.5)*0.22 for r in s],[float(r["y"]) for r in s],width=0.22,color=color,label=group)',
    ' for i,patch in enumerate(bars.patches): patch.set_gid(f"vib-bar-{group.lower()}-{i}")',
    'ax.set_title("bar")',
    '# forest / PathCollection + LineCollection',
    'ax=axs[1,0]',
    's=[r for r in rows if r["panel"]=="forest"]',
    'ys=list(range(len(s)))',
    'ci=ax.hlines(ys,[float(r["lo"]) for r in s],[float(r["hi"]) for r in s],color="#555555",linewidth=1.5)',
    'ci.set_gid("vib-forest-ci")',
    'pts=ax.scatter([float(r["y"]) for r in s],ys,color="#4477AA",zorder=3)',
    'pts.set_gid("vib-forest-points")',
    'ax.set_title("forest")',
    '# two ordinary line series in a second panel',
    'ax=axs[1,1]',
    'for group, color, gid in [("A","#4477AA","vib-line-a"),("B","#CC6677","vib-line-b")]:',
    ' s=[r for r in rows if r["panel"]=="line" and r["group"]==group]',
    ' line,=ax.plot([float(r["x"]) for r in s],[float(r["y"]) for r in s],marker="o",color=color,label=group)',
    ' line.set_gid(gid)',
    'ax.set_title("line")',
    'for ax in axs.flat: ax.legend(frameon=False) if ax.get_legend_handles_labels()[0] else None',
    'fig.tight_layout()',
    'fig.savefig(os.environ["VIB_OUTPUT_PATH"], format="svg")',
    'plt.close(fig)',
  ].join('\n')

  const dataLineage = {
    schema: 'vib-data-lineage/v0.1',
    bindings: [
      { id:'figure', scope:'figure', label:'整图', columns:['panel','group','x','y','lo','hi'] },
      { id:'panel-scatter', scope:'panel', label:'散点面板', columns:['panel','group','x','y'], sourceIds:['vib-panel-scatter'], filters:[{column:'panel',operator:'eq',value:'scatter'}] },
      { id:'scatter-a', scope:'series', label:'散点 A', columns:['group','x','y'], sourceIds:['vib-scatter-a'], encodings:{x:'x',y:'y',color:'group'}, filters:[{column:'panel',operator:'eq',value:'scatter'},{column:'group',operator:'eq',value:'A'}] },
      { id:'scatter-b', scope:'series', label:'散点 B', columns:['group','x','y'], sourceIds:['vib-scatter-b'], encodings:{x:'x',y:'y',color:'group'}, filters:[{column:'panel',operator:'eq',value:'scatter'},{column:'group',operator:'eq',value:'B'}] },
      { id:'panel-bar', scope:'panel', label:'柱图面板', columns:['panel','group','x','y'], sourceIds:['vib-panel-bar'], filters:[{column:'panel',operator:'eq',value:'bar'}] },
      { id:'bar-a', scope:'series', label:'柱 A', columns:['group','x','y'], sourceIdPrefixes:['vib-bar-a-'], filters:[{column:'panel',operator:'eq',value:'bar'},{column:'group',operator:'eq',value:'A'}] },
      { id:'bar-b', scope:'series', label:'柱 B', columns:['group','x','y'], sourceIdPrefixes:['vib-bar-b-'], filters:[{column:'panel',operator:'eq',value:'bar'},{column:'group',operator:'eq',value:'B'}] },
      { id:'panel-forest', scope:'panel', label:'森林图面板', columns:['panel','x','y','lo','hi'], sourceIds:['vib-panel-forest'], filters:[{column:'panel',operator:'eq',value:'forest'}] },
      { id:'forest', scope:'series', label:'森林图估计与区间', columns:['x','y','lo','hi'], sourceIds:['vib-forest-ci','vib-forest-points'], encodings:{x:'y',y:'x'}, filters:[{column:'panel',operator:'eq',value:'forest'}] },
      { id:'panel-line', scope:'panel', label:'折线面板', columns:['panel','group','x','y'], sourceIds:['vib-panel-line'], filters:[{column:'panel',operator:'eq',value:'line'}] },
      { id:'line-a', scope:'series', label:'折线 A', columns:['group','x','y'], sourceIds:['vib-line-a'], filters:[{column:'panel',operator:'eq',value:'line'},{column:'group',operator:'eq',value:'A'}] },
      { id:'line-b', scope:'series', label:'折线 B', columns:['group','x','y'], sourceIds:['vib-line-b'], filters:[{column:'panel',operator:'eq',value:'line'},{column:'group',operator:'eq',value:'B'}] },
    ],
  }

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const generated = await page.evaluate(({ code, dataPath, dataLineage }) => window.vib.runGeneratedFigure({
      backend:'python', code, filename:'lineage_matrix.svg', dataPath, dataLineage,
    }), { code, dataPath, dataLineage })
    const bindings = Object.fromEntries((generated.dataLineage?.bindings || []).map((binding) => [binding.id, binding]))
    const content = generated.content
    const panelIds = ['vib-panel-scatter','vib-panel-bar','vib-panel-forest','vib-panel-line']
    const scatterView = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: generated.dataPath,
      columns: bindings['scatter-a'].columns,
      filters: bindings['scatter-a'].filters,
    })
    const barView = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: generated.dataPath,
      columns: bindings['bar-b'].columns,
      filters: bindings['bar-b'].filters,
    })
    const forestView = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: generated.dataPath,
      columns: bindings.forest.columns,
      filters: bindings.forest.filters,
    })
    const panelView = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: generated.dataPath,
      columns: bindings['panel-line'].columns,
      filters: bindings['panel-line'].filters,
    })

    const result = {
      panelGidsWritten: panelIds.every((id) => content.includes(`id="${id}"`)),
      panelBindingsSurviveValidation: ['panel-scatter','panel-bar','panel-forest','panel-line'].every((id) => bindings[id]?.sourceIds?.length === 1),
      scatterCollectionGids: content.includes('id="vib-scatter-a"') && content.includes('id="vib-scatter-b"') && bindings['scatter-a']?.sourceIds?.[0] === 'vib-scatter-a',
      barPatchPrefixes: content.includes('id="vib-bar-a-0"') && content.includes('id="vib-bar-b-0"') && bindings['bar-a']?.sourceIdPrefixes?.[0] === 'vib-bar-a-',
      forestCollectionGids: content.includes('id="vib-forest-ci"') && content.includes('id="vib-forest-points"') && bindings.forest?.sourceIds?.length === 2,
      ordinaryLineGids: content.includes('id="vib-line-a"') && content.includes('id="vib-line-b"'),
      scatterRowsFocused: scatterView.matchedRowCount === 2 && scatterView.rows.every((row) => row[0] === 'A'),
      barRowsFocused: barView.matchedRowCount === 2 && barView.rows.every((row) => row[0] === 'B'),
      forestRowsFocused: forestView.matchedRowCount === 3,
      panelRowsFocused: panelView.matchedRowCount === 4 && panelView.rows.every((row) => row[0] === 'line'),
    }
    result.passed = Object.values(result).every(Boolean)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
