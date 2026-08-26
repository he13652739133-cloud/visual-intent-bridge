const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const XY_CSV = path.join(ROOT, 'outcome', '2026-08-24_16-25-28-684_synthetic_xy', 'synthetic_xy.csv')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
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

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([A-Za-z]:\\\\[^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  if (!fs.existsSync(XY_CSV)) throw new Error('missing XY fixture')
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

    await page.evaluate(() => {
      const original = window.vib.chatAI.bind(window.vib)
      window.__vibChatCount = 0
      window.vib.chatAI = async (...args) => {
        window.__vibChatCount += 1
        return original(...args)
      }
    })

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(180)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, XY_CSV)
    await send(page, '换一份数据')
    await page.waitForSelector('.data-preview-card')

    const canvasBefore = await page.locator('.canvas-head strong').innerText()
    const firstReply = await send(page, '先做描述统计，图先别出，等我说可以再画')
    await page.locator('.ai-proposal-card').waitFor({ state: 'visible', timeout: 2000 }).catch(() => {})
    await page.waitForSelector('.analysis-result-card', { timeout: 120000 })
    const pendingAfterFirst = await page.locator('.ai-proposal-card').count()
    const analysisBeforeConfirm = await page.locator('.analysis-result-card').innerText()
    const canvasAfterFirst = await page.locator('.canvas-head strong').innerText()
    const chatCallsBeforeConfirm = await page.evaluate(() => window.__vibChatCount)

    const confirmReply = await send(page, '可以')
    const chatCallsAfterConfirm = await page.evaluate(() => window.__vibChatCount)
    const pendingAfterConfirm = await page.locator('.ai-proposal-card').count()
    const analysisAfterConfirm = await page.locator('.analysis-result-card').innerText()
    const canvasAfterConfirm = await page.locator('.canvas-head strong').innerText()
    const svgPath = extractPath(confirmReply, 'SVG')
    const scriptPath = extractPath(confirmReply, '脚本')
    const svgExists = Boolean(svgPath && fs.existsSync(svgPath))
    const scriptExists = Boolean(scriptPath && fs.existsSync(scriptPath))
    const script = scriptExists ? fs.readFileSync(scriptPath, 'utf8') : ''

    const result = {
      deepseekModel: ds.model,
      analysisRanBeforeConfirmation: /描述|descriptive/i.test(analysisBeforeConfirm) && !/分析失败/.test(firstReply),
      figureDidNotRunBeforeConfirmation: canvasAfterFirst === canvasBefore && !/SVG：/.test(firstReply),
      figureWasLeftPending: pendingAfterFirst === 1,
      confirmationDidNotCallAiAgain: chatCallsAfterConfirm === chatCallsBeforeConfirm,
      pendingClearedAfterConfirmation: pendingAfterConfirm === 0,
      analysisWasNotRerunOnConfirmation: analysisAfterConfirm === analysisBeforeConfirm,
      figureGeneratedOnlyAfterConfirmation: canvasAfterConfirm !== canvasAfterFirst && svgExists && scriptExists,
      confirmedFigureReadsAnalysisArtifacts: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(script) && !/VIB_DATA_PATH/.test(script),
      excerpts: {
        firstReply: firstReply.slice(0, 1400),
        confirmReply: confirmReply.slice(0, 1600),
        canvasBefore,
        canvasAfterFirst,
        canvasAfterConfirm,
        chatCallsBeforeConfirm,
        chatCallsAfterConfirm,
        svgPath,
        scriptPath,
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
