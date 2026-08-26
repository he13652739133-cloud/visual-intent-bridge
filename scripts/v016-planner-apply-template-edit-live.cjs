const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const TEMPLATE_PATH = path.join(ROOT, 'outcome', 'v016-deferred-template.vib-template.json')

async function nextOpenFile(app, filePath, canceled = false) {
  await app.evaluate(({ dialog }, payload) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return payload.canceled ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [payload.filePath] }
    }
  }, { filePath, canceled })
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
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForTimeout(180)
  await waitIdle(page, timeout)
  await page.waitForTimeout(180)
  return page.locator('.message.assistant').last().innerText().catch(() => '')
}

async function openFixture(app, page) {
  await nextOpenFile(app, EVENT_SVG)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
  await page.waitForTimeout(220)
}

async function averageDataCircleX(page) {
  return page.evaluate(() => {
    const circles = Array.from(document.querySelectorAll('[data-vib-object][data-vib-role="data"] circle'))
    if (!circles.length) return NaN
    const centers = circles.map((node) => {
      const rect = node.getBoundingClientRect()
      return rect.left + rect.width / 2
    })
    return centers.reduce((a, b) => a + b, 0) / centers.length
  })
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  try { fs.unlinkSync(TEMPLATE_PATH) } catch {}
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    page.on('dialog', async (dialog) => { await dialog.accept().catch(() => {}) })
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(100)
    }
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''
    await openFixture(app, page)
    const baseX = await averageDataCircleX(page)

    const shiftReply = await send(page, '把当前图里所有数据点整体向右移动20像素，其他对象不要动')
    const templateStateX = await averageDataCircleX(page)
    const templateShift = templateStateX - baseX

    await nextSaveFile(app, TEMPLATE_PATH)
    const saveReply = await send(page, '把现在这个布局保存成模板')
    const templateExists = fs.existsSync(TEMPLATE_PATH)

    await openFixture(app, page)
    const resetX = await averageDataCircleX(page)

    await nextOpenFile(app, TEMPLATE_PATH)
    const comboReply = await send(page, '套用我刚才那个模板，然后把数据点整体向右移动10像素')
    const finalX = await averageDataCircleX(page)
    const extraAfterTemplate = finalX - templateStateX

    // Cancellation should leave reset canvas untouched and skip the +10 continuation.
    await openFixture(app, page)
    const cancelBefore = await averageDataCircleX(page)
    await nextOpenFile(app, TEMPLATE_PATH, true)
    const cancelReply = await send(page, '套用我刚才那个模板，然后把数据点整体向右移动10像素')
    const cancelAfter = await averageDataCircleX(page)

    const expectedExtra = templateShift / 2
    const result = {
      deepseekModel: ds.model,
      initialTwentyPixelMoveWasReal: Number.isFinite(templateShift) && Math.abs(templateShift) > 5,
      templateWasSaved: templateExists,
      reopenResetCanvas: Math.abs(resetX - baseX) < Math.max(2, Math.abs(templateShift) * 0.15),
      templateAppliedBeforeFollowupMove: Math.abs(extraAfterTemplate - expectedExtra) < Math.max(3, Math.abs(expectedExtra) * 0.45),
      finalDidNotStopAtTemplateState: Math.abs(extraAfterTemplate) > Math.max(2, Math.abs(templateShift) * 0.2),
      cancellationKeptCanvas: Math.abs(cancelAfter - cancelBefore) < 2,
      cancellationStoppedContinuation: /取消|后续步骤没有执行|保持/.test(cancelReply),
      noExecutionFailure: !/(失败|没有形成可验证 action|没有完整落成)/.test(`${shiftReply}\n${saveReply}\n${comboReply}\n${cancelReply}`),
      excerpts: {
        shiftReply: shiftReply.slice(0, 900),
        saveReply: saveReply.slice(0, 900),
        comboReply: comboReply.slice(0, 1200),
        cancelReply: cancelReply.slice(0, 900),
        baseX,
        templateStateX,
        templateShift,
        resetX,
        finalX,
        extraAfterTemplate,
        expectedExtra,
        cancelBefore,
        cancelAfter,
        templatePath: TEMPLATE_PATH,
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel', 'excerpts'].includes(key)).every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    try {
      if (conversationId) {
        const page = await app.firstWindow()
        await page.evaluate((id) => window.vib.removeConversation({ id }), conversationId).catch(() => {})
      }
    } catch {}
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
