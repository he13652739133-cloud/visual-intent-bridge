const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-deterministic-emitter-customization')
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

    const customReply = await send(page, '别重跑，直接拿刚才结果画成系数图，系数点和95%置信区间都用纯红色 #ff0000')
    const analysisAfter = topLevelAnalysisMeta()
    const svgPath = extractPath(customReply, 'SVG')
    const scriptPath = extractPath(customReply, '脚本')
    const metaPath = extractPath(customReply, '元数据')
    const code = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const svg = svgPath && fs.existsSync(svgPath) ? fs.readFileSync(svgPath, 'utf8') : ''
    const meta = metaPath && fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null
    const manifestPath = svgPath ? path.join(path.dirname(svgPath), 'artifact-manifest.json') : ''
    const manifest = manifestPath && fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null
    const ledgerPath = manifest?.runId ? path.join(OUTCOME, '.runs', `${String(manifest.runId).replace(/^run:/, '')}.json`) : ''
    const ledger = ledgerPath && fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : null
    const figureLedgerStep = ledger?.steps?.find((step) => step.stepId === manifest?.stepId && step.operation === 'generate-figure')

    const redInCodeOrSvg = /#ff0000|\bred\b/i.test(code) || /#ff0000|rgb\(255\s*,\s*0\s*,\s*0\)|\bred\b/i.test(svg)
    const result = {
      deepseekModel: ds.model,
      initialOlsWasReal: /分析完成/.test(olsReply),
      customizationStillUsesExistingAnalysis: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(code) && !/VIB_DATA_PATH/.test(code),
      customizationDidNotReestimate: JSON.stringify(analysisAfter) === JSON.stringify(analysisBefore),
      customFigureWasGenerated: Boolean(svgPath && fs.existsSync(svgPath) && scriptPath && fs.existsSync(scriptPath)),
      explicitRedCustomizationWasHonored: redInCodeOrSvg,
      deterministicEmitterWasBypassed: !/# VIB deterministic emitter v0\.1/.test(code)
        && !meta?.emitterId
        && !manifest?.emitterId
        && !figureLedgerStep?.emitterId,
      figureSpecStillEnforced: meta?.figureSpec?.kind === 'coefficient'
        && meta?.figureSpec?.source === 'analysis-artifact'
        && meta?.figureSpec?.renderMode === 'render-only'
        && meta?.figureSpec?.referenceLine?.value === 0,
      executionVerificationStillPassed: meta?.executionVerification?.status === 'passed'
        && manifest?.verification?.status === 'passed',
      excerpts: {
        olsReply: olsReply.slice(0, 900),
        customReply: customReply.slice(0, 1200),
        svgPath,
        scriptPath,
        emitterId: meta?.emitterId || null,
        ledgerStepEmitterId: figureLedgerStep?.emitterId || null,
        code: code.slice(0, 2600),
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
