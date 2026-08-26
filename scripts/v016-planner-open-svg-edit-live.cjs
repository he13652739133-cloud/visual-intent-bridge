const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OLD_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const NEW_SVG = path.join(ROOT, 'outcome', '2026-08-24_19-15-21-807_simple_scatter', 'simple_scatter.svg')

async function nextOpenFile(app, filePath, canceled = false) {
  await app.evaluate(({ dialog }, payload) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return payload.canceled ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [payload.filePath] }
    }
  }, { filePath, canceled })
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
  await page.waitForTimeout(220)
  return page.locator('.message.assistant').last().innerText()
}

function editCount(text) {
  const match = String(text || '').match(/(\d+)\s*次结构化修改/)
  return match ? Number(match[1]) : 0
}

async function canvasName(page) {
  return (await page.locator('.canvas-head strong').innerText()).trim()
}

async function dataCircleFills(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-vib-object][data-vib-role="data"] circle')).map((node) => getComputedStyle(node).fill))
}

async function openOld(app, page) {
  await nextOpenFile(app, OLD_SVG)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
  await page.waitForTimeout(200)
}

async function main() {
  if (!fs.existsSync(OLD_SVG) || !fs.existsSync(NEW_SVG)) throw new Error('missing svg fixtures')
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  const conversationIds = []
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
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationIds.push((await page.evaluate(() => window.vib.listConversations())).activeId || '')
    await openOld(app, page)
    const oldEditsBefore = editCount(await page.locator('.canvas-head').innerText())
    await nextOpenFile(app, NEW_SVG)
    const reply = await send(page, '打开另一张 SVG，然后把里面的数据点改成红色')
    const finalCanvas = await canvasName(page)
    const finalEdits = editCount(await page.locator('.canvas-head').innerText())
    const finalFills = await dataCircleFills(page)

    // Cancellation should stop the dependent edit.
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationIds.push((await page.evaluate(() => window.vib.listConversations())).activeId || '')
    await openOld(app, page)
    const cancelEditsBefore = editCount(await page.locator('.canvas-head').innerText())
    await nextOpenFile(app, NEW_SVG, true)
    const cancelReply = await send(page, '打开另一张 SVG，然后把里面的数据点改成红色')
    const cancelCanvas = await canvasName(page)
    const cancelEditsAfter = editCount(await page.locator('.canvas-head').innerText())
    const cancelFills = await dataCircleFills(page)

    const result = {
      deepseekModel: ds.model,
      openedNewSvgBeforeEditing: finalCanvas === path.basename(NEW_SVG),
      editAppliedOnNewCanvas: finalEdits > 0 && finalFills.some((fill) => /255,\s*0,\s*0/.test(fill)),
      oldCanvasWasNotEditedFirst: oldEditsBefore === 0,
      cancelKeptOldCanvas: cancelCanvas === path.basename(OLD_SVG),
      cancelDidNotEditOldCanvas: cancelEditsAfter === cancelEditsBefore,
      cancelDidNotTurnOldPointsRed: !cancelFills.some((fill) => /255,\s*0,\s*0/.test(fill)),
      cancelReplyStopsContinuation: /取消|没有执行|未执行|保持/.test(cancelReply),
      excerpts: {
        reply: reply.slice(0, 1400),
        finalCanvas,
        finalEdits,
        finalFills: finalFills.slice(0, 20),
        cancelReply: cancelReply.slice(0, 900),
        cancelCanvas,
        cancelEditsBefore,
        cancelEditsAfter,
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
