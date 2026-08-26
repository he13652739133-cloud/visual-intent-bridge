const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const SAVED_PROJECT = path.join(ROOT, 'outcome', 'v016-save-before-generate-test.vib-project.json')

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

async function nextSaveCanceled(app) {
  await app.evaluate(({ dialog }) => {
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original
      return { canceled: true }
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
  return page.locator('.message.assistant').last().innerText()
}

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([A-Za-z]:\\\\[^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function canvasName(page) {
  return (await page.locator('.canvas-head strong').innerText()).trim()
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  try { fs.unlinkSync(SAVED_PROJECT) } catch {}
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
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const originalCanvas = await canvasName(page)

    await nextSaveFile(app, SAVED_PROJECT)
    const reply = await send(page, '先把当前项目保存下来，再另外生成一张简单散点图，数据直接在绘图代码里自己预设，当前这张保留')
    let followup = ''
    if (await page.locator('.ai-proposal-card').count()) followup = await send(page, '可以')
    const combined = `${reply}\n${followup}`
    const generatedPath = extractPath(combined, 'SVG')
    const generatedCanvas = await canvasName(page)
    const saved = fs.existsSync(SAVED_PROJECT) ? JSON.parse(fs.readFileSync(SAVED_PROJECT, 'utf8')) : null

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || conversationId
    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const beforeCancelCanvas = await canvasName(page)
    await nextSaveCanceled(app)
    const cancelReply = await send(page, '先把当前项目保存下来，再另外生成一张简单散点图，数据直接在绘图代码里自己预设，当前这张保留')
    let cancelFollowup = ''
    if (await page.locator('.ai-proposal-card').count()) cancelFollowup = await send(page, '可以')
    const afterCancelCanvas = await canvasName(page)
    const cancelCombined = `${cancelReply}\n${cancelFollowup}`

    const result = {
      deepseekModel: ds.model,
      savedProjectExists: fs.existsSync(SAVED_PROJECT),
      savedProjectStillPointsToOldCanvas: saved?.source?.filePath === EVENT_SVG,
      generationHappenedAfterSave: Boolean(generatedPath && fs.existsSync(generatedPath) && generatedCanvas === path.basename(generatedPath) && generatedCanvas !== originalCanvas),
      cancelStopsLaterGeneration: afterCancelCanvas === beforeCancelCanvas && /已取消保存项目/.test(cancelCombined) && !/图已经生成并加载/.test(cancelCombined),
      excerpts: {
        originalCanvas,
        generatedCanvas,
        savedSource: saved?.source?.filePath || '',
        reply: combined.slice(0, 1800),
        cancelReply: cancelCombined.slice(0, 1200),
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
    try { fs.unlinkSync(SAVED_PROJECT) } catch {}
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
