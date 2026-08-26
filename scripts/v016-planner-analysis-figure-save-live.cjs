const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const XY = path.join(ROOT, 'outcome', '2026-08-24_18-59-18-162_synthetic_xy', 'synthetic_xy.csv')
const SAVED_PROJECT = path.join(ROOT, 'outcome', 'v016-analysis-figure-save-test.vib-project.json')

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

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([A-Za-z]:\\\\[^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function canvasName(page) {
  return (await page.locator('.canvas-head strong').innerText()).trim()
}

async function main() {
  if (!fs.existsSync(EVENT_SVG) || !fs.existsSync(XY)) throw new Error('missing fixture')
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
    await nextOpenFile(app, XY)
    await send(page, '换成这份数据，但先不要动当前图')
    const initialOlsReply = await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card')
    const initialAnalysisCard = await page.locator('.analysis-result-card').innerText()
    const canvasBefore = await canvasName(page)

    await nextSaveFile(app, SAVED_PROJECT)
    const reply = await send(page, '重新估计一次，画出来，然后把项目存一下', 300000)
    let followup = ''
    if (await page.locator('.ai-proposal-card').count()) followup = await send(page, '可以', 300000)
    const combined = `${reply}\n${followup}`
    const generatedPath = extractPath(combined, 'SVG')
    const scriptPath = extractPath(combined, '脚本')
    const figureCode = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const finalAnalysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const canvasAfter = await canvasName(page)
    const saved = fs.existsSync(SAVED_PROJECT) ? JSON.parse(fs.readFileSync(SAVED_PROJECT, 'utf8')) : null
    const sameTurnAnalysisMetaPath = generatedPath ? path.join(path.dirname(generatedPath), 'analysis', 'analysis-meta.json') : ''
    const sameTurnAnalysisMeta = sameTurnAnalysisMetaPath && fs.existsSync(sameTurnAnalysisMetaPath) ? JSON.parse(fs.readFileSync(sameTurnAnalysisMetaPath, 'utf8')) : null

    const result = {
      deepseekModel: ds.model,
      initialOlsWasReal: /分析完成/.test(initialOlsReply) && !/分析失败/.test(initialOlsReply) && /OLS|ols/.test(initialAnalysisCard),
      rerunProducedNewAnalysis: Boolean(sameTurnAnalysisMeta && /^重新估计：/.test(sameTurnAnalysisMeta.title || '') && sameTurnAnalysisMeta.analysisKind === 'ols'),
      newFigureRealAndLoaded: Boolean(generatedPath && fs.existsSync(generatedPath) && canvasAfter === path.basename(generatedPath) && canvasAfter !== canvasBefore),
      figureUsesNewAnalysisArtifactsOnly: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(figureCode) && !/VIB_DATA_PATH/.test(figureCode),
      savedProjectExists: fs.existsSync(SAVED_PROJECT),
      saveHappenedAfterFigure: saved?.source?.filePath === generatedPath,
      savedGenerationIsCurrentFigure: Boolean(saved?.workspace?.generation?.code && /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(saved.workspace.generation.code)),
      excerpts: {
        initialOlsReply: initialOlsReply.slice(0, 900),
        reply: combined.slice(0, 2200),
        canvasBefore,
        canvasAfter,
        generatedPath,
        savedSource: saved?.source?.filePath || '',
        sameTurnAnalysisMeta,
        figureCode: figureCode.slice(0, 1400),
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
