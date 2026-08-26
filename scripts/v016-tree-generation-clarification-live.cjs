const path = require('node:path')
const fs = require('node:fs')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')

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
  await page.waitForTimeout(160)
  return page.locator('.message.assistant').last().innerText()
}

async function main() {
  if (!fs.existsSync(SVG)) throw new Error('missing svg fixture')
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

    await nextOpenFile(app, SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    const canvasBefore = await page.locator('.canvas-head strong').innerText()
    const reply = await send(page, '生成一个树状图哦')
    const canvasAfter = await page.locator('.canvas-head strong').innerText()
    const proposalCount = await page.locator('.ai-proposal-card').count()
    const kindReply = await send(page, '层次聚类树')
    const canvasAfterKind = await page.locator('.canvas-head strong').innerText()
    const proposalAfterKind = await page.locator('.ai-proposal-card').count()
    const presetReply = await send(page, '数据你自己预设')
    const canvasAfterPreset = await page.locator('.canvas-head strong').innerText()
    const proposalAfterPreset = await page.locator('.ai-proposal-card').count()
    const svgPath = String(presetReply || '').match(/SVG：([^\n]+)/)?.[1]?.trim() || ''
    const scriptPath = String(presetReply || '').match(/脚本：([^\n]+)/)?.[1]?.trim() || ''
    const dataPath = String(presetReply || '').match(/数据副本：([^\n]+)/)?.[1]?.trim() || ''
    const metaPath = String(presetReply || '').match(/元数据：([^\n]+)/)?.[1]?.trim() || ''
    const scriptText = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const dataText = dataPath && fs.existsSync(dataPath) ? fs.readFileSync(dataPath, 'utf8') : ''
    const meta = metaPath && fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : null
    const manifestPath = metaPath ? path.join(path.dirname(metaPath), 'artifact-manifest.json') : ''
    const manifest = manifestPath && fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null
    const runLedgerPath = manifest?.runId
      ? path.join(ROOT, 'outcome', '.runs', `${String(manifest.runId).replace(/^run:/, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'unknown-run'}.json`)
      : ''
    const runLedger = runLedgerPath && fs.existsSync(runLedgerPath) ? JSON.parse(fs.readFileSync(runLedgerPath, 'utf8')) : null
    const header = dataText.split(/\r?\n/, 1)[0] || ''
    const csvActuallyConsumed = /VIB_DATA_PATH/.test(scriptText)
      && /(read_csv\s*\(|csv\.(?:reader|DictReader)\s*\(|genfromtxt\s*\(|loadtxt\s*\()/i.test(scriptText)
      && !(/json\.loads\s*\(/i.test(scriptText) && /Root|Child 1|Grandchild/i.test(scriptText))
    const clusteringActuallyComputed = /(linkage\s*\(|dendrogram\s*\(|AgglomerativeClustering|hierarchy\.)/i.test(scriptText)
    const syntheticLooksClusterable = header.split(',').length >= 3 && /sample|feature|f\d|x|y/i.test(header)

    const result = {
      deepseekModel: ds.model,
      reply,
      kindReply,
      presetReply,
      canvasBefore,
      canvasAfter,
      canvasAfterKind,
      canvasAfterPreset,
      proposalCount,
      proposalAfterKind,
      proposalAfterPreset,
      askedWhichTreeSemanticsFirst: /树状图.{0,12}(哪一种|具体)|层次聚类树|层级关系树/.test(reply)
        && /语义完整度/.test(reply),
      askedForDataOnlyAfterKindLocked: /(数据从哪里来|CSV|XLSX|模拟|预设)/.test(kindReply)
        && /语义完整度/.test(kindReply),
      didNotGenerateBeforeSemanticLock: canvasAfter === canvasBefore
        && canvasAfterKind === canvasBefore
        && !/SVG：/.test(reply)
        && !/SVG：/.test(kindReply),
      noExecutableProposalBeforeChoice: proposalCount === 0 && proposalAfterKind === 0,
      presetAuthorizationGeneratedRealFigure: canvasAfterPreset !== canvasAfter && /图已经生成并加载/.test(presetReply) && Boolean(svgPath && fs.existsSync(svgPath)),
      noPendingProposalAfterPresetGeneration: proposalAfterPreset === 0,
      scriptPath,
      dataPath,
      metaPath,
      csvActuallyConsumed,
      clusteringActuallyComputed,
      syntheticLooksClusterable,
      semanticContractRecorded: meta?.semanticContract?.kind === 'dendrogram'
        && meta?.semanticContract?.dataShape === 'numeric-matrix'
        && meta?.semanticContract?.requiredComputation === 'hierarchical-clustering',
      intentResolutionRecorded: meta?.intentResolution?.method === 'semantic-gap-grill'
        && meta?.intentResolution?.completeness === 1
        && meta?.intentResolution?.decisions?.some((decision) => decision.gap === 'figure-kind' && decision.resolvedValue === 'dendrogram')
        && meta?.intentResolution?.decisions?.some((decision) => decision.gap === 'data-source' && decision.resolvedValue === 'synthetic'),
      intentResolutionInArtifactManifest: manifest?.intentResolution?.method === 'semantic-gap-grill'
        && manifest?.intentResolution?.decisions?.length >= 2,
      intentResolutionInRunLedger: runLedger?.steps?.some((step) => step.intentResolution?.method === 'semantic-gap-grill'
        && step.intentResolution?.decisions?.some((decision) => decision.gap === 'figure-kind' && decision.resolvedValue === 'dendrogram')),
    }
    result.passed = result.askedWhichTreeSemanticsFirst
      && result.askedForDataOnlyAfterKindLocked
      && result.didNotGenerateBeforeSemanticLock
      && result.noExecutableProposalBeforeChoice
      && result.presetAuthorizationGeneratedRealFigure
      && result.noPendingProposalAfterPresetGeneration
      && result.csvActuallyConsumed
      && result.clusteringActuallyComputed
      && result.syntheticLooksClusterable
      && result.semanticContractRecorded
      && result.intentResolutionRecorded
      && result.intentResolutionInArtifactManifest
      && result.intentResolutionInRunLedger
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
