const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function parseCoef(preview) {
  const match = String(preview || '').match(/x,([+-]?\d+(?:\.\d+)?)/)
  return match ? Number(match[1]) : NaN
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-analysis-'))
  const sourcePath = path.join(tempDir, 'panel.csv')
  const rows = ['firm,year,x,y']
  for (let firm = 1; firm <= 12; firm += 1) {
    const firmEffect = firm * 0.75
    for (let year = 2015; year <= 2024; year += 1) {
      const x = (year - 2014) + firm * 0.13
      const y = firmEffect + 2 * x
      rows.push(`${firm},${year},${x.toFixed(4)},${y.toFixed(4)}`)
    }
  }
  fs.writeFileSync(sourcePath, `${rows.join('\n')}\n`, 'utf8')

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const tools = await page.evaluate(() => window.vib.discoverTools())
    const pythonCode = [
      'import csv, os',
      'src=os.environ["VIB_DATA_PATH"]',
      'out_csv=os.environ["VIB_OUTPUT_CSV"]',
      'out_txt=os.environ["VIB_OUTPUT_TEXT"]',
      'with open(src, newline="", encoding="utf-8") as f:',
      ' rows=[dict(r) for r in csv.DictReader(f)]',
      'groups={}',
      'for r in rows:',
      ' r["x"]=float(r["x"]); r["y"]=float(r["y"]); groups.setdefault(r["firm"], []).append(r)',
      'num=0.0; den=0.0',
      'for g in groups.values():',
      ' mx=sum(r["x"] for r in g)/len(g); my=sum(r["y"] for r in g)/len(g)',
      ' for r in g:',
      '  xd=r["x"]-mx; yd=r["y"]-my; num += xd*yd; den += xd*xd',
      'beta=num/den',
      'with open(out_csv,"w",encoding="utf-8",newline="") as f:',
      ' f.write("term,coef\\n")',
      ' f.write(f"x,{beta:.8f}\\n")',
      'with open(out_txt,"w",encoding="utf-8") as f:',
      ' f.write(f"entity fixed-effects within estimator\\nN={len(rows)}\\nfirms={len(groups)}\\nbeta_x={beta:.8f}\\n")',
    ].join('\n')
    const pythonResult = await page.evaluate(({ sourcePath, pythonCode }) => window.vib.runAnalysis({
      backend: 'python', dataPath: sourcePath, analysisKind: 'fixed-effects', title: 'python-fe-live', code: pythonCode,
    }), { sourcePath, pythonCode })
    const pythonTable = pythonResult.artifacts.find((a) => a.name === 'analysis-table.csv')
    const beta = parseCoef(pythonTable?.preview)
    const pythonPassed = Number.isFinite(beta) && Math.abs(beta - 2) < 1e-8
      && pythonResult.artifacts.some((a) => a.name === 'analysis-summary.txt')
      && fs.existsSync(pythonResult.metaPath)
      && fs.existsSync(pythonResult.scriptPath)

    const stata = tools.find((tool) => String(tool.name).toLowerCase() === 'stata' && tool.available)
    let stataResult = null
    let stataPassed = null
    let stataError = null
    if (stata) {
      const stataCode = [
        'clear all',
        'set more off',
        'local data : environment VIB_DATA_PATH',
        'local outtxt : environment VIB_OUTPUT_TEXT',
        "import delimited using \"`data'\", clear",
        'xtset firm year',
        'xtreg y x, fe',
        "file open fh using \"`outtxt'\", write replace",
        'file write fh "backend=stata" _n',
        'file write fh "coef_x=" %12.8f (_b[x]) _n',
        'file close fh',
      ].join('\n')
      try {
        stataResult = await page.evaluate(({ sourcePath, stataCode }) => window.vib.runAnalysis({
          backend: 'stata', dataPath: sourcePath, analysisKind: 'fixed-effects', title: 'stata-fe-live', code: stataCode,
        }), { sourcePath, stataCode })
        const summary = stataResult.artifacts.find((a) => a.name === 'analysis-summary.txt')
        const match = String(summary?.preview || '').match(/coef_x=\s*([+-]?\d+(?:\.\d+)?)/)
        const stataBeta = match ? Number(match[1]) : NaN
        stataPassed = Number.isFinite(stataBeta) && Math.abs(stataBeta - 2) < 1e-6
      } catch (error) {
        stataError = String(error)
        stataPassed = false
      }
    }

    const result = {
      pythonPassed,
      pythonBeta: beta,
      pythonArtifacts: pythonResult.artifacts.map((a) => a.name),
      stataDetected: Boolean(stata),
      stataExecutable: stata?.executable || null,
      stataPassed,
      stataArtifacts: stataResult?.artifacts?.map((a) => a.name) || [],
      stataError,
    }
    result.passed = pythonPassed && (stataPassed === null || stataPassed === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
