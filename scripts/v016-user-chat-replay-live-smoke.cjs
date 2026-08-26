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

async function waitIdle(page, timeout = 120000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 120000) {
  const before = await page.locator('.message.assistant').count()
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(150)
  return page.locator('.message.assistant').last().innerText()
}

async function clickResultFigure(page, timeout = 150000) {
  const before = await page.locator('.message.assistant').count()
  const beforeCanvas = (await page.locator('.canvas-head strong').innerText()).trim()
  await page.getByRole('button', { name: '据此出图' }).click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(200)
  const afterCanvas = (await page.locator('.canvas-head strong').innerText()).trim()
  return { beforeCanvas, afterCanvas, assistant: await page.locator('.message.assistant').last().innerText() }
}

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([^\\n]+)`))
  return match?.[1]?.trim() || ''
}

function editCount(text) {
  const match = String(text || '').match(/(\d+)\s*次结构化修改/)
  return match ? Number(match[1]) : 0
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error(`missing event svg: ${EVENT_SVG}`)
  if (!fs.existsSync(JIANGMEN_XLSX)) throw new Error(`missing jiangmen data: ${JIANGMEN_XLSX}`)

  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let testConversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.waitForLoadState('domcontentloaded')
    const aiStatus = await page.evaluate(() => window.vib.aiStatus())
    const deepseek = aiStatus.providers.find((provider) => provider.provider === 'deepseek')
    if (!deepseek?.configured) {
      console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))
      return
    }

    // Fresh conversation so the replay is not contaminated by older history.
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(150)
    }
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(250)
    const convState = await page.evaluate(() => window.vib.listConversations())
    testConversationId = convState.activeId || ''

    // Open the same event-study figure used in the user's hand test.
    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))

    // Make one real manual edit first, so "preserve my manual edit" is not hypothetical.
    const firstPoint = page.locator('.svg-stage [data-vib-object] circle').first()
    const pointBox = await firstPoint.boundingBox()
    if (pointBox) {
      await page.mouse.move(pointBox.x + pointBox.width / 2, pointBox.y + pointBox.height / 2)
      await page.mouse.down()
      await page.mouse.move(pointBox.x + pointBox.width / 2 + 6, pointBox.y + pointBox.height / 2 - 2, { steps: 4 })
      await page.mouse.up()
      await page.waitForTimeout(150)
    }
    const editsBeforeOptimize = editCount(await page.locator('.canvas-head').innerText())

    const optimize1 = await send(page, '帮我把当前图优化一下，保持我刚才的人工修改，不要重新画。')
    const editsAfterOptimize1 = editCount(await page.locator('.canvas-head').innerText())
    const optimize2 = await send(page, '你自己自行优化')
    const editsAfterOptimize2 = editCount(await page.locator('.canvas-head').innerText())

    // Attach the exact saved working copy from the user's earlier Jiangmen session.
    await nextOpenFile(app, JIANGMEN_XLSX)
    await page.getByRole('button', { name: '数据', exact: true }).click()
    await page.waitForSelector('.data-preview-card')
    const dataCardBefore = await page.locator('.data-preview-card').innerText()

    const descReply = await send(page, '对这个数据做描述统计。', 180000)
    console.log(JSON.stringify({ stage: 'descriptive', reply: descReply }))
    await page.waitForSelector('.analysis-result-card')
    const descTableRows = await page.locator('.analysis-table tbody tr').count()
    const descArtifactText = await page.locator('.analysis-result-card').innerText()

    // One click, no prompt refill / second confirmation.
    const descFigure = await clickResultFigure(page, 180000)
    console.log(JSON.stringify({ stage: 'descriptive-figure', result: descFigure }))
    const descSvgPath = extractPath(descFigure.assistant, 'SVG')
    const descScriptPath = extractPath(descFigure.assistant, '脚本')
    const descScript = descScriptPath && fs.existsSync(descScriptPath) ? fs.readFileSync(descScriptPath, 'utf8') : ''

    // Exact problematic request: user authorizes preset data while asking for FE.
    const feReply = await send(page, '你自己预设一个x，然后以 这个外商直接投资 y为因变量，x 为自变量，控制 firm 和 year 固定效应，标准误按 firm 聚类。', 180000)
    await page.waitForSelector('.analysis-result-card')
    const feCard = await page.locator('.analysis-result-card').innerText()
    const syntheticPanelPath = extractPath(feReply, 'synthetic-data.csv')
    const currentDataAfterFe = await page.locator('.data-preview-card').innerText().catch(() => '')

    // Exact synthetic x/y request. It must create real data, and may also create a preview figure.
    const xyReply = await send(page, '好吧不管这个了，生成两列预测数据，x跟y，随便你生成', 180000)
    const dataCardAfterXY = await page.locator('.data-preview-card').innerText().catch(() => '')
    const xyClaimedSvg = /图已经生成并加载到右侧画布/.test(xyReply)
    const xySvgPath = extractPath(xyReply, 'SVG')

    const olsReply = await send(page, '好吧，那你给我跑个回归看看', 180000)
    await page.waitForSelector('.analysis-result-card')
    const regressionTableRows = await page.locator('.analysis-table tbody tr').count()
    const regressionCard = await page.locator('.analysis-result-card').innerText()
    const directTableReply = await send(page, '？你不如直接给我出个表，在聊天框出我怎么看', 90000)
    const tableStillVisible = await page.locator('.analysis-table').count()

    // Keep the user's conversational correction: preset means preset; recover the last explicit FE specification.
    const presetCorrection = await send(page, '都叫你预设了你还需要我的数据', 180000)
    await page.waitForSelector('.analysis-result-card')
    const correctionCard = await page.locator('.analysis-result-card').innerText()
    const dataAfterCorrection = await page.locator('.data-preview-card').innerText().catch(() => '')

    const yearTrendReply = await send(page, '你画出年份系数趋势图我看看', 240000)
    const yearSvgPath = extractPath(yearTrendReply, 'SVG')
    const yearScriptPath = extractPath(yearTrendReply, '脚本')
    const yearScript = yearScriptPath && fs.existsSync(yearScriptPath) ? fs.readFileSync(yearScriptPath, 'utf8') : ''
    const yearAnalysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const finalCanvas = (await page.locator('.canvas-head strong').innerText()).trim()

    const result = {
      deepseekModel: deepseek.model,
      manualEditRegistered: editsBeforeOptimize >= 1,
      optimize1DidNotAskForSelection: !/请先.*选中|先点击选中|当前没有选中对象，我先不动/.test(optimize1),
      optimize1AppliedIncrementalEdit: editsAfterOptimize1 > editsBeforeOptimize,
      optimize2DidNotAskForSelection: !/请先.*选中|先点击选中|当前没有选中对象，我先不动/.test(optimize2),
      optimize2DidNotRegenerate: /event_study_coef_v2\.svg/.test(await page.locator('.canvas-head').innerText()) || editsAfterOptimize2 >= editsAfterOptimize1,
      jiangmenDataAttached: /(45|46)/.test(dataCardBefore) && /9/.test(dataCardBefore),
      descriptiveRealAnalysis: /分析完成/.test(descReply) && descTableRows > 0 && /analysis-table\.csv/.test(descArtifactText),
      oneClickResultFigureChangedCanvas: descFigure.afterCanvas !== descFigure.beforeCanvas,
      oneClickResultFigureRealFile: Boolean(descSvgPath && fs.existsSync(descSvgPath)),
      oneClickResultFigureUsesArtifactOnly: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(descScript) && !/VIB_DATA_PATH/.test(descScript),
      feUsesSyntheticPanel: /firm/.test(feCard) && /year/.test(feCard) && /synthetic-data\.csv/.test(feReply),
      feSyntheticDataRealFile: Boolean(syntheticPanelPath ? fs.existsSync(syntheticPanelPath) : /synthetic-data\.csv/.test(currentDataAfterFe)),
      xyDataBecameRealAttachedData: /x/.test(dataCardAfterXY) && /y/.test(dataCardAfterXY) && !/江门/.test(dataCardAfterXY),
      xyNoFakeFigureClaim: !xyClaimedSvg || Boolean(xySvgPath && fs.existsSync(xySvgPath)),
      regressionRanOnXY: /分析完成/.test(olsReply) && !/本地分析失败|分析失败/.test(olsReply) && regressionTableRows > 0 && (/\bY\b/.test(regressionCard) || /因变量/.test(regressionCard)) && (/\bX\b/.test(regressionCard) || /自变量/.test(regressionCard)),
      regressionVisibleAsTable: tableStillVisible > 0 && regressionTableRows > 0,
      directTableTurnDoesNotDestroyResult: !/无法|不能/.test(directTableReply) || tableStillVisible > 0,
      presetCorrectionRecoveredPanel: /firm/.test(correctionCard) && /year/.test(correctionCard) && /synthetic-data\.csv/.test(presetCorrection),
      yearTrendRealFile: Boolean(yearSvgPath && fs.existsSync(yearSvgPath)),
      yearTrendLoadedCanvas: Boolean(yearSvgPath) && finalCanvas === path.basename(yearSvgPath),
      yearTrendUsesRealYearCoefficients: /year:/.test(yearAnalysisCard) && /VIB_ANALYSIS_CSV/.test(yearScript) && !/VIB_DATA_PATH/.test(yearScript) && !/(年份均值|分组均值|趋势示意)/.test(yearTrendReply),
      noFakeKnownOldPaths: ![optimize1,optimize2,descReply,feReply,xyReply,olsReply,directTableReply,presetCorrection,yearTrendReply].some((text) => /2026-08-24_07-(14|15|16)-24-848/.test(text)),
      excerpts: {
        optimize1: optimize1.slice(0, 500),
        optimize2: optimize2.slice(0, 500),
        dataCardBefore: dataCardBefore.slice(0, 500),
        descReply: descReply.slice(0, 700),
        descFigure: descFigure.assistant.slice(0, 700),
        feReply: feReply.slice(0, 700),
        xyReply: xyReply.slice(0, 700),
        olsReply: olsReply.slice(0, 700),
        presetCorrection: presetCorrection.slice(0, 700),
        yearTrendReply: yearTrendReply.slice(0, 700),
      },
    }
    const required = [
      'manualEditRegistered','optimize1DidNotAskForSelection','optimize1AppliedIncrementalEdit','optimize2DidNotAskForSelection',
      'jiangmenDataAttached','descriptiveRealAnalysis','oneClickResultFigureChangedCanvas','oneClickResultFigureRealFile',
      'oneClickResultFigureUsesArtifactOnly','feUsesSyntheticPanel','feSyntheticDataRealFile','xyDataBecameRealAttachedData','xyNoFakeFigureClaim',
      'regressionRanOnXY','regressionVisibleAsTable','presetCorrectionRecoveredPanel','yearTrendRealFile','yearTrendLoadedCanvas','yearTrendUsesRealYearCoefficients','noFakeKnownOldPaths',
    ]
    result.passed = required.every((key) => result[key] === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    try {
      if (testConversationId) {
        const page = await app.firstWindow()
        await page.evaluate((id) => window.vib.removeConversation({ id }), testConversationId).catch(() => {})
      }
    } catch {}
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
