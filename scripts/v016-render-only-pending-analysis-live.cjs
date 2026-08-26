const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-render-only-pending-analysis')
const XY = path.join(FIXTURE_DIR, 'xy.csv')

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
  const match = String(text || '').match(new RegExp(`${label}：([^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(XY, 'x,y\n1,2.1\n2,4.2\n3,6.2\n4,8.1\n5,10.2\n6,12.1\n', 'utf8')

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
    const ds = status.providers.find((provider) => provider.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, XY)
    await send(page, '换一份数据')

    const readinessReply = await send(page, '生成系数图')
    const noAnalysisBefore = await page.locator('.analysis-result-card').count() === 0
    const canvasBefore = await page.locator('.canvas-head strong').innerText().catch(() => '')

    const analysisReply = await send(page, '跑个回归')
    await page.waitForSelector('.analysis-result-card', { timeout: 120000 })
    const analysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const canvasAfterAnalysis = await page.locator('.canvas-head strong').innerText().catch(() => '')

    const continueReply = await send(page, '继续')
    const svgPath = extractPath(continueReply, 'SVG')
    const scriptPath = extractPath(continueReply, '脚本')
    const figureCode = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const metaPath = svgPath ? path.join(path.dirname(svgPath), 'figure-meta.json') : ''
    const meta = metaPath && fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null

    const result = {
      deepseekModel: ds.model,
      rawDataBlockedBeforeFigure: /等待分析结果/.test(readinessReply) && /term/.test(readinessReply) && /estimate/.test(readinessReply),
      readinessWasNotSemanticAmbiguity: /语义完整度：100%/.test(readinessReply),
      noAnalysisOrFigureBeforeUserAsked: noAnalysisBefore && !/SVG：/.test(readinessReply),
      analysisRequestPassedThroughPendingGrill: /分析完成/.test(analysisReply) && /OLS|ols/i.test(analysisCard),
      pendingFigureDidNotRunDuringAnalysis: canvasAfterAnalysis === canvasBefore && !/SVG：/.test(analysisReply),
      continueGeneratedWithoutRestatingFigure: Boolean(svgPath && fs.existsSync(svgPath)),
      continuedFigureUsesAnalysisArtifact: /VIB_ANALYSIS_(?:CSV|TEXT|JSON|DIR)/.test(figureCode) && !/VIB_DATA_PATH/.test(figureCode),
      continuedFigureIsCoefficientContract: meta?.semanticContract?.kind === 'coefficient'
        && meta?.figureSpec?.kind === 'coefficient'
        && meta?.figureSpec?.source === 'analysis-artifact'
        && meta?.figureSpec?.renderMode === 'render-only'
        && meta?.figureSpec?.uncertainty?.axis === 'x',
      continuedFigureIsRenderOnly: !/\.groupby\s*\(|\.agg\s*\(|\.(?:mean|std|sem)\s*\(|\b(?:statsmodels|OLS|GLM)\b|\.fit\s*\(/i.test(figureCode),
      excerpts: {
        readinessReply: readinessReply.slice(0, 1400),
        analysisReply: analysisReply.slice(0, 1400),
        continueReply: continueReply.slice(0, 1600),
        svgPath,
        figureCode: figureCode.slice(0, 2200),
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
