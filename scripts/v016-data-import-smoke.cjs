const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { _electron: electron } = require('playwright')

function resolvePython() {
  const candidates = [
    ...(process.env.PYTHON ? [{ command: process.env.PYTHON, prefix: [] }] : []),
    { command: 'python', prefix: [] },
    { command: 'python3', prefix: [] },
    { command: 'py', prefix: ['-3'] },
  ]
  for (const candidate of candidates) {
    const probe = spawnSync(candidate.command, [...candidate.prefix, '--version'], { encoding: 'utf8' })
    if (probe.status === 0) return candidate
  }
  throw new Error('Python 3 not found')
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const outDir = path.join(root, 'demo', 'output', 'v016-data-import')
  fs.mkdirSync(outDir, { recursive: true })
  const csvPath = path.join(outDir, 'sample.csv')
  fs.writeFileSync(csvPath, 'year,region,value,note\n2020,East,1.2,ok\n2021,West,2.5,"hello, world"\n2022,East,,missing\n', 'utf8')

  const xlsxPath = path.join(outDir, 'sample.xlsx')
  const py = [
    'import openpyxl, sys',
    'wb=openpyxl.Workbook()',
    'ws=wb.active',
    "ws.title='Data'",
    "ws.append(['date','group','score'])",
    "ws.append(['2024-01-01','A',3.5])",
    "ws.append(['2024-01-02','B',4.2])",
    "ws.append(['2024-01-03','A',None])",
    "notes=wb.create_sheet('Notes')",
    "notes.append(['item','value'])",
    "notes.append(['memo','keep me'])",
    'wb.save(sys.argv[1])',
  ].join('\n')
  const python = resolvePython()
  const pyRun = spawnSync(python.command, [...python.prefix, '-c', py, xlsxPath], { cwd: root, encoding: 'utf8' })
  if (pyRun.status !== 0) throw new Error(pyRun.stderr || 'failed to create xlsx')

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const csv = await page.evaluate((p) => window.vib.readDataTablePath(p), csvPath)
    const xlsx = await page.evaluate((p) => window.vib.readDataTablePath(p), xlsxPath)
    const notes = await page.evaluate((p) => window.vib.readDataTableSheet({ filePath: p, sheetName: 'Notes' }), xlsxPath)
    const result = {
      csv: {
        columns: csv.columns,
        rowCount: csv.rowCount,
        stats: csv.stats,
        quotedComma: csv.rows?.[1]?.[3],
      },
      xlsx: {
        sheetName: xlsx.sheetName,
        sheetNames: xlsx.sheetNames,
        columns: xlsx.columns,
        rowCount: xlsx.rowCount,
        stats: xlsx.stats,
        notesSheet: { sheetName: notes.sheetName, columns: notes.columns, firstRow: notes.rows?.[0] },
      },
    }
    const csvValue = csv.stats.find((item) => item.name === 'value')
    const xlsxDate = xlsx.stats.find((item) => item.name === 'date')
    const xlsxScore = xlsx.stats.find((item) => item.name === 'score')
    result.passed = Boolean(
      csv.rowCount === 3 && csv.columns.join('|') === 'year|region|value|note' && csvValue?.type === 'number' && csvValue?.missing === 1 && csv.rows?.[1]?.[3] === 'hello, world' &&
      xlsx.sheetName === 'Data' && xlsx.sheetNames?.join('|') === 'Data|Notes' && xlsx.rowCount === 3 && xlsxDate?.type === 'date' && xlsxScore?.type === 'number' && xlsxScore?.missing === 1 && notes.sheetName === 'Notes' && notes.columns.join('|') === 'item|value' && notes.rows?.[0]?.[1] === 'keep me'
    )
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
