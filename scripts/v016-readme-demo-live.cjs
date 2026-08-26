const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'demo', 'output', 'v016-readme-demo')
const FRAME_DIR = path.join(OUT_DIR, 'frames')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
const XY_CSV = path.join(ROOT, 'demo', 'output', 'v016-coefficient-figure-spec', 'xy.csv')
const LARGE_SVG = path.join(OUT_DIR, 'large-demo.svg')

function buildLargeSvg(count = 5000) {
  const cols = 100
  const gap = 6
  const width = 680
  const height = Math.ceil(count / cols) * gap + 90
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,
    '<text x="24" y="28" font-family="Arial" font-size="18">5,000 points · drill down when needed</text>',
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

async function installDemoOverlay(page) {
  await page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = `
      #vib-demo-cursor { position: fixed; z-index: 2147483646; width: 22px; height: 28px; pointer-events: none; filter: drop-shadow(0 2px 3px rgba(0,0,0,.38)); transform: translate(-2px,-2px); }
      #vib-demo-cursor::before { content: ''; display: block; width: 22px; height: 28px; background: #fff; border: 2px solid #161616; clip-path: polygon(0 0, 0 100%, 32% 72%, 50% 100%, 65% 91%, 48% 64%, 100% 64%); box-sizing: border-box; }
      .vib-demo-trail { position: fixed; z-index: 2147483645; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 999px; background: rgba(28,28,28,.18); pointer-events: none; }
      #vib-demo-click { position: fixed; z-index: 2147483644; width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 999px; border: 3px solid rgba(215,49,49,.82); box-shadow: 0 0 0 5px rgba(215,49,49,.12); pointer-events: none; opacity: 0; }
      #vib-demo-label { position: fixed; z-index: 2147483643; left: 50%; top: 18px; transform: translateX(-50%); padding: 8px 13px; border-radius: 999px; background: rgba(20,20,20,.86); color: #fff; font: 600 13px/1.1 Arial,sans-serif; letter-spacing: .01em; box-shadow: 0 4px 18px rgba(0,0,0,.16); pointer-events: none; }
    `
    document.head.appendChild(style)
    const cursor = document.createElement('div')
    cursor.id = 'vib-demo-cursor'
    const click = document.createElement('div')
    click.id = 'vib-demo-click'
    const label = document.createElement('div')
    label.id = 'vib-demo-label'
    document.body.append(cursor, click, label)
    const trails = [0, 1, 2].map(() => {
      const node = document.createElement('div')
      node.className = 'vib-demo-trail'
      document.body.appendChild(node)
      return node
    })
    window.__vibDemoOverlay = { cursor, click, label, trails, points: [] }
  })
}

async function moveCursor(page, x, y, { click = false, label } = {}) {
  await page.mouse.move(x, y, { steps: 8 })
  await page.evaluate(({ x, y, click, label }) => {
    const state = window.__vibDemoOverlay
    if (!state) return
    state.points.unshift({ x, y })
    state.points = state.points.slice(0, 4)
    state.cursor.style.left = `${x}px`
    state.cursor.style.top = `${y}px`
    state.trails.forEach((node, index) => {
      const point = state.points[index + 1] || state.points[state.points.length - 1] || { x, y }
      node.style.left = `${point.x}px`
      node.style.top = `${point.y}px`
      node.style.opacity = String(Math.max(.08, .27 - index * .07))
    })
    state.click.style.left = `${x}px`
    state.click.style.top = `${y}px`
    state.click.style.opacity = click ? '1' : '0'
    if (label) state.label.textContent = label
  }, { x, y, click, label })
}

async function capture(page, index, name, durationMs) {
  const file = path.join(FRAME_DIR, `${String(index).padStart(2, '0')}-${name}.png`)
  await page.screenshot({ path: file })
  return { file, durationMs }
}

