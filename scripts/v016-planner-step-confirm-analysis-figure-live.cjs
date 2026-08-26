const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-step-confirm-analysis-figure')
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
  const match = String(text || '').match(new RegExp(`${label}：([A-Za-z]:\\\\[^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(XY, 'x,y\n1,2.1\n2,4.2\n3,6.3\n4,8.0\n5,10.2\n6,12.1\n', 'utf8')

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
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    await nextOpenFile(app, XY)
    await send(page, '换一份数据')

    await page.evaluate(() => {
      const original = window.vib.chatAI.bind(window.vib)
      window.__vibChatCount = 0
      window.vib.chatAI = async (...args) => {
        window.__vibChatCount += 1
        return original(...args)
      }
    })

    const analysisBefore = topLevelAnalysisMeta()
    const canvasBefore = await page.locator('.canvas-head strong').innerText().catch(() => '')
    const firstReply = await send(page, '先做描述统计，图先别出，等我说可以再画')
    const analysisAfterFirst = topLevelAnalysisMeta()
    const analysisCardAfterFirst = await page.locator('.analysis-result-card').innerText().catch(() => '')
    await page.locator('.ai-proposal-card').waitFor({ state: 'visible', timeout: 2000 }).catch(() => {})
    const pendingAfterFirst = await page.locator('.ai-proposal-card').count()
    const canvasAfterFirst = await page.locator('.canvas-head strong').innerText().catch(() => '')
    const chatCallsBeforeConfirm = await page.evaluate(() => window.__vibChatCount)

    const confirmReply = await send(page, '可以')
    const analysisAfterConfirm = topLevelAnalysisMeta()
    const pendingAfterConfirm = await page.locator('.ai-proposal-card').count()
    const chatCallsAfterConfirm = await page.evaluate(() => window.__vibChatCount)
    const svgPath = extractPath(confirmReply, 'SVG')
    const scriptPath = extractPath(confirmReply, '脚本')
    const figureCode = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const canvasAfterConfirm = await page.locator('.canvas-head strong').innerText().catch(() => '')
    const newAnalysisMetaPath = analysisAfterFirst.find((file) => !analysisBefore.includes(file)) || ''
    const analysisTablePath = newAnalysisMetaPath ? path.join(path.dirname(newAnalysisMetaPath), 'analysis-table.csv') : ''
    const analysisHeader = analysisTablePath && fs.existsSync(analysisTablePath) ? fs.readFileSync(analysisTablePath, 'utf8').split(/\r?\n/, 1)[0].split(',') : []
    const analysisManifestPath = newAnalysisMetaPath ? path.join(path.dirname(newAnalysisMetaPath), 'artifact-manifest.json') : ''
    const figureManifestPath = svgPath ? path.join(path.dirname(svgPath), 'artifact-manifest.json') : ''
    const analysisManifest = analysisManifestPath && fs.existsSync(analysisManifestPath) ? JSON.parse(fs.readFileSync(analysisManifestPath, 'utf8')) : null
    const figureManifest = figureManifestPath && fs.existsSync(figureManifestPath) ? JSON.parse(fs.readFileSync(figureManifestPath, 'utf8')) : null
    const analysisProducedIds = new Set((analysisManifest?.produces || []).filter((artifact) => artifact.kind === 'analysis').map((artifact) => artifact.id))
    const figureConsumedIds = new Set((figureManifest?.consumes || []).filter((artifact) => artifact.kind === 'analysis').map((artifact) => artifact.id))
    const figureMetaPath = svgPath ? path.join(path.dirname(svgPath), 'figure-meta.json') : ''
    const figureMeta = figureMetaPath && fs.existsSync(figureMetaPath) ? JSON.parse(fs.readFileSync(figureMetaPath, 'utf8')) : null
    const runLedgerPath = figureManifest?.runId ? path.join(ROOT, 'outcome', '.runs', `${String(figureManifest.runId).replace(/^run:/, '')}.json`) : ''
    const runLedger = runLedgerPath && fs.existsSync(runLedgerPath) ? JSON.parse(fs.readFileSync(runLedgerPath, 'utf8')) : null
    const figureLedgerStep = runLedger?.steps?.find((step) => step.stepId === 'figure-from-analysis')

    const result = {
      deepseekModel: ds.model,
      analysisActuallyRanBeforeConfirmation: analysisAfterFirst.length === analysisBefore.length + 1 && /描述|descriptive/i.test(analysisCardAfterFirst),
      noFigureBeforeConfirmation: canvasAfterFirst === canvasBefore && !/SVG：/.test(firstReply),
      onlySuffixRemainedPending: pendingAfterFirst === 1,
      confirmationDidNotCallAiAgain: chatCallsAfterConfirm === chatCallsBeforeConfirm,
      confirmationDidNotRerunAnalysis: JSON.stringify(analysisAfterConfirm) === JSON.stringify(analysisAfterFirst),
      pendingClearedAfterConfirmation: pendingAfterConfirm === 0,
      confirmedFigureWasGenerated: Boolean(svgPath && fs.existsSync(svgPath) && canvasAfterConfirm !== canvasAfterFirst),
      confirmedFigureReadsAnalysisArtifact: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(figureCode),
      confirmedFigureDoesNotReadRawData: !/VIB_DATA_PATH/.test(figureCode),
      workflowRunIdStableAcrossConfirmation: Boolean(analysisManifest?.runId && analysisManifest.runId === figureManifest?.runId),
      analysisArtifactIdentityStableAcrossConfirmation: analysisProducedIds.size > 0 && Array.from(analysisProducedIds).every((id) => figureConsumedIds.has(id)),
      figureSpecBlocksUnauthorizedTitle: !/\.(?:set_title|suptitle)\s*\(|\bplt\.(?:title|suptitle)\s*\(/i.test(figureCode),
      canonicalDescriptiveArtifact: ['variable', 'n_valid', 'missing', 'mean', 'std', 'min', 'p25', 'p50', 'p75', 'max'].every((column) => analysisHeader.includes(column)),
      figureSpecPersisted: figureMeta?.figureSpec?.version === 'vib-figure-spec/v0.1'
        && figureMeta?.figureSpec?.kind === 'descriptive-summary'
        && figureMeta?.figureSpec?.source === 'analysis-artifact'
        && figureMeta?.figureSpec?.titlePolicy === 'forbid'
        && figureMeta?.figureSpec?.uncertainty?.kind === 'standard-deviation'
        && figureManifest?.figureSpec?.kind === 'descriptive-summary',
      deterministicDescriptiveSummaryPersisted: figureMeta?.emitterId === 'vib-deterministic-descriptive-summary/v0.1'
        && figureManifest?.emitterId === 'vib-deterministic-descriptive-summary/v0.1'
        && figureLedgerStep?.emitterId === 'vib-deterministic-descriptive-summary/v0.1'
        && /# VIB deterministic emitter v0\.1/.test(figureCode)
        && /xerr=sd_value/.test(figureCode),
      runLedgerTracksFigureSpec: figureLedgerStep?.figureSpec?.kind === 'descriptive-summary'
        && figureLedgerStep?.figureSpec?.source === 'analysis-artifact'
        && figureLedgerStep?.figureSpec?.titlePolicy === 'forbid',
      excerpts: {
        firstReply: firstReply.slice(0, 1600),
        confirmReply: confirmReply.slice(0, 1600),
        analysisBeforeCount: analysisBefore.length,
        analysisAfterFirstCount: analysisAfterFirst.length,
        analysisAfterConfirmCount: analysisAfterConfirm.length,
        analysisCardAfterFirst: analysisCardAfterFirst.slice(0, 1200),
        analysisHeader,
        emitterId: figureMeta?.emitterId || null,
        chatCallsBeforeConfirm,
        chatCallsAfterConfirm,
        canvasBefore,
        canvasAfterFirst,
        canvasAfterConfirm,
        svgPath,
        scriptPath,
        analysisRunId: analysisManifest?.runId || '',
        figureRunId: figureManifest?.runId || '',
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
