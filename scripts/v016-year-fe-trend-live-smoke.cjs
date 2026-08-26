const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUTCOME = path.join(ROOT, 'outcome')

async function waitIdle(page, timeout = 180000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function send(page, text, timeout = 180000) {
  const before = await page.locator('.message.assistant').count()
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before, { timeout })
  await waitIdle(page, timeout)
  await page.waitForTimeout(150)
  return page.locator('.message.assistant').last().innerText()
}

function extractPath(text, label) {
  const match = String(text || '').match(new RegExp(`${label}：([^\\n]+)`))
  return match?.[1]?.trim() || ''
}

async function main() {
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.aiStatus())
    const deepseek = status.providers.find((provider) => provider.provider === 'deepseek')
    if (!deepseek?.configured) {
      console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))
      return
    }
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(100)
    }
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(200)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''

    const feReply = await send(page, '你自己预设一个x，然后以 y 为因变量，x 为自变量，控制 firm 和 year 固定效应，标准误按 firm 聚类。', 240000)
    try {
      await page.waitForSelector('.analysis-result-card')
    } catch (error) {
      const debugState = await page.evaluate(() => ({
        text: document.body.innerText.slice(-5000),
        proposalCards: document.querySelectorAll('.ai-proposal-card').length,
        analysisCards: document.querySelectorAll('.analysis-result-card').length,
      })).catch(() => null)
      console.error(JSON.stringify({ feReply, debugState }, null, 2))
      throw error
    }
    const initialCard = await page.locator('.analysis-result-card').innerText()
    const initialTable = await page.locator('.analysis-table').innerText().catch(() => '')

    const trendReply = await send(page, '你画出年份系数趋势图我看看', 300000)
    const svgPath = extractPath(trendReply, 'SVG')
    const scriptPath = extractPath(trendReply, '脚本')
    const finalCanvas = (await page.locator('.canvas-head strong').innerText()).trim()
    const finalCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const figureJob = svgPath ? path.dirname(svgPath) : ''
    const bundledTable = figureJob ? path.join(figureJob, 'analysis', 'analysis-table.csv') : ''
    const tableText = bundledTable && fs.existsSync(bundledTable) ? fs.readFileSync(bundledTable, 'utf8') : ''
    const scriptText = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const figureMetaPath = figureJob ? path.join(figureJob, 'figure-meta.json') : ''
    const figureMeta = figureMetaPath && fs.existsSync(figureMetaPath) ? JSON.parse(fs.readFileSync(figureMetaPath, 'utf8')) : null
    const manifestPath = figureJob ? path.join(figureJob, 'artifact-manifest.json') : ''
    const manifest = manifestPath && fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : null
    const ledgerPath = manifest?.runId ? path.join(OUTCOME, '.runs', `${String(manifest.runId).replace(/^run:/, '')}.json`) : ''
    const ledger = ledgerPath && fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : null
    const figureLedgerStep = ledger?.steps?.find((step) => step.stepId === manifest?.stepId && step.operation === 'generate-figure')

    const result = {
      deepseekModel: deepseek.model,
      initialFeReal: /分析完成/.test(feReply) && /firm/.test(initialCard) && /year/.test(initialCard),
      initialArtifactDidNotAlreadyContainYearRows: !/^year:/m.test(initialTable),
      trendRealFile: Boolean(svgPath && fs.existsSync(svgPath)),
      trendLoadedCanvas: Boolean(svgPath) && finalCanvas === path.basename(svgPath),
      completedArtifactHasStandardColumns: ['term','estimate','std_error','ci_low','ci_high'].every((name) => (tableText.split(/\r?\n/, 1)[0] || '').split(',').map((value) => value.trim().toLowerCase()).includes(name)),
      completedArtifactHasYearRows: /^year:/m.test(tableText.replace(/\r/g, '')),
      trendScriptReadsAnalysisCsv: /VIB_ANALYSIS_CSV/.test(scriptText),
      trendScriptDoesNotReadRawData: !/VIB_DATA_PATH/.test(scriptText),
      noProxyLanguage: !/(年份均值|分组均值|趋势示意|proxy|替代)/i.test(trendReply),
      finalCardHasYearRows: /year:/.test(finalCard),
      fixedEffectTrendSpecPersisted: figureMeta?.figureSpec?.version === 'vib-figure-spec/v0.1'
        && figureMeta?.figureSpec?.kind === 'fixed-effect-trend'
        && figureMeta?.figureSpec?.source === 'analysis-artifact'
        && figureMeta?.figureSpec?.renderMode === 'render-only'
        && figureMeta?.figureSpec?.uncertainty?.axis === 'y'
        && figureMeta?.figureSpec?.referenceLine?.axis === 'y'
        && figureMeta?.figureSpec?.referenceLine?.value === 0
        && manifest?.figureSpec?.kind === 'fixed-effect-trend',
      deterministicEmitterProvenancePersisted: figureMeta?.emitterId === 'vib-deterministic-fixed-effect-trend/v0.1'
        && manifest?.emitterId === 'vib-deterministic-fixed-effect-trend/v0.1'
        && figureLedgerStep?.emitterId === 'vib-deterministic-fixed-effect-trend/v0.1'
        && /# VIB deterministic emitter v0\.1/.test(scriptText),
      artifactOnlyManifest: (manifest?.consumes || []).some((artifact) => artifact.kind === 'analysis')
        && !(manifest?.consumes || []).some((artifact) => artifact.kind === 'data'),
      executionVerificationPersisted: figureMeta?.executionVerification?.status === 'passed'
        && manifest?.verification?.status === 'passed'
        && manifest?.verification?.inputFacts?.analysisTableColumns?.includes('estimate'),
      excerpts: {
        feReply: feReply.slice(0, 1000),
        trendReply: trendReply.slice(0, 1200),
        table: tableText.slice(0, 1600),
        figureSpec: figureMeta?.figureSpec || null,
        emitterId: figureMeta?.emitterId || null,
        ledgerStepEmitterId: figureLedgerStep?.emitterId || null,
      },
    }
    result.passed = [
      result.initialFeReal,
      result.trendRealFile,
      result.trendLoadedCanvas,
      result.completedArtifactHasStandardColumns,
      result.completedArtifactHasYearRows,
      result.trendScriptReadsAnalysisCsv,
      result.trendScriptDoesNotReadRawData,
      result.noProxyLanguage,
      result.finalCardHasYearRows,
      result.fixedEffectTrendSpecPersisted,
      result.deterministicEmitterProvenancePersisted,
      result.artifactOnlyManifest,
      result.executionVerificationPersisted,
    ].every(Boolean)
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
