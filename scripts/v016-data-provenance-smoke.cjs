const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v016-data-provenance')
  fs.mkdirSync(outDir, { recursive: true })
  const sourcePath = path.join(outDir, 'original-data.csv')
  const sourceText = 'x,y\n1,2\n3,4\n'
  fs.writeFileSync(sourcePath, sourceText, 'utf8')

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const code = [
      'import os, csv',
      'data_path=os.environ["VIB_DATA_PATH"]',
      'out=os.environ["VIB_OUTPUT_PATH"]',
      'with open(data_path, newline="", encoding="utf-8") as f:',
      ' rows=list(csv.DictReader(f))',
      'label=rows[0]["y"]',
      'svg=f\'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><text x="30" y="50">value {label}</text><circle cx="110" cy="110" r="12" fill="#4477AA"/></svg>\'',
      'with open(out,"w",encoding="utf-8") as f: f.write(svg)',
    ].join('\n')
    const result = await page.evaluate(({ code, sourcePath }) => window.vib.runGeneratedFigure({ backend: 'python', filename: 'data_provenance.svg', code, dataPath: sourcePath }), { code, sourcePath })
    const meta = JSON.parse(fs.readFileSync(result.metaPath, 'utf8'))
    const bundled = fs.readFileSync(result.dataPath, 'utf8')
    const resultSummary = {
      svgExists: fs.existsSync(result.outputPath),
      scriptExists: fs.existsSync(result.scriptPath),
      dataExists: fs.existsSync(result.dataPath),
      metaExists: fs.existsSync(result.metaPath),
      svgReadBundledData: String(result.content).includes('value 2'),
      bundledMatches: bundled === sourceText,
      metaSourceName: meta.data?.sourceName,
      metaHidesFullPath: !JSON.stringify(meta).includes(sourcePath),
      sameJobDir: path.dirname(result.outputPath) === path.dirname(result.scriptPath) && path.dirname(result.outputPath) === path.dirname(result.dataPath) && path.dirname(result.outputPath) === path.dirname(result.metaPath),
    }
    resultSummary.passed = Object.values(resultSummary).every(Boolean)
    console.log(JSON.stringify(resultSummary, null, 2))
    if (!resultSummary.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
