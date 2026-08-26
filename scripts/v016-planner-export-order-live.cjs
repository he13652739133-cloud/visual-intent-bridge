const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const PRE_EXPORT = path.join(ROOT, 'outcome', 'v016-export-before-edit.svg')
const POST_EXPORT = path.join(ROOT, 'outcome', 'v016-export-after-edit.svg')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
}

async function nextSaveFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original
      return { canceled: false, filePath: target }
    }
  }, filePath)
}

async function waitIdle(page, timeout = 300000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 300000) {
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
  await page.waitForTimeout(180)
}

async function dataCircleFills(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-vib-object][data-vib-role="data"] circle')).map((node) => getComputedStyle(node).fill))
}

function exportedHasRed(svg) {
  return /#ff0000|rgb\(255\s*,\s*0\s*,\s*0\)|fill\s*:\s*red/i.test(svg)
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing fixture')
  for (const file of [PRE_EXPORT, POST_EXPORT]) { try { fs.unlinkSync(file) } catch {} }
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

    // Export snapshot first, then edit.
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationIds.push((await page.evaluate(() => window.vib.listConversations())).activeId || '')
    await openFixture(app, page)
    await nextSaveFile(app, PRE_EXPORT)
    const preReply = await send(page, '先导出当前图，再把数据点改成红色')
    const preCanvasFills = await dataCircleFills(page)
    const preSvg = fs.existsSync(PRE_EXPORT) ? fs.readFileSync(PRE_EXPORT, 'utf8') : ''

    // Edit first, then export snapshot.
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationIds.push((await page.evaluate(() => window.vib.listConversations())).activeId || '')
    await openFixture(app, page)
    await nextSaveFile(app, POST_EXPORT)
    const postReply = await send(page, '先把数据点改成红色，再导出当前图')
    const postCanvasFills = await dataCircleFills(page)
    const postSvg = fs.existsSync(POST_EXPORT) ? fs.readFileSync(POST_EXPORT, 'utf8') : ''

    const result = {
      deepseekModel: ds.model,
      preExportFileCreated: fs.existsSync(PRE_EXPORT),
      preExportCapturedOldState: Boolean(preSvg) && !exportedHasRed(preSvg),
      preExportThenCanvasChanged: preCanvasFills.some((fill) => /255,\s*0,\s*0/.test(fill)),
      postExportFileCreated: fs.existsSync(POST_EXPORT),
      postEditChangedCanvas: postCanvasFills.some((fill) => /255,\s*0,\s*0/.test(fill)),
      postExportCapturedNewState: Boolean(postSvg) && exportedHasRed(postSvg),
      excerpts: {
        preReply: preReply.slice(0, 1000),
        postReply: postReply.slice(0, 1000),
        preExport: PRE_EXPORT,
        postExport: POST_EXPORT,
        preCanvasFills: preCanvasFills.slice(0, 12),
        postCanvasFills: postCanvasFills.slice(0, 12),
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
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
