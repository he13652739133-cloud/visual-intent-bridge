const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-step-confirm-attach-analysis-figure')
const OLD = path.join(FIXTURE_DIR, 'old_ab.csv')
const NEW = path.join(FIXTURE_DIR, 'new_xy.csv')

function topLevelAnalysisMeta() {
  if (!fs.existsSync(OUTCOME)) return []
  return fs.readdirSync(OUTCOME, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(OUTCOME, entry.name, 'analysis-meta.json'))
    .filter((file) => fs.existsSync(file))
    .sort()
}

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
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(OLD, 'a,b\n10,100\n20,200\n30,300\n', 'utf8')
  fs.writeFileSync(NEW, 'x,y\n1,2\n2,4\n3,6\n4,8\n5,10\n', 'utf8')

  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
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

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, OLD)
    await send(page, '换一份数据')
    const oldCard = await page.locator('.data-preview-card').innerText().catch(() => '')

    await page.evaluate(() => {
      const original = window.vib.chatAI.bind(window.vib)
      window.__vibChatCount = 0
      window.vib.chatAI = async (...args) => {
        window.__vibChatCount += 1
        return original(...args)
      }
    })

    const analysisBefore = topLevelAnalysisMeta()
    const canvasBefore = await page.locator('.canvas-head strong').innerText().catch(() => '')
    await nextOpenFile(app, NEW)
    const firstReply = await send(page, '换个表，先做描述统计；图先别出，等我说可以再画')
    const newCard = await page.locator('.data-preview-card').innerText().catch(() => '')
    const analysisAfterFirst = topLevelAnalysisMeta()
    const analysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const pendingAfterFirst = await page.locator('.ai-proposal-card').count()
    const canvasAfterFirst = await page.locator('.canvas-head strong').innerText().catch(() => '')
    const chatCallsBeforeConfirm = await page.evaluate(() => window.__vibChatCount)

    const confirmReply = await send(page, '可以')
    const analysisAfterConfirm = topLevelAnalysisMeta()
    const pendingAfterConfirm = await page.locator('.ai-proposal-card').count()
    const chatCallsAfterConfirm = await page.evaluate(() => window.__vibChatCount)
    const svgPath = extractPath(confirmReply, 'SVG')
    const scriptPath = extractPath(confirmReply, '脚本')
    const figureCode = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''

    const result = {
      deepseekModel: ds.model,
      switchedToNewTableBeforeAnalysis: newCard !== oldCard && /x/.test(newCard) && /y/.test(newCard) && /5\s+10/.test(newCard),
      analysisUsedNewTableBeforeConfirmation: analysisAfterFirst.length === analysisBefore.length + 1 && /x/.test(analysisCard) && /y/.test(analysisCard) && !/\ba\b/.test(analysisCard),
      noFigureBeforeConfirmation: canvasAfterFirst === canvasBefore && !/SVG：/.test(firstReply),
      onlyFigureSuffixRemainedPending: pendingAfterFirst === 1,
      confirmationDidNotCallAiAgain: chatCallsAfterConfirm === chatCallsBeforeConfirm,
      confirmationDidNotRerunAnalysis: JSON.stringify(analysisAfterConfirm) === JSON.stringify(analysisAfterFirst),
      pendingClearedAfterConfirmation: pendingAfterConfirm === 0,
      confirmedFigureWasReal: Boolean(svgPath && fs.existsSync(svgPath)),
      confirmedFigureReadsAnalysisArtifact: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(figureCode),
      confirmedFigureDoesNotReadRawData: !/VIB_DATA_PATH/.test(figureCode),
      excerpts: {
        firstReply: firstReply.slice(0, 1400),
        confirmReply: confirmReply.slice(0, 1600),
        oldCard: oldCard.slice(0, 700),
        newCard: newCard.slice(0, 900),
        analysisCard: analysisCard.slice(0, 1200),
        analysisBeforeCount: analysisBefore.length,
        analysisAfterFirstCount: analysisAfterFirst.length,
        analysisAfterConfirmCount: analysisAfterConfirm.length,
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
