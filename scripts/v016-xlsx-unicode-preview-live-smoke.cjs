const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const DATA = path.join(ROOT, 'outcome', '2026-08-24_07-09-57-107_江门外商直接投资描述统计', 'source-data.xlsx')

async function main() {
  if (!fs.existsSync(DATA)) throw new Error(`missing fixture: ${DATA}`)
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const preview = await page.evaluate((filePath) => window.vib.readDataTablePath(filePath), DATA)
    const text = JSON.stringify({ columns: preview.columns, sheetName: preview.sheetName, rows: preview.rows.slice(0, 3) }, null, 2)
    const result = {
      firstColumn: preview.columns[0],
      chineseHeaderReadable: /数据来源.*中经数据.*CEIdata/.test(preview.columns[0] || ''),
      noReplacementGlyphs: !/[�]{2,}/.test(text) && !/����/.test(text),
      rowCount: preview.rowCount,
      columns: preview.columns.length,
      passed: /数据来源.*中经数据.*CEIdata/.test(preview.columns[0] || '') && !/[�]{2,}/.test(text) && preview.columns.length === 9,
    }
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
