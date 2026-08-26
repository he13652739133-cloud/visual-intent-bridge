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

async function waitIdle(page, timeout = 180000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 180000) {
  const before = await page.locator('.message.assistant').count()
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(120)
  return page.locator('.message.assistant').last().innerText()
}

function editCount(text) {
  const match = String(text || '').match(/(\d+)\s*次结构化修改/)
  return match ? Number(match[1]) : 0
}

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error(`missing fixture: ${EVENT_SVG}`)
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(25000)
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(150)
    }
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) {
      console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))
      return
    }
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(200)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const canvasBeforeEdit = (await page.locator('.canvas-head strong').innerText()).trim()
    const editsBefore = editCount(await page.locator('.canvas-head').innerText())
    const ambiguousEditReply = await send(page, '你看着弄一下')
    const proposalVisible = await page.locator('.ai-proposal-card').count()
    let ambiguousEditConfirmReply = ''
    if (editCount(await page.locator('.canvas-head').innerText()) === editsBefore && proposalVisible) {
      ambiguousEditConfirmReply = await send(page, '可以')
    }
    const canvasAfterEdit = (await page.locator('.canvas-head strong').innerText()).trim()
    const editsAfter = editCount(await page.locator('.canvas-head').innerText())

    const dataReply = await send(page, '生成两列预测数据 x 和 y，100 行，随便你生成')
    await page.waitForSelector('.data-preview-card')
    const dataCardText = await page.locator('.data-preview-card').innerText()
    const analysisReply = await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card')

    const canvasBeforeFigure = (await page.locator('.canvas-head strong').innerText()).trim()
    const ambiguousFigureReply = await send(page, '按刚才那个来个图', 240000)
    const canvasAfterFigure = (await page.locator('.canvas-head strong').innerText()).trim()
    const figurePath = extractPath(ambiguousFigureReply, 'SVG')
    const figureScript = extractPath(ambiguousFigureReply, '脚本')
    const scriptText = figureScript && fs.existsSync(figureScript) ? fs.readFileSync(figureScript, 'utf8') : ''

    const canvasBeforeQuestion = (await page.locator('.canvas-head strong').innerText()).trim()
    const editsBeforeQuestion = editCount(await page.locator('.canvas-head').innerText())
    const questionReply = await send(page, '为什么这个置信区间这么宽？')
    const canvasAfterQuestion = (await page.locator('.canvas-head strong').innerText()).trim()
    const editsAfterQuestion = editCount(await page.locator('.canvas-head').innerText())

    const result = {
      deepseekModel: ds.model,
      ambiguousEditOfferedExecutablePlan: editsAfter > editsBefore || proposalVisible > 0,
      ambiguousEditResolvedAfterNaturalConfirm: editsAfter > editsBefore,
      ambiguousEditDidNotRegenerate: canvasAfterEdit === canvasBeforeEdit,
      ambiguousEditDidNotAskForSelection: !/请先.*选中|先点击选中|当前没有选中对象，我先不动/.test(ambiguousEditReply),
      syntheticDataCreated: /x/.test(dataCardText) && /y/.test(dataCardText),
      analysisReal: /分析完成/.test(analysisReply),
      ambiguousFigureChangedCanvas: canvasAfterFigure !== canvasBeforeFigure,
      ambiguousFigureRealFile: Boolean(figurePath && fs.existsSync(figurePath)),
      ambiguousFigureUsesAnalysisArtifact: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(scriptText) && !/VIB_DATA_PATH/.test(scriptText),
      questionDidNotChangeCanvas: canvasAfterQuestion === canvasBeforeQuestion,
      questionDidNotEdit: editsAfterQuestion === editsBeforeQuestion,
      questionDidNotClaimExecution: !/(图已经生成|分析完成|数据处理完成|已完成：)/.test(questionReply),
      excerpts: {
        ambiguousEditReply: ambiguousEditReply.slice(0, 700),
        ambiguousEditConfirmReply: ambiguousEditConfirmReply.slice(0, 700),
        dataReply: dataReply.slice(0, 500),
        ambiguousFigureReply: ambiguousFigureReply.slice(0, 700),
        questionReply: questionReply.slice(0, 700),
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
