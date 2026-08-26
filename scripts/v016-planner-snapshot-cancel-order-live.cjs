const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const SECOND_SAVE = path.join(ROOT, 'outcome', 'v016-unexpected-second-save.json')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
}

async function installSaveDialogProbe(app) {
  await app.evaluate(({ dialog }, secondPath) => {
    globalThis.__vibSnapshotDialogCalls = []
    const original = dialog.showSaveDialog
    let callIndex = 0
    dialog.showSaveDialog = async (...args) => {
      const options = args.at(-1) || {}
      globalThis.__vibSnapshotDialogCalls.push({ title: options.title || '', buttonLabel: options.buttonLabel || '', defaultPath: options.defaultPath || '' })
      callIndex += 1
      if (callIndex === 1) return { canceled: true }
      dialog.showSaveDialog = original
      return { canceled: false, filePath: secondPath }
    }
  }, SECOND_SAVE)
}

async function dialogCalls(app) {
  return app.evaluate(() => globalThis.__vibSnapshotDialogCalls || [])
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

async function openFixture(app, page) {
  await nextOpenFile(app, EVENT_SVG)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
  await page.waitForTimeout(120)
}

async function newConversation(page) {
  await page.getByLabel('新建对话').click()
  await page.waitForTimeout(120)
  return (await page.evaluate(() => window.vib.listConversations())).activeId || ''
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  try { fs.unlinkSync(SECOND_SAVE) } catch {}
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  const conversationIds = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(100)
    }
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    conversationIds.push(await newConversation(page))
    await openFixture(app, page)
    await installSaveDialogProbe(app)
    const saveFirstReply = await send(page, '先保存项目，再导出一份，其他都不要动')
    const saveFirstCalls = await dialogCalls(app)

    conversationIds.push(await newConversation(page))
    await openFixture(app, page)
    await installSaveDialogProbe(app)
    const exportFirstReply = await send(page, '先导出当前图，再保存项目，别改图')
    const exportFirstCalls = await dialogCalls(app)

    const saveFirstTitle = saveFirstCalls[0]?.title || ''
    const exportFirstTitle = exportFirstCalls[0]?.title || ''
    const result = {
      deepseekModel: ds.model,
      saveFirstReallyOpenedSaveProjectFirst: /保存项目/.test(saveFirstTitle),
      saveCancelStoppedLaterExport: saveFirstCalls.length === 1,
      exportFirstReallyOpenedExportFirst: /导出/.test(exportFirstTitle),
      exportCancelStoppedLaterSave: exportFirstCalls.length === 1,
      noUnexpectedSecondFile: !fs.existsSync(SECOND_SAVE),
      excerpts: {
        saveFirstReply: saveFirstReply.slice(0, 900),
        saveFirstCalls,
        exportFirstReply: exportFirstReply.slice(0, 900),
        exportFirstCalls,
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel', 'excerpts'].includes(key)).every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    try {
      const page = await app.firstWindow()
      for (const id of conversationIds.filter(Boolean)) await page.evaluate((x) => window.vib.removeConversation({ id: x }), id).catch(() => {})
    } catch {}
    await app.close()
    try { fs.unlinkSync(SECOND_SAVE) } catch {}
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
