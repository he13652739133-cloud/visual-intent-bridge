const path = require('node:path')
const fs = require('node:fs')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
}

async function waitIdle(page, timeout = 240000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 240000) {
  const before = await page.locator('.message.assistant').count()
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(180)
  return page.locator('.message.assistant').last().innerText()
}

async function installSaveSpies(page) {
  await page.evaluate(() => {
    window.__vibOrderLog = []
    window.vib.saveSvg = async (payload) => {
      window.__vibOrderLog.push({ type: 'export-svg', defaultPath: payload?.defaultPath || '' })
      return 'D:\\VisualIntentBridge\\outcome\\spy-export.svg'
    }
    window.vib.saveJson = async (payload) => {
      const kind = /模板|版式/.test(String(payload?.title || '')) ? 'save-template' : 'save-project'
      window.__vibOrderLog.push({ type: kind, defaultPath: payload?.defaultPath || '' })
      return `D:\\VisualIntentBridge\\outcome\\spy-${kind}.json`
    }
  })
}

async function clearLog(page) {
  await page.evaluate(() => { window.__vibOrderLog = [] })
}

async function readLog(page) {
  return page.evaluate(() => window.__vibOrderLog || [])
}

async function main() {
  if (!fs.existsSync(SVG)) throw new Error('missing SVG fixture')
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(120)
    }
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    await nextOpenFile(app, SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    await installSaveSpies(page)

    await clearLog(page)
    const exportThenSaveReply = await send(page, '先导出当前图，再保存项目，别改图')
    const exportThenSave = await readLog(page)

    await clearLog(page)
    const saveThenExportReply = await send(page, '先保存项目，再导出一份，其他都不要动')
    const saveThenExport = await readLog(page)

    const exportThenSaveOrder = exportThenSave.map((x) => x.type)
    const saveThenExportOrder = saveThenExport.map((x) => x.type)
    const result = {
      deepseekModel: ds.model,
      exportThenSaveOrder,
      saveThenExportOrder,
      exportThenSaveCorrect: exportThenSaveOrder.join('>') === 'export-svg>save-project',
      saveThenExportCorrect: saveThenExportOrder.join('>') === 'save-project>export-svg',
      noCanvasEditClaim: !/已完成.*修改|已调整|已改/.test(exportThenSaveReply + saveThenExportReply),
      noFailure: !/失败|没有执行|重试/.test(exportThenSaveReply + saveThenExportReply),
      excerpts: { exportThenSaveReply, saveThenExportReply },
    }
    result.passed = result.exportThenSaveCorrect && result.saveThenExportCorrect && result.noCanvasEditClaim && result.noFailure
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
