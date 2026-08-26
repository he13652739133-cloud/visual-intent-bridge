const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-planner-chain')
const DIRTY_CSV = path.join(FIXTURE_DIR, 'dirty_xy.csv')

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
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
  await page.waitForTimeout(220)
  return page.locator('.message.assistant').last().innerText()
}

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(DIRTY_CSV, 'x,y\n1,2\n2,4\n2,4\n3,\n4,8\n5,10\n', 'utf8')
  const originalHash = sha256(DIRTY_CSV)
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

    const canvasBefore = (await page.locator('.canvas-head strong').innerText().catch(() => '')).trim()
    await nextOpenFile(app, DIRTY_CSV)
    const reply = await send(page, '换一份数据，先去掉缺失行和重复行，再做描述统计，最后把结果画出来', 300000)
    await page.waitForSelector('.analysis-result-card', { timeout:120000 })
    const dataCard = await page.locator('.data-preview-card').innerText().catch(() => '')
    const analysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const allAssistant = await page.locator('.message.assistant').allInnerTexts()
    const combined = allAssistant.join('\n')
    const svgPath = extractPath(combined, 'SVG')
    const scriptPath = extractPath(combined, '脚本')
    const script = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const canvasAfter = (await page.locator('.canvas-head strong').innerText().catch(() => '')).trim()

    const result = {
      deepseekModel: ds.model,
      originalFileUnchanged: sha256(DIRTY_CSV) === originalHash,
      cleanedDataMounted: /\bx\b/i.test(dataCard) && /\by\b/i.test(dataCard) && !/3\t\s*$/.test(dataCard),
      analysisCompleted: /描述|descriptive/i.test(analysisCard) && !/本地分析失败|分析失败/.test(combined),
      analysisUsesCleanedRows: /\b4\b/.test(analysisCard) || /n[^\n]*4/i.test(analysisCard),
      figureRealFile: Boolean(svgPath && fs.existsSync(svgPath)),
      figureLoadedCanvas: Boolean(svgPath && canvasAfter === path.basename(svgPath)),
      figureUsesAnalysisArtifactsOnly: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(script) && !/VIB_DATA_PATH/.test(script),
      noFakeExecution: !/本地数据处理失败|本地分析失败|本地出图失败/.test(combined),
      excerpts: {
        reply: reply.slice(0, 1000),
        dataCard: dataCard.slice(0, 900),
        analysisCard: analysisCard.slice(0, 1200),
        finalAssistant: allAssistant.slice(-4),
        figureScript: script.slice(0, 900),
        canvasBefore,
        canvasAfter,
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
