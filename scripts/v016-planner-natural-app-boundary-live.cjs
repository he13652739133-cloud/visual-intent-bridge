const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const FIXTURE_DIR = path.join(ROOT, 'demo', 'output', 'v016-planner-natural-app')
const INITIAL_CSV = path.join(FIXTURE_DIR, 'initial.csv')
const NEW_DIRTY_CSV = path.join(FIXTURE_DIR, 'new_dirty_xyz.csv')
const EXPORT_ONLY = path.join(ROOT, 'outcome', 'v016-natural-export-only.svg')

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

function editCount(text) {
  const match = String(text || '').match(/(\d+)\s*次结构化修改/)
  return match ? Number(match[1]) : 0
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

async function nextSaveFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original
      return { canceled: false, filePath: target }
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

async function openFixture(app, page) {
  await nextOpenFile(app, EVENT_SVG)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
  await page.waitForTimeout(180)
}

async function dataCircleFills(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('[data-vib-object][data-vib-role="data"] circle')).map((node) => getComputedStyle(node).fill))
}

async function newConversation(page, conversationIds) {
  await page.getByLabel('新建对话').click()
  await page.waitForTimeout(140)
  const id = (await page.evaluate(() => window.vib.listConversations())).activeId || ''
  if (id) conversationIds.push(id)
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  fs.mkdirSync(FIXTURE_DIR, { recursive: true })
  fs.writeFileSync(INITIAL_CSV, 'a,b\n10,1\n20,2\n30,3\n', 'utf8')
  fs.writeFileSync(NEW_DIRTY_CSV, 'x,y,z\n1,2,3\n2,4,6\n2,4,6\n3,6,9\n4,8,12\n', 'utf8')
  try { fs.unlinkSync(EXPORT_ONLY) } catch {}
  const dirtyHashBefore = sha256(NEW_DIRTY_CSV)

  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  const conversationIds = []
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

    // Scenario A: explicit export must survive the negative clause "别继续改".
    await newConversation(page, conversationIds)
    await openFixture(app, page)
    const exportEditsBefore = editCount(await page.locator('.canvas-head').innerText())
    const fillsBefore = await dataCircleFills(page)
    await nextSaveFile(app, EXPORT_ONLY)
    const exportReply = await send(page, '先导出现在这张，别继续改')
    const exportEditsAfter = editCount(await page.locator('.canvas-head').innerText())
    const fillsAfter = await dataCircleFills(page)
    const pendingAfterExport = await page.locator('.ai-proposal-card').count()
    const exportText = fs.existsSync(EXPORT_ONLY) ? fs.readFileSync(EXPORT_ONLY, 'utf8') : ''

    // Scenario B: replace data -> deduplicate -> correlation matrix.
    await newConversation(page, conversationIds)
    await nextOpenFile(app, INITIAL_CSV)
    await send(page, '换一份数据')
    const initialCard = await page.locator('.data-preview-card').innerText().catch(() => '')
    const canvasBeforeDataChain = (await page.locator('.canvas-head strong').innerText().catch(() => '')).trim()
    const editsBeforeDataChain = editCount(await page.locator('.canvas-head').innerText())

    await nextOpenFile(app, NEW_DIRTY_CSV)
    const chainReply = await send(page, '换个表，去重，然后做相关矩阵', 300000)
    await page.waitForSelector('.analysis-result-card', { timeout: 120000 })
    const analysisCard = await page.locator('.analysis-result-card').innerText().catch(() => '')
    const dataCard = await page.locator('.data-preview-card').innerText().catch(() => '')
    const allAssistant = (await page.locator('.message.assistant').allInnerTexts()).join('\n---\n')
    const canvasAfterDataChain = (await page.locator('.canvas-head strong').innerText().catch(() => '')).trim()
    const editsAfterDataChain = editCount(await page.locator('.canvas-head').innerText())
    const dirtyHashAfter = sha256(NEW_DIRTY_CSV)
    const analysisTableMatch = chainReply.match(/analysis-table\.csv：([^\n]+analysis-table\.csv)/i)
    const analysisTablePath = analysisTableMatch?.[1]?.trim() || ''
    const analysisSourcePath = analysisTablePath ? path.join(path.dirname(analysisTablePath), 'source-data.csv') : ''
    const analysisSourceText = analysisSourcePath && fs.existsSync(analysisSourcePath) ? fs.readFileSync(analysisSourcePath, 'utf8') : ''

    const result = {
      deepseekModel: ds.model,
      exportOnlyCreatedRealFile: fs.existsSync(EXPORT_ONLY) && exportText.includes('<svg'),
      exportOnlyDidNotEditCanvas: exportEditsAfter === exportEditsBefore,
      exportOnlyDidNotChangePointStyle: JSON.stringify(fillsAfter) === JSON.stringify(fillsBefore),
      exportOnlyLeftNoPendingEdit: pendingAfterExport === 0,
      exportOnlyReplyDoesNotClaimEdit: !/(已完成.*改|已应用.*改|数据点.*(?:变|改成))/s.test(exportReply),
      initialDataWasMountedBeforeReplacement: /10/.test(initialCard) && /30/.test(initialCard) && /a/.test(initialCard) && /b/.test(initialCard),
      replacementDataActuallyBecameCurrent: /\bx\b/.test(dataCard) && /\by\b/.test(dataCard) && /\bz\b/.test(dataCard) && !/\ba\b/.test(dataCard),
      transformedWorkCopyIsReal: /1\s+2\s+3/.test(dataCard) && /4\s+8\s+12/.test(dataCard) && Boolean(analysisSourcePath && fs.existsSync(analysisSourcePath)),
      transformedWorkCopyHasFourUniqueRows: /1,2,3/.test(analysisSourceText) && /2,4,6/.test(analysisSourceText) && /3,6,9/.test(analysisSourceText) && /4,8,12/.test(analysisSourceText) && analysisSourceText.trim().split(/\r?\n/).filter(Boolean).length === 5,
      originalReplacementFileUnchanged: dirtyHashAfter === dirtyHashBefore,
      correlationAnalysisIsReal: /correlation|相关/i.test(analysisCard) && /x/i.test(analysisCard) && /y/i.test(analysisCard) && /z/i.test(analysisCard),
      chainDidNotGenerateFigure: canvasAfterDataChain === canvasBeforeDataChain,
      chainDidNotEditCanvas: editsAfterDataChain === editsBeforeDataChain,
      noExecutionFailure: !/(失败|没有形成可验证 action|本地分析失败|本地数据处理失败)/.test(`${chainReply}\n${allAssistant}`),
      excerpts: {
        exportReply: exportReply.slice(0, 1000),
        chainReply: chainReply.slice(0, 1400),
        initialCard: initialCard.slice(0, 700),
        dataCard: dataCard.slice(0, 1000),
        analysisCard: analysisCard.slice(0, 1600),
        analysisSourcePath,
        analysisSourceText: analysisSourceText.slice(0, 700),
        canvasBeforeDataChain,
        canvasAfterDataChain,
        exportEditsBefore,
        exportEditsAfter,
        editsBeforeDataChain,
        editsAfterDataChain,
      },
    }
    result.passed = Object.entries(result).filter(([key]) => !['deepseekModel', 'excerpts'].includes(key)).every(([, value]) => value === true)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    try {
      const page = await app.firstWindow()
      for (const id of conversationIds.filter(Boolean)) await page.evaluate((x) => window.vib.removeConversation({ id: x }), id).catch(() => {})
    } catch {}
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
