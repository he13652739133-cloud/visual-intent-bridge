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

    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(120)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    const canvasBefore = await page.locator('.canvas-head strong').innerText()
    const forestReply = await send(page, '生成一个森林图')
    const canvasAfterForest = await page.locator('.canvas-head strong').innerText()
    const proposalAfterForest = await page.locator('.ai-proposal-card').count()

    const scaleReply = await send(page, 'OR/HR/RR 比值尺度')
    const canvasAfterScale = await page.locator('.canvas-head strong').innerText()
    const proposalAfterScale = await page.locator('.ai-proposal-card').count()

    const generatedReply = await send(page, '用模拟数据')
    const canvasAfterGenerated = await page.locator('.canvas-head strong').innerText()
    const proposalAfterGenerated = await page.locator('.ai-proposal-card').count()
    const svgPath = extractPath(generatedReply, 'SVG')
    const scriptPath = extractPath(generatedReply, '脚本')
    const dataPath = extractPath(generatedReply, '数据副本')
    const metaPath = extractPath(generatedReply, '元数据')
    const code = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const meta = metaPath && fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null
    const manifestPath = svgPath ? path.join(path.dirname(svgPath), 'artifact-manifest.json') : ''
    const manifest = manifestPath && fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null
    const ledgerPath = manifest?.runId ? path.join(ROOT, 'outcome', '.runs', `${String(manifest.runId).replace(/^run:/, '')}.json`) : ''
    const ledger = ledgerPath && fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : null
    const figureLedgerStep = ledger?.steps?.find((step) => step.stepId === manifest?.stepId && step.operation === 'generate-figure')
    const decisions = meta?.intentResolution?.decisions || []

    const result = {
      deepseekModel: ds.model,
      askedEffectScaleFirst: /森林图的效应值|无效线\s*=\s*0|OR\s*\/\s*HR\s*\/\s*RR/.test(forestReply),
      effectScaleQuestionDidNotGenerate: canvasAfterForest === canvasBefore && proposalAfterForest === 0 && !/SVG：/.test(forestReply),
      askedDataAfterScaleLocked: /数据从哪里来|CSV|XLSX|模拟/.test(scaleReply),
      dataQuestionDidNotGenerate: canvasAfterScale === canvasAfterForest && proposalAfterScale === 0 && !/SVG：/.test(scaleReply),
      generatedAfterBothGapsLocked: Boolean(svgPath && fs.existsSync(svgPath) && canvasAfterGenerated !== canvasAfterScale),
      noPendingProposalAfterGeneration: proposalAfterGenerated === 0,
      syntheticDataBundled: Boolean(dataPath && fs.existsSync(dataPath)),
      figureReadsSyntheticArtifact: /VIB_DATA_PATH/.test(code),
      forestRendererPresent: /errorbar\s*\(|geom_(?:errorbarh?|linerange|pointrange)\s*\(/i.test(code),
      ratioNullLineIsOne: /\.axvline\s*\(\s*(?:x\s*=\s*)?1(?:\.0)?\s*[,)]|geom_vline\s*\([^)]*xintercept\s*=\s*1/i.test(code),
      noUnauthorizedTitle: !/\.(?:set_title|suptitle)\s*\(|\bplt\.(?:title|suptitle)\s*\(|\bggtitle\s*\(/i.test(code),
      forestSpecPersisted: meta?.figureSpec?.kind === 'forest'
        && meta?.figureSpec?.effectScale === 'ratio'
        && meta?.figureSpec?.referenceLine?.axis === 'x'
        && meta?.figureSpec?.referenceLine?.value === 1
        && meta?.figureSpec?.source === 'synthetic',
      grillDecisionsPersisted: decisions.some((item) => item.gap === 'forest-effect-scale' && item.resolvedValue === 'ratio')
        && decisions.some((item) => item.gap === 'data-source' && item.resolvedValue === 'synthetic')
        && manifest?.intentResolution?.decisions?.some((item) => item.gap === 'forest-effect-scale' && item.resolvedValue === 'ratio'),
      executionVerificationPersisted: meta?.executionVerification?.status === 'passed'
        && manifest?.verification?.status === 'passed'
        && manifest?.verification?.inputFacts?.dataArtifactIncluded === true,
      deterministicEmitterProvenancePersisted: meta?.emitterId === 'vib-deterministic-forest/v0.1'
        && manifest?.emitterId === 'vib-deterministic-forest/v0.1'
        && figureLedgerStep?.emitterId === 'vib-deterministic-forest/v0.1'
        && /# VIB deterministic emitter v0\.1/.test(code),
      excerpts: {
        forestReply: forestReply.slice(0, 1200),
        scaleReply: scaleReply.slice(0, 1200),
        generatedReply: generatedReply.slice(0, 1400),
        svgPath,
        dataPath,
        metaPath,
        figureSpec: meta?.figureSpec || null,
        decisions,
        emitterId: meta?.emitterId || null,
        ledgerStepEmitterId: figureLedgerStep?.emitterId || null,
        code: code.slice(0, 2400),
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
