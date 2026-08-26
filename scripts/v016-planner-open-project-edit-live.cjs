const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const PROJECT_PATH = path.join(ROOT, 'outcome', 'v016-open-project-deferred.vib-project.json')

async function nextOpenFile(app, filePath, canceled = false) {
  await app.evaluate(({ dialog }, payload) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return payload.canceled ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [payload.filePath] }
    }
  }, { filePath, canceled })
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
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForTimeout(180)
  await waitIdle(page, timeout)
  await page.waitForTimeout(180)
  return page.locator('.message.assistant').last().innerText().catch(() => '')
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

function allMatch(fills, rgb) {
  return fills.length > 0 && fills.every((fill) => fill.replace(/\s+/g, '') === rgb.replace(/\s+/g, ''))
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing event-study fixture')
  try { fs.unlinkSync(PROJECT_PATH) } catch {}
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
    await openFixture(app, page)

    await send(page, '把当前图里的数据点改成蓝色')
    const blueFills = await dataCircleFills(page)

    await nextSaveFile(app, PROJECT_PATH)
    const saveReply = await send(page, '保存当前项目')
    const savedExists = fs.existsSync(PROJECT_PATH)
    const savedProject = savedExists ? JSON.parse(fs.readFileSync(PROJECT_PATH, 'utf8')) : null

    await send(page, '把数据点改成绿色')
    const greenFills = await dataCircleFills(page)

    await nextOpenFile(app, PROJECT_PATH)
    const explainReply = await send(page, '打开之前那个项目，先给我解释一下，别改')
    const explainFills = await dataCircleFills(page)
    const explainHeader = await page.locator('.canvas-head').innerText()
    const explainEditMatch = explainHeader.match(/(\d+)\s*次结构化修改/)
    const explainEditCount = explainEditMatch ? Number(explainEditMatch[1]) : 0

    await send(page, '把数据点改成绿色')
    await nextOpenFile(app, PROJECT_PATH)
    const comboReply = await send(page, '打开我之前那个项目，然后把数据点改成红色')
    const finalFills = await dataCircleFills(page)

    // Cancellation must stop the dependent edit.
    await send(page, '把数据点改成绿色')
    const beforeCancel = await dataCircleFills(page)
    await nextOpenFile(app, PROJECT_PATH, true)
    const cancelReply = await send(page, '打开我之前那个项目，然后把数据点改成红色')
    const afterCancel = await dataCircleFills(page)

    const result = {
      deepseekModel: ds.model,
      blueStateWasSaved: allMatch(blueFills, 'rgb(0, 0, 255)') && savedExists,
      currentStateWasChangedToGreenBeforeOpen: allMatch(greenFills, 'rgb(0, 128, 0)') || allMatch(greenFills, 'rgb(0, 255, 0)'),
      openProjectThenExplainRestoredProjectState: allMatch(explainFills, 'rgb(0, 0, 255)'),
      explanationDidNotAddCanvasEdit: explainEditCount === Number(savedProject?.edits?.length || 0),
      explanationDidNotClaimCanvasExecution: !/(已完成：|已应用|图已经生成)/.test(explainReply),
      openProjectThenEditEndedRed: allMatch(finalFills, 'rgb(255, 0, 0)'),
      cancellationKeptCurrentState: JSON.stringify(afterCancel) === JSON.stringify(beforeCancel),
      cancellationStoppedDependentEdit: !afterCancel.some((fill) => fill.replace(/\s+/g, '') === 'rgb(255,0,0)') && /取消|后续步骤没有执行|保持/.test(cancelReply),
      noExecutionFailure: !/(失败|没有形成可验证 action|没有完整落成)/.test(`${saveReply}\n${comboReply}\n${cancelReply}`),
      excerpts: {
        saveReply: saveReply.slice(0, 900),
        explainReply: explainReply.slice(0, 1200),
        explainEditCount,
        savedEditCount: Number(savedProject?.edits?.length || 0),
        comboReply: comboReply.slice(0, 1200),
        cancelReply: cancelReply.slice(0, 900),
        blueFills: blueFills.slice(0, 12),
        greenFills: greenFills.slice(0, 12),
        explainFills: explainFills.slice(0, 12),
        finalFills: finalFills.slice(0, 12),
        afterCancel: afterCancel.slice(0, 12),
        projectPath: PROJECT_PATH,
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
