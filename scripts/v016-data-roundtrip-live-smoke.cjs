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
  const outDir = path.join(root, 'demo', 'output', 'v016-data-roundtrip')
  fs.mkdirSync(outDir, { recursive: true })
  const python = resolvePython()

  const csvOriginal = path.join(outDir, 'original.csv')
  fs.writeFileSync(csvOriginal, 'year,region,value\n2020,East,1.2\n2021,West,2.5\n', 'utf8')

  const xlsxOriginal = path.join(outDir, 'original.xlsx')
  const createXlsx = [
    'import openpyxl, sys',
    'wb=openpyxl.Workbook()',
    'ws=wb.active',
    "ws.title='Data'",
    "ws.append(['date','group','score'])",
    "ws.append(['2024-01-01','A',3.5])",
    "ws.append(['2024-01-02','B',4.2])",
    "notes=wb.create_sheet('Notes')",
    "notes['A1']='keep me'",
    'wb.save(sys.argv[1])',
  ].join('\n')
  const created = spawnSync(python.command, [...python.prefix, '-c', createXlsx, xlsxOriginal], { cwd: root, encoding: 'utf8' })
  if (created.status !== 0) throw new Error(created.stderr || 'failed to create xlsx')

  const csvCode = [
    'import csv, os',
    'with open(os.environ["VIB_DATA_PATH"], newline="", encoding="utf-8") as f:',
    ' rows=list(csv.DictReader(f))',
    'value=rows[0]["value"]',
    "svg=f'<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 300 120\"><text x=\"20\" y=\"60\">CSV_VALUE={value}</text></svg>'",
    'with open(os.environ["VIB_OUTPUT_PATH"], "w", encoding="utf-8") as f: f.write(svg)',
  ].join('\n')

  const xlsxCode = [
    'import openpyxl, os',
    'wb=openpyxl.load_workbook(os.environ["VIB_DATA_PATH"], data_only=True)',
    'ws=wb[os.environ["VIB_DATA_SHEET"]]',
    'value=ws.cell(row=2,column=3).value',
    "svg=f'<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 300 120\"><text x=\"20\" y=\"60\">XLSX_VALUE={value}</text></svg>'",
    'with open(os.environ["VIB_OUTPUT_PATH"], "w", encoding="utf-8") as f: f.write(svg)',
  ].join('\n')

  const xlsxLineage = {
    schema: 'vib-data-lineage/v0.1',
    bindings: [
      {
        id: 'main-panel',
        scope: 'panel',
        label: 'Data 工作表主面板',
        columns: ['date', 'group', 'score'],
        encodings: { x: 'date', y: 'score', color: 'group' },
      },
    ],
  }

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')

    const csvFirst = await page.evaluate(({ code, dataPath }) => window.vib.runGeneratedFigure({ backend: 'python', code, filename: 'csv_roundtrip.svg', dataPath }), { code: csvCode, dataPath: csvOriginal })
    const csvBundledBefore = await page.evaluate((p) => window.vib.readDataTablePath(p), csvFirst.dataPath)
    const csvUpdated = await page.evaluate((payload) => window.vib.updateDataCells(payload), { filePath: csvFirst.dataPath, edits: [{ rowIndex: 0, columnIndex: 2, value: '9.9' }] })
    const csvSecond = await page.evaluate(({ code, dataPath }) => window.vib.runGeneratedFigure({ backend: 'python', code, filename: 'csv_roundtrip_v2.svg', dataPath }), { code: csvCode, dataPath: csvFirst.dataPath })
    const csvOriginalAfter = await page.evaluate((p) => window.vib.readDataTablePath(p), csvOriginal)
    const csvSecondData = await page.evaluate((p) => window.vib.readDataTablePath(p), csvSecond.dataPath)

    const xlsxFirst = await page.evaluate(({ code, dataPath, dataLineage }) => window.vib.runGeneratedFigure({ backend: 'python', code, filename: 'xlsx_roundtrip.svg', dataPath, dataSheet: 'Data', dataLineage }), { code: xlsxCode, dataPath: xlsxOriginal, dataLineage: xlsxLineage })
    const xlsxBundledBefore = await page.evaluate((p) => window.vib.readDataTablePath(p), xlsxFirst.dataPath)
    const xlsxUpdated = await page.evaluate((payload) => window.vib.updateDataCells(payload), { filePath: xlsxFirst.dataPath, sheetName: 'Data', edits: [{ rowIndex: 0, columnIndex: 2, value: '8.8' }] })
    const xlsxSecond = await page.evaluate(({ code, dataPath, dataLineage }) => window.vib.runGeneratedFigure({ backend: 'python', code, filename: 'xlsx_roundtrip_v2.svg', dataPath, dataSheet: 'Data', dataLineage }), { code: xlsxCode, dataPath: xlsxFirst.dataPath, dataLineage: xlsxLineage })
    const xlsxOriginalAfter = await page.evaluate((p) => window.vib.readDataTablePath(p), xlsxOriginal)
    const xlsxSecondData = await page.evaluate((p) => window.vib.readDataTablePath(p), xlsxSecond.dataPath)
    const xlsxMeta = JSON.parse(fs.readFileSync(xlsxSecond.metaPath, 'utf8'))
    const xlsxLineageView = await page.evaluate((payload) => window.vib.readDataLineageView(payload), {
      filePath: xlsxSecond.dataPath,
      sheetName: 'Data',
      columns: ['date', 'score'],
      filters: [{ column: 'group', operator: 'eq', value: 'B' }],
      limit: 100,
    })

    const checkWorkbook = [
      'import json, openpyxl, sys',
      'wb=openpyxl.load_workbook(sys.argv[1], data_only=True)',
      'value=wb["Data"]["C2"].value',
      'print(json.dumps({"note":wb["Notes"]["A1"].value,"valueType":type(value).__name__}, ensure_ascii=False))',
    ].join('\n')
    const workbookCheck = spawnSync(python.command, [...python.prefix, '-c', checkWorkbook, xlsxSecond.dataPath], { cwd: root, encoding: 'utf8' })
    const workbookCheckData = workbookCheck.status === 0 ? JSON.parse(workbookCheck.stdout.trim() || '{}') : {}

    const result = {
      csv: {
        initialSvg: csvFirst.content.includes('CSV_VALUE=1.2'),
        bundledBefore: String(csvBundledBefore.rows[0][2]) === '1.2',
        updatedWorkingCopy: String(csvUpdated.rows[0][2]) === '9.9',
        regeneratedSvg: csvSecond.content.includes('CSV_VALUE=9.9'),
        originalUntouched: String(csvOriginalAfter.rows[0][2]) === '1.2',
        newBundleCarriesEdit: String(csvSecondData.rows[0][2]) === '9.9',
      },
      xlsx: {
        initialSvg: xlsxFirst.content.includes('XLSX_VALUE=3.5'),
        bundledBefore: Number(xlsxBundledBefore.rows[0][2]) === 3.5,
        updatedWorkingCopy: Number(xlsxUpdated.rows[0][2]) === 8.8,
        regeneratedSvg: xlsxSecond.content.includes('XLSX_VALUE=8.8'),
        originalUntouched: Number(xlsxOriginalAfter.rows[0][2]) === 3.5,
        newBundleCarriesEdit: Number(xlsxSecondData.rows[0][2]) === 8.8,
        otherSheetPreserved: workbookCheckData.note === 'keep me',
        numericTypePreservedFromStringInput: workbookCheckData.valueType === 'float',
        sheetEnvApplied: xlsxFirst.dataSheet === 'Data' && xlsxSecond.dataSheet === 'Data',
        metaRecordsSheet: xlsxMeta.data?.sheetName === 'Data',
        returnCarriesLineage: JSON.stringify(xlsxSecond.dataLineage) === JSON.stringify(xlsxLineage),
        metaRecordsLineage: JSON.stringify(xlsxMeta.dataLineage) === JSON.stringify(xlsxLineage),
        lineageViewFiltersRows: xlsxLineageView.matchedRowCount === 1 && String(xlsxLineageView.rows[0]?.[0]) === '2024-01-02' && Number(xlsxLineageView.rows[0]?.[1]) === 4.2,
        lineageViewNarrowsColumns: JSON.stringify(xlsxLineageView.columns) === JSON.stringify(['date', 'score']),
      },
    }
    result.passed = Object.values(result.csv).every(Boolean) && Object.values(result.xlsx).every(Boolean)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
