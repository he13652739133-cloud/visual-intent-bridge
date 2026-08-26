const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const transform = await page.evaluate(() => window.vib.runDataTransform({
      backend: 'python',
      dataMode: 'synthetic',
      filename: 'synthetic-xy.csv',
      outputFormat: 'csv',
      title: 'Synthetic XY',
      code: `import os, random, csv\nrandom.seed(20260824)\nout=os.environ['VIB_OUTPUT_DATA_PATH']\nwith open(out,'w',newline='',encoding='utf-8') as f:\n    w=csv.writer(f); w.writerow(['x','y'])\n    for i in range(1,51):\n        x=i/5\n        y=1.5+2.2*x+random.gauss(0,1)\n        w.writerow([x,y])\n`,
    }))
    const analysis = await page.evaluate(() => window.vib.runAnalysis({
      backend: 'python',
      dataMode: 'synthetic',
      analysisKind: 'fixed-effects',
      title: 'Synthetic FE',
      modelSpec: { dependent:'y', independent:['x'], fixedEffects:['firm','year'], clusterBy:['firm'], standardErrors:'clustered' },
      code: `import os, csv, random, math\nrandom.seed(20260824)\ndata=[]\nfor firm in range(1,21):\n  for t in range(6):\n    year=2018+t\n    x=((firm*3+t*5)%13)/2+firm*.03+t*.07\n    y=firm*.2+t*.15+1.7*x+random.gauss(0,.08)\n    data.append((firm,year,x,y))\nwith open(os.environ['VIB_SYNTHETIC_DATA_PATH'],'w',newline='',encoding='utf-8') as f:\n  w=csv.writer(f); w.writerow(['firm','year','x','y']); w.writerows(data)\n# simple two-way within slope\nfm={}\nym={}\nfor firm,year,x,y in data:\n  fm.setdefault(firm,[]).append((x,y)); ym.setdefault(year,[]).append((x,y))\ngx=sum(r[2] for r in data)/len(data); gy=sum(r[3] for r in data)/len(data)\nrows=[]\nfor firm,year,x,y in data:\n  fx=sum(a for a,b in fm[firm])/len(fm[firm]); fy=sum(b for a,b in fm[firm])/len(fm[firm])\n  yx=sum(a for a,b in ym[year])/len(ym[year]); yy=sum(b for a,b in ym[year])/len(ym[year])\n  rows.append((firm,x-fx-yx+gx,y-fy-yy+gy))\nbeta=sum(x*y for _,x,y in rows)/sum(x*x for _,x,y in rows)\nwith open(os.environ['VIB_OUTPUT_CSV'],'w',newline='',encoding='utf-8') as f:\n  w=csv.writer(f); w.writerow(['term','estimate']); w.writerow(['x',beta])\nwith open(os.environ['VIB_OUTPUT_TEXT'],'w',encoding='utf-8') as f: f.write(f'beta_x={beta:.6f}\\n')\n`,
    }))
    const transformExists = fs.existsSync(transform.outputPath)
    const transformMeta = JSON.parse(fs.readFileSync(transform.metaPath, 'utf8'))
    const analysisMeta = JSON.parse(fs.readFileSync(analysis.metaPath, 'utf8'))
    const result = {
      transformExists,
      transformDataMode: transform.dataMode,
      transformRows: transform.preview.rowCount,
      transformColumns: transform.preview.columns,
      transformMetaMode: transformMeta.dataMode,
      analysisDataMode: analysis.dataMode,
      syntheticDataPath: analysis.syntheticDataPath,
      syntheticDataExists: Boolean(analysis.syntheticDataPath && fs.existsSync(analysis.syntheticDataPath)),
      analysisArtifacts: analysis.artifacts.map((a) => a.name),
      analysisMetaMode: analysisMeta.dataMode,
      analysisMetaSyntheticFile: analysisMeta.syntheticDataFile,
    }
    result.passed = transformExists && result.transformDataMode === 'synthetic' && result.transformRows === 50
      && JSON.stringify(result.transformColumns) === JSON.stringify(['x','y']) && result.transformMetaMode === 'synthetic'
      && result.analysisDataMode === 'synthetic' && result.syntheticDataExists
      && result.analysisArtifacts.includes('synthetic-data.csv') && result.analysisArtifacts.includes('analysis-table.csv')
      && result.analysisMetaMode === 'synthetic' && result.analysisMetaSyntheticFile === 'synthetic-data.csv'
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
