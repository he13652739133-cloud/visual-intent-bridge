const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const JIANGMEN_XLSX = path.join(ROOT, 'outcome', '2026-08-24_07-09-57-107_江门外商直接投资描述统计', 'source-data.xlsx')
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

async function nextCancelOpen(app) {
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
  return page.locator('.message.assistant').last().innerText()
}

async function main() {
  if (!fs.existsSync(JIANGMEN_XLSX) || !fs.existsSync(XY_CSV)) throw new Error('missing fixture')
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

    await nextOpenFile(app, JIANGMEN_XLSX)
    const firstReply = await send(page, '换一份数据')
    await page.waitForSelector('.data-preview-card')
    const firstData = await page.locator('.data-preview-card').innerText()

    await nextOpenFile(app, XY_CSV)
    const comboReply = await send(page, '换一份数据，然后做描述统计')
    await page.waitForSelector('.analysis-result-card', { timeout: 120000 })
    const finalData = await page.locator('.data-preview-card').innerText()
    const finalAnalysis = await page.locator('.analysis-result-card').innerText()
    const beforeCancelData = finalData
    const beforeCancelAnalysis = finalAnalysis
    await nextCancelOpen(app)
    const cancelReply = await send(page, '换一份数据，然后做描述统计')
    const afterCancelData = await page.locator('.data-preview-card').innerText()
    const afterCancelAnalysis = await page.locator('.analysis-result-card').innerText()
    const assistantText = await page.locator('.message.assistant').allInnerTexts()

    const result = {
      deepseekModel: ds.model,
      firstAttachUsedJiangmen: /source-data\.xlsx|45/.test(firstData),
      secondAttachSwitchedToXY: /\bx\b/i.test(finalData) && /\by\b/i.test(finalData) && !/source-data\.xlsx|CEIdata/i.test(finalData),
      analysisWasActuallyProduced: /描述|descriptive/i.test(finalAnalysis) && !/分析失败/.test(comboReply),
      analysisUsesNewXYData: /\bx\b/i.test(finalAnalysis + comboReply) && /\by\b/i.test(finalAnalysis + comboReply) && !/45 行样本/.test(finalAnalysis),
      noOldDataAnalysisFailure: !assistantText.some((text) => /本地分析失败/.test(text)),
      didNotGenerateSyntheticInsteadOfAttach: !/自己造|模拟数据|合成数据/.test(comboReply),
      cancelStopsRemainingPlan: /取消/.test(cancelReply) && afterCancelData === beforeCancelData && afterCancelAnalysis === beforeCancelAnalysis,
      excerpts: {
        firstReply: firstReply.slice(0, 500),
        firstData: firstData.slice(0, 700),
        comboReply: comboReply.slice(0, 1200),
        finalData: finalData.slice(0, 700),
        finalAnalysis: finalAnalysis.slice(0, 1200),
        cancelReply: cancelReply.slice(0, 500),
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel','excerpts'].includes(key)).every(([,value]) => value === true)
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
