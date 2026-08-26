const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'demo', 'output', 'v016-release-handtest')
const FRAME_DIR = path.join(OUT_DIR, 'frames')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const XY_CSV = path.join(ROOT, 'demo', 'output', 'v016-coefficient-figure-spec', 'xy.csv')
const LARGE_SVG = path.join(OUT_DIR, 'large-handtest.svg')
const PROJECT_PATH = path.join(OUT_DIR, 'release-handtest.vib-project.json')

function buildLargeSvg(count = 5000) {
  const cols = 100
  const gap = 6
  const width = 680
  const height = Math.ceil(count / cols) * gap + 90
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,
    '<text x="24" y="28" font-family="Arial" font-size="18">Large Figure · local drilldown</text>',
  ]
  for (let i = 0; i < count; i += 1) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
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
  await page.waitForTimeout(180)
  return page.locator('.message.assistant').last().innerText().catch(() => '')
}

async function capture(page, index, name) {
  const file = path.join(FRAME_DIR, `${String(index).padStart(2, '0')}-${name}.png`)
  await page.screenshot({ path: file })
  return file
}

function extractPath(text, label) {
  return String(text || '').match(new RegExp(`${label}：([^\\n]+)`))?.[1]?.trim() || ''
}

function topLevelAnalysisCount() {
  const outcome = path.join(ROOT, 'outcome')
  if (!fs.existsSync(outcome)) return 0
  return fs.readdirSync(outcome, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => fs.existsSync(path.join(outcome, entry.name, 'analysis-meta.json')))
    .length
}

