const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const JIANGMEN_XLSX = path.join(ROOT, 'outcome', '2026-08-24_07-09-57-107_江门外商直接投资描述统计', 'source-data.xlsx')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
}

async function waitIdle(page, timeout = 240000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 240000) {
  const before = await page.locator('.message.assistant').count()
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(160)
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

async function canvasName(page) {
  return (await page.locator('.canvas-head strong').innerText()).trim()
}

async function main() {
  if (!fs.existsSync(EVENT_SVG) || !fs.existsSync(JIANGMEN_XLSX)) throw new Error('missing fixture')
  const app = await electron.launch({ args:['.'], cwd:ROOT })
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
    if (!ds?.configured) return console.log(JSON.stringify({ skipped:true, reason:'DeepSeek not configured' }, null, 2))
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(180)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name:/打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))

    const canvas0 = await canvasName(page)
    const edits0 = editCount(await page.locator('.canvas-head').innerText())
    const explainReply = await send(page, '先别动任何东西，解释一下这个图')
    const canvas1 = await canvasName(page)
    const edits1 = editCount(await page.locator('.canvas-head').innerText())

    const editReply = await send(page, '不要生成新的，就调一下当前的，让它更简洁一点')
    const canvas2 = await canvasName(page)
    const edits2 = editCount(await page.locator('.canvas-head').innerText())
    if (edits2 === edits1 && await page.locator('.ai-proposal-card').count()) await send(page, '可以')
    const edits2b = editCount(await page.locator('.canvas-head').innerText())

    const synthReply = await send(page, '别用我的数据，自己造一份 x 和 y 两列、100 行的数据')
    await page.waitForSelector('.data-preview-card')
    const synthDataCard = await page.locator('.data-preview-card').innerText()
    const syntheticDataPath = (String(synthReply || '').match(/[A-Za-z]:\\[^\n\r]+?\.csv\b/i)?.[0] || '').trim()

    const olsReply = await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card')
    const olsCard = await page.locator('.analysis-result-card').innerText()

    const beforeArtifactFigure = await canvasName(page)
    const artifactFigureReply = await send(page, '别重跑，直接拿刚才的结果画')
    const afterArtifactFigure = await canvasName(page)
    const artifactFigurePath = extractPath(artifactFigureReply, 'SVG')
    const artifactFigureScript = extractPath(artifactFigureReply, '脚本')
    const artifactFigureCode = artifactFigureScript && fs.existsSync(artifactFigureScript) ? fs.readFileSync(artifactFigureScript, 'utf8') : ''

    const analysisCardBeforeReestimate = await page.locator('.analysis-result-card').innerText()
    const canvasBeforeReestimate = await canvasName(page)
    const reestimateReply = await send(page, '这个图不对，我要重新估计后再画', 300000)
    const analysisCardAfterReestimate = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const canvasAfterReestimate = await canvasName(page)
    let reestimateFollowup = ''
    if ((analysisCardAfterReestimate === analysisCardBeforeReestimate || canvasAfterReestimate === canvasBeforeReestimate) && await page.locator('.ai-proposal-card').count()) {
      reestimateFollowup = await send(page, '可以', 300000)
    }
    const analysisCardAfterConfirm = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const canvasAfterConfirm = await canvasName(page)
    const reestimateFigurePath = extractPath(`${reestimateReply}\n${reestimateFollowup}`, 'SVG')

    const beforeExplainAnalysisCard = analysisCardAfterConfirm
    const beforeExplainCanvas = await canvasName(page)
    const explainAnalysisReply = await send(page, '刚才的回归先别动，解释一下为什么 x 会显著')
    const afterExplainAnalysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const afterExplainCanvas = await canvasName(page)

    const rerunBefore = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const rerunReply = await send(page, '再跑一遍刚才那个')
    const rerunAfter = await page.locator('.analysis-result-card').innerText().catch(() => '')

    const currentCanvasBeforeReplaceData = await canvasName(page)
    await nextOpenFile(app, JIANGMEN_XLSX)
    const replaceDataReply = await send(page, '换一份数据，但不要动当前图')
    await page.waitForTimeout(250)
    const dataAfterReplace = await page.locator('.data-preview-card').innerText().catch(() => '')
    const currentCanvasAfterReplaceData = await canvasName(page)

    if (!syntheticDataPath || !fs.existsSync(syntheticDataPath)) throw new Error(`missing generated synthetic fixture: ${syntheticDataPath}`)
    const beforeDeferredCanvas = await canvasName(page)
    const beforeDeferredAnalysis = await page.locator('.analysis-result-card').innerText().catch(() => '')
    await nextOpenFile(app, syntheticDataPath)
    const replaceThenDescribeReply = await send(page, '换一份数据，然后做描述统计', 300000)
    const afterDeferredData = await page.locator('.data-preview-card').innerText().catch(() => '')
    const afterDeferredAnalysis = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const afterDeferredCanvas = await canvasName(page)

    const result = {
      deepseekModel: ds.model,
      explainOnlyDidNotChangeCanvas: canvas1 === canvas0 && edits1 === edits0,
      explainOnlyDidNotClaimExecution: !/(已完成：|图已经生成|分析完成|数据处理完成)/.test(explainReply),
      currentEditPreservedCanvas: canvas2 === canvas1,
      currentEditActuallyApplied: edits2b > edits1,
      syntheticXYCreated: /\bx\b/i.test(synthDataCard) && /\by\b/i.test(synthDataCard),
      genericRegressionIsRealOls: /分析完成/.test(olsReply) && !/分析失败|PanelOLS|Fixed Effects Regression/i.test(olsReply) && /OLS/.test(olsReply) && /y\s*~\s*x/i.test(olsReply),
      genericRegressionResultCardIsOls: /OLS|ols/i.test(olsCard) && /x/i.test(olsCard),
      noRerunFigureChangedCanvas: afterArtifactFigure !== beforeArtifactFigure,
      noRerunFigureRealArtifactOnly: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(artifactFigureCode) && !/VIB_DATA_PATH/.test(artifactFigureCode),
      reestimateThenDrawProducedNewAnalysis: analysisCardAfterConfirm !== analysisCardBeforeReestimate && !/分析失败/.test(reestimateReply + reestimateFollowup),
      reestimateThenDrawChangedCanvas: Boolean(reestimateFigurePath && fs.existsSync(reestimateFigurePath) && reestimateFigurePath !== artifactFigurePath && canvasAfterConfirm === path.basename(reestimateFigurePath)),
      explanationAfterAnalysisDidNotRerun: afterExplainAnalysisCard === beforeExplainAnalysisCard,
      explanationAfterAnalysisDidNotChangeCanvas: afterExplainCanvas === beforeExplainCanvas,
      explanationAfterAnalysisDidNotClaimExecution: !/(分析完成|图已经生成|数据处理完成)/.test(explainAnalysisReply),
      rerunActuallyProducedNewAnalysis: /分析完成/.test(rerunReply) && !/分析失败/.test(rerunReply) && rerunAfter !== rerunBefore,
      replaceDataUsedFilePicker: /source-data\.xlsx|45|46/.test(dataAfterReplace),
      replaceDataDidNotChangeCanvas: currentCanvasAfterReplaceData === currentCanvasBeforeReplaceData,
      replaceDataDidNotGenerateSynthetic: !/synthetic|模拟数据|合成数据/.test(replaceDataReply),
      replaceThenDescribeSwitchedToNewData: /\bx\b/i.test(afterDeferredData) && /\by\b/i.test(afterDeferredData) && /100/.test(afterDeferredData),
      replaceThenDescribeProducedNewAnalysis: afterDeferredAnalysis !== beforeDeferredAnalysis && /描述|descriptive/i.test(afterDeferredAnalysis) && !/分析失败/.test(replaceThenDescribeReply),
      replaceThenDescribeUsedSelectedXY: /\bx\b/i.test(replaceThenDescribeReply + afterDeferredAnalysis) && /\by\b/i.test(replaceThenDescribeReply + afterDeferredAnalysis) && !/45 行样本/.test(afterDeferredAnalysis),
      replaceThenDescribePreservedCanvas: afterDeferredCanvas === beforeDeferredCanvas,
      excerpts: {
        explainReply: explainReply.slice(0,500),
        editReply: editReply.slice(0,500),
        synthReply: synthReply.slice(0,500),
        olsReply: olsReply.slice(0,700),
        artifactFigureReply: artifactFigureReply.slice(0,700),
        reestimateReply: reestimateReply.slice(0,700),
        reestimateFollowup: reestimateFollowup.slice(0,500),
        explainAnalysisReply: explainAnalysisReply.slice(0,500),
        rerunReply: rerunReply.slice(0,700),
        replaceDataReply: replaceDataReply.slice(0,500),
        replaceThenDescribeReply: replaceThenDescribeReply.slice(0,900),
        replaceThenDescribeAnalysis: afterDeferredAnalysis.slice(0,900),
      },
    }
    const required = Object.entries(result).filter(([key]) => !['deepseekModel','excerpts'].includes(key))
    result.passed = required.every(([,value]) => value === true)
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

main().catch((error)=>{ console.error(error); process.exit(1) })
