const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
}

async function nextOpenCanceled(app) {
  await app.evaluate(({ dialog }) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: true, filePaths: [] }
    }
  })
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
  const messages = await page.locator('.message.assistant').allInnerTexts()
  return messages.slice(before).join('\n---\n')
}

async function canvasName(page) {
  return (await page.locator('.canvas-head strong').innerText()).trim()
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(120)
    }
    const aiStatus = await page.evaluate(() => window.vib.aiStatus())
    const ds = aiStatus.providers.find((p) => p.provider === 'deepseek')
    const vision = await page.evaluate(() => window.vib.visionStatus())
    if (!ds?.configured || !vision?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'AI or Vision not configured', ai: Boolean(ds?.configured), vision: Boolean(vision?.configured) }, null, 2))

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''
    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const canvasBefore = await canvasName(page)

    await nextOpenFile(app, EVENT_SVG)
    const reply = await send(page, '换一张参考图，然后按这张新参考图质检当前图', 300000)
    const canvasAfter = await canvasName(page)
    const reviewCard = await page.locator('.visual-review-card').innerText().catch(() => '')

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || conversationId
    const cancelCanvasBefore = await canvasName(page)
    await nextOpenCanceled(app)
    const cancelReply = await send(page, '换一张参考图，然后按它质检当前图', 300000)
    const cancelCanvasAfter = await canvasName(page)
    const reviewCardsAfterCancel = await page.locator('.visual-review-card').count()

    const result = {
      deepseekModel: ds.model,
      visionModel: vision.model,
      newReferenceWasActuallyObserved: /已经观察参考图/.test(reply) && /event_study_coef_v2\.svg/.test(reply),
      reviewUsedSameTurnReference: /视觉质检完成/.test(reply) && !/先挂一张参考图/.test(reply) && Boolean(reviewCard),
      reviewDidNotChangeCanvas: canvasAfter === canvasBefore,
      cancelStopsLaterReview: /已取消更换参考图/.test(cancelReply) && !/视觉质检完成/.test(cancelReply) && reviewCardsAfterCancel === 0 && cancelCanvasAfter === cancelCanvasBefore,
      excerpts: {
        reply: reply.slice(0, 2600),
        reviewCard: reviewCard.slice(0, 1400),
        cancelReply: cancelReply.slice(0, 1200),
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel', 'visionModel', 'excerpts'].includes(key)).every(([, value]) => value === true)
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