async function main() {
  fs.mkdirSync(FRAME_DIR, { recursive: true })
  fs.writeFileSync(LARGE_SVG, buildLargeSvg(), 'utf8')
  try { fs.unlinkSync(PROJECT_PATH) } catch {}
  if (!fs.existsSync(EVENT_SVG)) throw new Error(`missing handtest fixture: ${EVENT_SVG}`)
  if (!fs.existsSync(XY_CSV)) throw new Error(`missing data fixture: ${XY_CSV}`)

  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')

    const status = await page.evaluate(() => window.vib.aiStatus())
    const deepseek = status.providers.find((provider) => provider.provider === 'deepseek')

    // 1) Ordinary scientific SVG: load, background guard, point/text interaction.
    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    await page.waitForTimeout(220)
    const frame1 = await capture(page, 1, 'event-study-loaded')

    const objectCount = await page.locator('.svg-stage [data-vib-object]').count()
    const dataCount = await page.locator('.svg-stage [data-vib-role="data"]').count()
    const unlockedBackgrounds = await page.locator('.svg-stage [data-vib-role="background"]:not([data-locked="true"])').count()

    const dataTarget = page.locator('.svg-stage [data-vib-role="data"]').first()
    const dataBox = await dataTarget.boundingBox()
    if (!dataBox) throw new Error('ordinary SVG has no selectable data object')
    await page.mouse.click(dataBox.x + dataBox.width / 2, dataBox.y + dataBox.height / 2)
    const selectedData = await page.locator('.svg-stage [data-vib-role="data"][data-selected="true"]').count()

    if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
    const splitButton = page.getByRole('button', { name: '拆系列' })
    if (await splitButton.isVisible().catch(() => false)) {
      if (!(await splitButton.isDisabled())) await splitButton.click()
    }

    const textObject = page.locator('.svg-stage [data-vib-role="text"]').first()
    const textNode = textObject.locator('text').first()
    const originalText = (await textNode.textContent()) || ''
    const textBox = await textObject.boundingBox()
    if (!textBox || !originalText) throw new Error('ordinary SVG has no editable text object')
    await page.mouse.dblclick(textBox.x + textBox.width / 2, textBox.y + textBox.height / 2)
    const editor = page.getByLabel('编辑文字内容')
    await editor.fill('VIB RELEASE QA')
    const frame2 = await capture(page, 2, 'inline-text-edit')
    await editor.press('Enter')
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.svg-stage text')).some((node) => node.textContent === 'VIB RELEASE QA'))
    await page.keyboard.press('Control+z')
    await page.waitForFunction((value) => Array.from(document.querySelectorAll('.svg-stage text')).some((node) => node.textContent === value), originalText)

    // Real pointer drag + Undo on a data object.
    const dragTarget = page.locator('.svg-stage [data-vib-role="data"]').first()
    const dragBox = await dragTarget.boundingBox()
    if (!dragBox) throw new Error('data object disappeared before drag')
    const transformBeforeDrag = await dragTarget.getAttribute('transform')
    await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(dragBox.x + dragBox.width / 2 + 18, dragBox.y + dragBox.height / 2 + 8, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(120)
    const transformAfterDrag = await dragTarget.getAttribute('transform')
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(120)
    const transformAfterUndo = await dragTarget.getAttribute('transform')

    // Project persistence: save the current authoritative canvas and reopen it.
    await nextSaveFile(app, PROJECT_PATH)
    await page.getByRole('button', { name: /保存项目/ }).click()
    await page.waitForFunction((target) => window.vib && document.body.innerText.includes('保存'), PROJECT_PATH).catch(() => {})
    await page.waitForTimeout(180)
    const projectSaved = fs.existsSync(PROJECT_PATH)
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(320)
    const changedAfterSave = await dragTarget.getAttribute('transform')
    await nextOpenFile(app, PROJECT_PATH)
    await page.getByRole('button', { name: /打开项目/ }).click()
    await page.waitForTimeout(350)
    const transformAfterProjectOpen = await page.locator('.svg-stage [data-vib-role="data"]').first().getAttribute('transform')

    // 2) Large Figure Mode: real 5k primitive file, drill into one point and edit it.
    await nextOpenFile(app, LARGE_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length >= 5000, null, { timeout: 90000 })
    const largeOwners = await page.locator('[data-vib-owner]').count()
    const largeManagedObjects = await page.locator('.svg-stage [data-vib-object]').count()
    const frame3 = await capture(page, 3, 'large-figure-mode')
    const member = page.locator('[data-vib-owner]').nth(10)
    const owner = await member.getAttribute('data-vib-owner')
    const sourceIndex = await member.getAttribute('data-vib-source-index')
    const memberBox = await member.boundingBox()
    if (!owner || !sourceIndex || !memberBox) throw new Error('large figure member unavailable')
    await page.mouse.click(memberBox.x + memberBox.width / 2, memberBox.y + memberBox.height / 2, { button: 'right' })
    await page.waitForSelector('.canvas-context-menu')
    await page.getByRole('button', { name: '单独编辑这个点' }).click()
    const soloId = `obj-${sourceIndex}-solo`
    await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
    const solo = page.locator(`[data-vib-object="${soloId}"]`)
    if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
    const fill = page.locator('.style-controls input[type="color"]').nth(1)
    if (await fill.count()) await fill.fill('#ff0066')
    await page.waitForTimeout(120)
    const soloFill = await solo.locator('circle').evaluate((node) => node.style.fill || getComputedStyle(node).fill)
    const frame4 = await capture(page, 4, 'large-figure-drilldown')

    // 3) Real data -> local analysis -> artifact-only deterministic coefficient figure.
    if (!(await page.getByLabel('新建对话').isVisible())) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(120)
    }
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''
    await nextOpenFile(app, XY_CSV)
    await page.getByRole('button', { name: '数据', exact: true }).first().click()
    await page.waitForFunction(() => document.body.innerText.includes('xy.csv'))

    const analysisReply = await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card', { timeout: 180000 })
    const analysesBeforeFigure = topLevelAnalysisCount()
    const figureReply = await send(page, '别重跑，直接拿刚才的结果画成系数图')
    const analysesAfterFigure = topLevelAnalysisCount()
    const svgPath = extractPath(figureReply, 'SVG')
    const scriptPath = extractPath(figureReply, '脚本')
    const code = scriptPath && fs.existsSync(scriptPath) ? fs.readFileSync(scriptPath, 'utf8') : ''
    const frame5 = await capture(page, 5, 'analysis-to-coefficient')

    const viewportFacts = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    }))

    const result = {
      deepseekConfigured: Boolean(deepseek?.configured),
      ordinarySvgLoaded: objectCount > 20 && dataCount > 0,
      backgroundDoesNotSteal: unlockedBackgrounds === 0,
      dataObjectSelectable: selectedData >= 1,
      inlineTextEditAndUndo: originalText !== 'VIB RELEASE QA' && (await page.locator('.svg-stage text').filter({ hasText: 'VIB RELEASE QA' }).count()) === 0,
      pointerDragChangedObject: transformAfterDrag !== transformBeforeDrag,
      undoRestoredDrag: transformAfterUndo === transformBeforeDrag,
      projectSaved,
      projectReopenRestoredSavedState: transformAfterProjectOpen === transformAfterUndo && changedAfterSave !== transformAfterProjectOpen,
      largeFigureCompressed: largeOwners >= 5000 && largeManagedObjects < 500,
      largeFigureDrilldownEditable: /255,\s*0,\s*102|#ff0066/i.test(String(soloFill)),
      realAnalysisCompleted: /分析完成/.test(analysisReply),
      noAnalysisRerunForFigure: analysesAfterFigure === analysesBeforeFigure,
      coefficientFigureCreated: Boolean(svgPath && fs.existsSync(svgPath)),
      coefficientFigureArtifactOnly: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(code) && !/VIB_DATA_PATH/.test(code),
      deterministicCoefficientRenderer: /# VIB deterministic emitter v0\.1/.test(code),
      noHorizontalUiOverflow: viewportFacts.scrollWidth <= viewportFacts.innerWidth + 2,
      frames: [frame1, frame2, frame3, frame4, frame5],
      excerpts: {
        objectCount,
        dataCount,
        largeOwners,
        largeManagedObjects,
        analysisReply: analysisReply.slice(0, 700),
        figureReply: figureReply.slice(0, 900),
        svgPath,
        scriptPath,
        viewportFacts,
      },
    }
    result.passed = Object.entries(result)
      .filter(([key]) => !['frames', 'excerpts'].includes(key))
      .every(([, value]) => value === true)
    fs.writeFileSync(path.join(OUT_DIR, 'release-handtest-result.json'), JSON.stringify(result, null, 2), 'utf8')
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

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
