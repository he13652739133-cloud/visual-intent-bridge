const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright')

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-transform-'))
  const sourcePath = path.join(tempDir, 'source.csv')
  const rows = ['id,year,value']
  for (let i = 1; i <= 1237; i += 1) rows.push(`${i},${2010 + (i % 12)}年,${(i * 1.25).toFixed(2)}`)
  fs.writeFileSync(sourcePath, `${rows.join('\n')}\n`, 'utf8')
  const beforeHash = sha256(sourcePath)

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const code = [
      'import csv, os',
      'src=os.environ["VIB_DATA_PATH"]',
      'out=os.environ["VIB_OUTPUT_DATA_PATH"]',
      'with open(src, newline="", encoding="utf-8") as f:',
      ' rows=list(csv.DictReader(f))',
      'for row in rows:',
      ' row["year"]=int(str(row["year"]).replace("年", ""))',
      'with open(out, "w", newline="", encoding="utf-8") as f:',
      ' writer=csv.DictWriter(f, fieldnames=["id","year","value"])',
      ' writer.writeheader()',
      ' writer.writerows(rows)',
    ].join('\n')
    const result = await page.evaluate(({ code, sourcePath }) => window.vib.runDataTransform({
      backend: 'python',
      code,
      dataPath: sourcePath,
      filename: 'cleaned-years.csv',
      outputFormat: 'csv',
      title: 'clean year field',
    }), { code, sourcePath })

    const afterHash = sha256(sourcePath)
    const outputText = fs.readFileSync(result.outputPath, 'utf8').trim().split(/\r?\n/)
    const meta = JSON.parse(fs.readFileSync(result.metaPath, 'utf8'))
    const firstData = outputText[1].split(',')
    const lastData = outputText.at(-1).split(',')
    const summary = {
      sourceHashUnchanged: beforeHash === afterHash,
      outputIsSeparateFile: path.resolve(result.outputPath) !== path.resolve(sourcePath),
      fullRowCount: outputText.length - 1 === 1237,
      previewRowCount: result.preview.rowCount === 1237,
      previewSampled: result.preview.sampled === true,
      firstYearClean: /^\d{4}$/.test(firstData[1]),
      lastYearClean: /^\d{4}$/.test(lastData[1]),
      scriptExists: fs.existsSync(result.scriptPath),
      metaExists: fs.existsSync(result.metaPath),
      metaRowCount: meta.rowCount === 1237,
      metaColumns: Array.isArray(meta.columns) && meta.columns.join(',') === 'id,year,value',
      inputCopyExists: fs.existsSync(result.inputPath),
    }
    summary.passed = Object.values(summary).every(Boolean)
    console.log(JSON.stringify({ ...summary, outputPath: result.outputPath }, null, 2))
    if (!summary.passed) process.exitCode = 1
  } finally {
    await app.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
