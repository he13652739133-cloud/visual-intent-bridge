const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-no-rerun-artifact')
const XY = path.join(FIXTURE_DIR, 'xy.csv')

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
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))

    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, XY)
    await send(page, '换一份数据')
    const olsReply = await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card', { timeout: 120000 })
    const analysisBefore = topLevelAnalysisMeta()
    const analysisCardBefore = await page.locator('.analysis-result-card').innerText().catch(() => '')

    const figureReply = await send(page, '别重跑，直接拿刚才的结果画')
    const analysisAfter = topLevelAnalysisMeta()
    const analysisCardAfter = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const svgPath = extractPath(figureReply, 'SVG')
    const scriptPath = extractPath(figureReply, '脚本')
    const figureCode = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''

    const result = {
      deepseekModel: ds.model,
      initialOlsWasReal: /分析完成/.test(olsReply) && /OLS|ols/.test(analysisCardBefore),
      noNewTopLevelAnalysisWasCreated: JSON.stringify(analysisAfter) === JSON.stringify(analysisBefore),
      analysisCardWasReused: analysisCardAfter === analysisCardBefore,
      figureWasReal: Boolean(svgPath && fs.existsSync(svgPath)),
      figureReadsExistingArtifacts: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(figureCode),
      figureDoesNotReadRawData: !/VIB_DATA_PATH/.test(figureCode),
      noAnalysisFailure: !/(本地分析失败|分析失败)/.test(figureReply),
      excerpts: {
        olsReply: olsReply.slice(0, 1000),
        figureReply: figureReply.slice(0, 1200),
        analysisBeforeCount: analysisBefore.length,
        analysisAfterCount: analysisAfter.length,
        svgPath,
        scriptPath,
        figureCode: figureCode.slice(0, 1600),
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