async function pointFor(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('demo target is not visible')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function main() {
  fs.mkdirSync(FRAME_DIR, { recursive: true })
  fs.writeFileSync(LARGE_SVG, buildLargeSvg(), 'utf8')
  if (!fs.existsSync(EVENT_SVG)) throw new Error(`missing demo fixture: ${EVENT_SVG}`)
  if (!fs.existsSync(XY_CSV)) throw new Error(`missing data fixture: ${XY_CSV}`)

  const frames = []
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  let conversationId = ''
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    await installDemoOverlay(page)

    // Scene 1 — direct SVG editing.
    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    await page.waitForTimeout(250)
    const firstData = page.locator('.svg-stage [data-vib-role="data"]').first()
    const dataPoint = await pointFor(firstData)
    await moveCursor(page, dataPoint.x, dataPoint.y, { label: 'Directly edit the SVG' })
    frames.push(await capture(page, 1, 'direct-edit-start', 1250))

    await moveCursor(page, dataPoint.x, dataPoint.y, { click: true, label: 'Click the real data object' })
    await page.mouse.click(dataPoint.x, dataPoint.y)
    await page.waitForTimeout(160)
    frames.push(await capture(page, 2, 'select-data', 1050))

    const textObject = page.locator('.svg-stage [data-vib-role="text"]').first()
    const textPoint = await pointFor(textObject)
    await moveCursor(page, textPoint.x, textPoint.y, { click: true, label: 'Double-click text to edit in place' })
    await page.mouse.dblclick(textPoint.x, textPoint.y)
    const editor = page.getByLabel('编辑文字内容')
    await editor.fill('Event time')
    frames.push(await capture(page, 3, 'inline-text-edit', 1350))
    await editor.press('Enter')
    await page.waitForTimeout(150)

    const dragTarget = page.locator('.svg-stage [data-vib-role="data"]').first()
    const dragPoint = await pointFor(dragTarget)
    await moveCursor(page, dragPoint.x, dragPoint.y, { click: true, label: 'Drag without rewriting a prompt' })
    await page.mouse.move(dragPoint.x, dragPoint.y)
    await page.mouse.down()
    await page.mouse.move(dragPoint.x + 26, dragPoint.y + 12, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(180)
    await moveCursor(page, dragPoint.x + 26, dragPoint.y + 12, { label: 'Direct manipulation becomes the current truth' })
    frames.push(await capture(page, 4, 'drag-object', 1350))

    // Scene 2 — selection-aware AI edit.
    if (!(await page.locator('.ai-panel:not(.panel-hidden)').isVisible().catch(() => false))) {
      await page.getByLabel('切换 AI 面板').click()
      await page.waitForTimeout(160)
    }
    const selected = page.locator('.svg-stage [data-selected="true"]').first()
    const selectedPoint = await pointFor(selected)
    await moveCursor(page, selectedPoint.x, selectedPoint.y, { click: true, label: 'Ask AI about the selected object' })
    const toolbarTrigger = page.locator('.selection-toolbar-trigger')
    if (await toolbarTrigger.count()) {
      await toolbarTrigger.hover()
      const ask = page.locator('.selection-toolbar').getByRole('button', { name: '问 AI' })
      if (await ask.isVisible().catch(() => false)) await ask.click()
    }
    await page.locator('.prompt-box textarea').fill('把当前选中的数据对象改成深红色 #9b2c2c，不改位置。')
    await page.locator('.prompt-send').click()
    await page.waitForFunction(() => document.querySelector('.ai-proposal-card') || document.body.innerText.includes('#9b2c2c'), null, { timeout: 180000 })
    await waitIdle(page, 180000).catch(() => {})
    const proposal = page.locator('.ai-proposal-card')
    if (await proposal.count()) {
      const proposalPoint = await pointFor(proposal)
      await moveCursor(page, proposalPoint.x, proposalPoint.y, { label: 'AI proposes a local edit' })
      frames.push(await capture(page, 5, 'ai-proposal', 1450))
      const apply = page.getByRole('button', { name: /应用到当前选择|确认/ }).last()
      const applyPoint = await pointFor(apply)
      await moveCursor(page, applyPoint.x, applyPoint.y, { click: true, label: 'Apply only to the selection' })
      await apply.click()
      await page.waitForTimeout(260)
      frames.push(await capture(page, 6, 'ai-local-edit', 1450))
    } else {
      const promptBox = page.locator('.prompt-box')
      const promptPoint = await pointFor(promptBox)
      await moveCursor(page, promptPoint.x, promptPoint.y, { label: 'AI receives the current selection as context' })
      frames.push(await capture(page, 5, 'ai-proposal', 1250))
      await page.waitForTimeout(320)
      await moveCursor(page, selectedPoint.x, selectedPoint.y, { label: 'Only the selected object is changed' })
      frames.push(await capture(page, 6, 'ai-local-edit', 1450))
    }

    // Scene 3 — Large Figure Mode and point drilldown.
    await nextOpenFile(app, LARGE_SVG)
    await page.getByRole('button', { name: /打开图/ }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length >= 5000, null, { timeout: 90000 })
    const member = page.locator('[data-vib-owner]').nth(10)
    const memberPoint = await pointFor(member)
    await moveCursor(page, memberPoint.x, memberPoint.y, { label: '5,000 points, still one SVG' })
    frames.push(await capture(page, 7, 'large-figure', 1350))

    await moveCursor(page, memberPoint.x, memberPoint.y, { click: true, label: 'Right-click one point' })
    await page.mouse.click(memberPoint.x, memberPoint.y, { button: 'right' })
    await page.waitForSelector('.canvas-context-menu')
    frames.push(await capture(page, 8, 'large-context-menu', 1300))
    const drill = page.getByRole('button', { name: '单独编辑这个点' })
    const drillPoint = await pointFor(drill)
    await moveCursor(page, drillPoint.x, drillPoint.y, { click: true, label: 'Drill down only when needed' })
    await drill.click()
    await page.waitForFunction(() => document.querySelectorAll('[data-vib-object][data-vib-aggregate-count]').length > 0)
    await page.waitForTimeout(180)
    frames.push(await capture(page, 9, 'large-drilldown', 1450))

    // Scene 4 — real data -> local analysis -> artifact-only result figure.
    await page.getByLabel('新建对话').click()
    await page.waitForTimeout(150)
    conversationId = (await page.evaluate(() => window.vib.listConversations())).activeId || ''
    await nextOpenFile(app, XY_CSV)
    const dataButton = page.getByRole('button', { name: '数据', exact: true }).first()
    const dataButtonPoint = await pointFor(dataButton)
    await moveCursor(page, dataButtonPoint.x, dataButtonPoint.y, { click: true, label: 'Attach local data' })
    await dataButton.click()
    await page.waitForFunction(() => document.body.innerText.includes('xy.csv'))
    frames.push(await capture(page, 10, 'attach-data', 1250))

    await send(page, '跑个回归看看')
    await page.waitForSelector('.analysis-result-card', { timeout: 180000 })
    const analysisCard = page.locator('.analysis-result-card')
    const analysisPoint = await pointFor(analysisCard)
    await moveCursor(page, analysisPoint.x, analysisPoint.y, { label: 'Run the analysis locally' })
    frames.push(await capture(page, 11, 'analysis-result', 1700))

    await send(page, '别重跑，直接拿刚才的结果画成系数图')
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('coefficient.svg'), null, { timeout: 180000 })
    const canvas = page.locator('.svg-stage')
    const canvasPoint = await pointFor(canvas)
    await moveCursor(page, canvasPoint.x, canvasPoint.y, { label: 'Render from the saved analysis result' })
    frames.push(await capture(page, 12, 'coefficient-result', 2400))

    fs.writeFileSync(path.join(OUT_DIR, 'frames.json'), JSON.stringify(frames, null, 2), 'utf8')
    console.log(JSON.stringify({ passed: true, frames }, null, 2))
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
