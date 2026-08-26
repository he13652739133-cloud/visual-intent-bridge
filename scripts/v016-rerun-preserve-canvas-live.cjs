const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-rerun-preserve-canvas')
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

async function main() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(XY, 'x,y\n1,2.1\n2,4.2\n3,6.2\n4,8.1\n5,10.2\n6,12.1\n', 'utf8')
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')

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

    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    await nextOpenFile(app, XY)
    await send(page, '换一份数据')
    const olsReply = await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card', { timeout: 120000 })

    const canvasBefore = (await page.locator('.canvas-head strong').innerText()).trim()
    const editsBefore = await page.locator('.canvas-head').innerText()
    const analysisBefore = topLevelAnalysisMeta()
    const rerunReply = await send(page, '这个图先留着，前面的模型再跑一次')
    const analysisAfter = topLevelAnalysisMeta()
    const canvasAfter = (await page.locator('.canvas-head strong').innerText()).trim()
    const editsAfter = await page.locator('.canvas-head').innerText()

    const result = {
      deepseekModel: ds.model,
      initialOlsWasReal: /分析完成/.test(olsReply),
      rerunProducedExactlyOneNewAnalysis: analysisAfter.length === analysisBefore.length + 1,
      rerunDidNotGenerateFigure: !/图已经生成|SVG：/.test(rerunReply),
      canvasWasPreserved: canvasAfter === canvasBefore,
      canvasEditStateWasPreserved: editsAfter === editsBefore,
      noExecutionFailure: !/(本地分析失败|分析失败|本地出图失败)/.test(rerunReply),
      excerpts: {
        olsReply: olsReply.slice(0, 900),
        rerunReply: rerunReply.slice(0, 1400),
        canvasBefore,
        canvasAfter,
        analysisBeforeCount: analysisBefore.length,
        analysisAfterCount: analysisAfter.length,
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
