const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, 'demo', 'output', 'v016-readme-story')
const EVENT_SVG = path.join(OUT, 'event-study-demo.svg')
const DATA_CSV = path.join(OUT, 'xy-demo.csv')
const LARGE_SVG = path.join(OUT, 'large-demo.svg')
const TEMPLATE_JSON = path.join(OUT, 'layout-demo.vib-template.json')
const FIG3A = path.join(ROOT, 'demo', 'assets', 'fig3a.svg')
const FIG3B = path.join(ROOT, 'demo', 'assets', 'fig3b.svg')

function eventStudySvg() {
  const width = 780
  const height = 440
  const plot = { x: 92, y: 48, w: 620, h: 310 }
  const periods = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]
  const values = [-0.07, -0.05, -0.03, -0.015, 0, 0.02, 0.05, 0.08, 0.11, 0.135, 0.15]
  const yMin = -0.12
  const yMax = 0.20
  const xFor = (index) => plot.x + (index / (periods.length - 1)) * plot.w
  const yFor = (value) => plot.y + (1 - (value - yMin) / (yMax - yMin)) * plot.h
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,
    `<line x1="${plot.x}" y1="${yFor(0)}" x2="${plot.x + plot.w}" y2="${yFor(0)}" stroke="#b8b8b8" stroke-dasharray="5 5"/>`,
    `<line x1="${xFor(4)}" y1="${plot.y}" x2="${xFor(4)}" y2="${plot.y + plot.h}" stroke="#c4c4c4" stroke-dasharray="4 4"/>`,
  ]
  const poly = []
  values.forEach((value, index) => {
    const x = xFor(index)
    const y = yFor(value)
    const err = index === 4 ? 0 : 0.025 + index * 0.0015
    const top = yFor(value + err)
    const bottom = yFor(value - err)
    out.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="#315f9f" stroke-width="1.8"/>`)
    out.push(`<line x1="${x - 6}" y1="${top}" x2="${x + 6}" y2="${top}" stroke="#315f9f" stroke-width="1.8"/>`)
    out.push(`<line x1="${x - 6}" y1="${bottom}" x2="${x + 6}" y2="${bottom}" stroke="#315f9f" stroke-width="1.8"/>`)
    out.push(`<circle cx="${x}" cy="${y}" r="5" fill="#315f9f"/>`)
    poly.push(`${x},${y}`)
    out.push(`<text x="${x}" y="388" text-anchor="middle" font-family="Arial" font-size="13" fill="#333">${periods[index]}</text>`)
  })
  out.push(`<polyline points="${poly.join(' ')}" fill="none" stroke="#315f9f" stroke-width="2"/>`)
  out.push(`<text x="402" y="425" text-anchor="middle" font-family="Arial" font-size="15" fill="#222">Relative event time</text>`)
  out.push(`<text x="24" y="210" transform="rotate(-90 24 210)" text-anchor="middle" font-family="Arial" font-size="15" fill="#222">Estimate</text>`)
  out.push('</svg>')
  return out.join('')
}

function largeSvg(count = 20000) {
  const cols = 200
  const gap = 3.2
  const width = 720
  const height = Math.ceil(count / cols) * gap + 92
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">`, `<rect width="${width}" height="${height}" fill="#fff"/>`, '<text x="24" y="30" font-family="Arial" font-size="18">20,000 SVG points</text>']
  for (let i = 0; i < count; i += 1) {
    const x = 38 + (i % cols) * gap
    const y = 56 + Math.floor(i / cols) * gap
    out.push(`<circle cx="${x}" cy="${y}" r="1.15" fill="#4477AA"/>`)
  }
  out.push('</svg>')
  return out.join('')
}

function ensureFixtures() {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(EVENT_SVG, eventStudySvg(), 'utf8')
  fs.writeFileSync(DATA_CSV, 'x,y\n1,2.1\n2,4.0\n3,6.2\n4,8.1\n5,10.0\n6,12.1\n', 'utf8')
  fs.writeFileSync(LARGE_SVG, largeSvg(), 'utf8')
  try { fs.unlinkSync(TEMPLATE_JSON) } catch {}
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

async function point(locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('demo target is not visible')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const FULL_CAMERA = { cx: 744, cy: 420, zoom: 1 }

async function fullCameraFor(page) {
  return page.evaluate(() => ({ cx: window.innerWidth / 2, cy: window.innerHeight / 2, zoom: 1 }))
}

async function cameraOn(locator, zoom = 1.42) {
  const b = await locator.boundingBox()
  if (!b) return FULL_CAMERA
  return {
    cx: b.x + b.width / 2,
    cy: b.y + b.height / 2,
    zoom,
  }
}

async function centerStageAndGetCamera(page, zoom = 1.42) {
  await page.evaluate(() => {
    const scroll = document.querySelector('.canvas-scroll')
    const stage = document.querySelector('.svg-stage-shell')
    if (!(scroll instanceof HTMLElement) || !(stage instanceof HTMLElement)) return

    const viewport = scroll.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    const stageCenterInScrollX = scroll.scrollLeft + (stageRect.left - viewport.left) + stageRect.width / 2
    const stageCenterInScrollY = scroll.scrollTop + (stageRect.top - viewport.top) + stageRect.height / 2
    const maxLeft = Math.max(0, scroll.scrollWidth - scroll.clientWidth)
    const maxTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight)
    scroll.scrollLeft = Math.min(maxLeft, Math.max(0, stageCenterInScrollX - scroll.clientWidth / 2))
    scroll.scrollTop = Math.min(maxTop, Math.max(0, stageCenterInScrollY - scroll.clientHeight / 2))
  })
  await page.waitForTimeout(80)

  return page.evaluate((zoomValue) => {
    const stage = document.querySelector('.svg-stage-shell')
    if (!(stage instanceof HTMLElement)) return { cx: window.innerWidth / 2, cy: window.innerHeight / 2, zoom: zoomValue }
    const rect = stage.getBoundingClientRect()
    return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, zoom: zoomValue }
  }, zoom)
}

async function waitIdle(page, timeout = 300000) {
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout })
}

async function newConversation(page) {
  if (!(await page.locator('.ai-panel:not(.panel-hidden)').isVisible().catch(() => false))) {
    await page.getByLabel('切换 AI 面板').click()
    await page.waitForTimeout(120)
  }
  await page.getByLabel('新建对话').click()
  await page.waitForTimeout(150)
}

async function openSvg(app, page, filePath, expectedName) {
  await nextOpenFile(app, filePath)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction((name) => document.querySelector('.canvas-head strong')?.textContent?.includes(name), expectedName)
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(260)
}

async function recordDemo(page, name, title, fn) {
  const dir = path.join(OUT, name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const coordinateSpace = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio || 1,
  }))
  const frames = []
  let n = 0
  const shot = async ({ caption, locator = null, camera = null, zoom = 1.42, hold = 900, transition = 560 }) => {
    n += 1
    const file = path.join(dir, `${String(n).padStart(2, '0')}.png`)
    await page.screenshot({ path: file })
    let focus = camera || FULL_CAMERA
    if (!camera && locator) focus = await cameraOn(locator, zoom)
    frames.push({ file, caption, camera: focus, hold, transition })
  }
  await fn(shot)
  const manifest = { title, fps: 12, width: 1200, height: 675, coordinateSpace, frames }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  return manifest
}

async function main() {
  ensureFixtures()
  const wanted = process.argv[2] || 'all'
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  const manifests = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    page.on('dialog', async (dialog) => dialog.accept())

    // 1. Direct editing — no AI needed.
    if (wanted === 'all' || wanted === 'direct-edit') manifests.push(await recordDemo(page, 'direct-edit', 'Edit the figure. No re-prompting.', async (shot) => {
      if (await page.locator('.ai-panel:not(.panel-hidden)').isVisible().catch(() => false)) await page.getByLabel('切换 AI 面板').click()
      await openSvg(app, page, EVENT_SVG, 'event-study-demo.svg')
      const fullCamera = await fullCameraFor(page)
      const stage = page.locator('.svg-stage-shell')
      const firstPoint = page.locator('.svg-stage [data-vib-role="data"]').filter({ has: page.locator('circle') }).first()
      const p = await point(firstPoint)
      await page.mouse.move(p.x, p.y)
      await shot({ caption: 'AI / R / Python gives you an SVG.', camera: fullCamera, hold: 1100, transition: 680 })
      await page.mouse.click(p.x, p.y)
      await page.waitForTimeout(180)
      const closeCamera = await centerStageAndGetCamera(page, 1.42)
      await shot({ caption: 'Click the real SVG object.', camera: closeCamera, hold: 900 })

      const text = page.locator('.svg-stage [data-vib-role="text"]').filter({ hasText: 'Relative event time' }).first()
      const tp = await point(text)
      await page.mouse.dblclick(tp.x, tp.y)
      const editor = page.getByLabel('编辑文字内容')
      await editor.fill('Event time')
      await shot({ caption: 'Double-click and edit text in place.', camera: closeCamera, hold: 1100 })
      await editor.press('Enter')
      await page.waitForTimeout(100)

      const moved = page.locator('.svg-stage [data-vib-role="data"]').filter({ has: page.locator('circle') }).nth(8)
      const mp = await point(moved)
      await page.mouse.move(mp.x, mp.y)
      await page.mouse.down()
      await page.mouse.move(mp.x + 42, mp.y - 18, { steps: 14 })
      await page.mouse.up()
      await page.waitForTimeout(140)
      await shot({ caption: 'Drag it where you want. That edit is now the truth.', camera: fullCamera, hold: 1500, transition: 680 })
    }))

    // 2. Selection-aware AI — fresh conversation.
    if (wanted === 'all' || wanted === 'selection-ai') manifests.push(await recordDemo(page, 'selection-ai', 'Point first. Then ask AI.', async (shot) => {
      await newConversation(page)
      await openSvg(app, page, EVENT_SVG, 'event-study-demo.svg')
      const fullCamera = await fullCameraFor(page)
      const stage = page.locator('.svg-stage-shell')
      const target = page.locator('.svg-stage [data-vib-role="data"]').filter({ has: page.locator('circle') }).nth(7)
      const p = await point(target)
      await page.mouse.click(p.x, p.y)
      await page.waitForTimeout(120)
      await shot({ caption: 'Fresh conversation. Select exactly what you mean.', camera: fullCamera, hold: 1100, transition: 680 })

      const trigger = page.locator('.selection-toolbar-trigger')
      if (await trigger.count()) {
        await trigger.hover()
        const ask = page.locator('.selection-toolbar').getByRole('button', { name: '问 AI' })
        if (await ask.isVisible().catch(() => false)) await ask.click()
      }
      const input = page.locator('.prompt-box textarea')
      await input.fill('只把当前选中的数据点改成深红色 #9b2c2c，其他对象和位置都不动。')
      const aiPanel = page.locator('.ai-panel')
      await shot({ caption: 'Selection is context. The prompt can stay short.', locator: aiPanel, zoom: 1.48, hold: 1400 })
      await page.locator('.prompt-send').click()
      await waitIdle(page, 180000)
      await page.waitForTimeout(220)
      const apply = page.getByRole('button', { name: /应用到当前选择|确认/ }).last()
      if (await apply.isVisible().catch(() => false)) {
        await shot({ caption: 'AI proposes a local delta — not a redraw.', locator: aiPanel, zoom: 1.48, hold: 1100 })
        await apply.click()
        await page.waitForTimeout(250)
      }
      await shot({ caption: 'Only the selected point changes.', camera: fullCamera, hold: 1500, transition: 680 })
    }))

    // 3. One request: data -> local analysis -> artifact -> figure.
    if (wanted === 'all' || wanted === 'analysis-loop') manifests.push(await recordDemo(page, 'analysis-loop', 'Data → analysis → editable result figure.', async (shot) => {
      await newConversation(page)
      const fullCamera = await fullCameraFor(page)
      await nextOpenFile(app, DATA_CSV)
      const dataButton = page.getByRole('button', { name: '数据', exact: true }).first()
      const dbp = await point(dataButton)
      await dataButton.click()
      await page.waitForFunction(() => document.body.innerText.includes('xy-demo.csv'))
      await shot({ caption: 'Attach a local CSV / XLSX.', camera: fullCamera, hold: 1100, transition: 680 })

      const input = page.locator('.prompt-box textarea')
      const aiPanel = page.locator('.ai-panel')
      await input.fill('跑个回归看看')
      await shot({ caption: 'Ask for the analysis in plain language.', locator: aiPanel, zoom: 1.48, hold: 1150 })
      await page.locator('.prompt-send').click()
      await page.waitForSelector('.analysis-result-card', { timeout: 180000 })
      await waitIdle(page, 180000).catch(() => {})
      const card = page.locator('.analysis-result-card')
      await shot({ caption: 'R / Python runs locally. The result becomes an artifact.', locator: aiPanel, zoom: 1.48, hold: 1600, transition: 560 })

      await input.fill('别重跑，直接拿刚才的结果画成系数图')
      await shot({ caption: 'Now render the saved result — do not estimate again.', locator: aiPanel, zoom: 1.48, hold: 1250, transition: 680 })
      await page.locator('.prompt-send').click()
      await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('coefficient.svg'), null, { timeout: 180000 })
      await waitIdle(page, 180000).catch(() => {})
      const stage = page.locator('.svg-stage-shell')
      await shot({ caption: 'The saved result becomes a figure.', camera: fullCamera, hold: 1050, transition: 680 })
      await shot({ caption: 'The result figure is still a real editable SVG.', locator: stage, zoom: 1.38, hold: 1500, transition: 680 })
      const coeff = page.locator('.svg-stage [data-vib-role="data"]').first()
      if (await coeff.count()) {
        const kp = await point(coeff)
        await page.mouse.click(kp.x, kp.y)
        await shot({ caption: 'Select and edit it like any other figure.', camera: fullCamera, hold: 1200, transition: 680 })
      }
    }))

    // 4. Layout template transfer — target keeps its own content.
    if (wanted === 'all' || wanted === 'template-transfer') manifests.push(await recordDemo(page, 'template-transfer', 'Transfer layout, not data.', async (shot) => {
      if (await page.locator('.ai-panel:not(.panel-hidden)').isVisible().catch(() => false)) await page.getByLabel('切换 AI 面板').click()
      await openSvg(app, page, FIG3B, 'fig3b.svg')
      const fullCamera = await fullCameraFor(page)
      const stage = page.locator('.svg-stage-shell')
      const target = page.locator('.svg-stage [data-vib-object]:not([data-locked="true"])').first()
      const p = await point(target)
      await page.mouse.click(p.x, p.y)
      await page.keyboard.press('Shift+ArrowRight')
      await page.keyboard.press('Shift+ArrowRight')
      await page.keyboard.press('Shift+ArrowDown')
      await page.waitForTimeout(320)
      await shot({ caption: 'Tune the layout once on Fig3B.', camera: fullCamera, hold: 1250, transition: 680 })

      await nextSaveFile(app, TEMPLATE_JSON)
      const saveTemplate = page.getByRole('button', { name: /做成模板/ })
      const stp = await point(saveTemplate)
      await saveTemplate.click()
      await page.waitForFunction((targetPath) => document.body.innerText.includes('模板') || targetPath.length > 0, TEMPLATE_JSON).catch(() => {})
      await page.waitForTimeout(180)
      await shot({ caption: 'Save only the layout as a template.', locator: page.locator('.topbar'), zoom: 1.55, hold: 1050, transition: 680 })

      await openSvg(app, page, FIG3A, 'fig3a.svg')
      await shot({ caption: 'Open Fig3A — its own data and text are untouched.', camera: fullCamera, hold: 1200 })
      await nextOpenFile(app, TEMPLATE_JSON)
      const applyTemplate = page.getByRole('button', { name: /套用模板/ })
      const atp = await point(applyTemplate)
      await applyTemplate.click()
      await page.waitForTimeout(420)
      await shot({ caption: 'Apply the layout. Fig3A keeps its own content.', camera: fullCamera, hold: 1700, transition: 680 })
    }))

    // 5. Extra: very large SVGs remain editable.
    if (wanted === 'all' || wanted === 'large-figure') manifests.push(await recordDemo(page, 'large-figure', '20,000 SVG primitives. Still editable.', async (shot) => {
      await openSvg(app, page, LARGE_SVG, 'large-demo.svg')
      const fullCamera = await fullCameraFor(page)
      await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length >= 20000, null, { timeout: 120000 })
      const stage = page.locator('.svg-stage-shell')
      const member = page.locator('[data-vib-owner]').nth(60)
      const p = await point(member)
      await shot({ caption: '20,000 primitives stay in the original SVG.', camera: fullCamera, hold: 1200, transition: 680 })
      await page.mouse.click(p.x, p.y, { button: 'right' })
      await page.waitForSelector('.canvas-context-menu')
      const menu = page.locator('.canvas-context-menu')
      await shot({ caption: 'Work at the data-layer level by default.', locator: menu, hold: 1000 })
      const drill = page.getByRole('button', { name: '单独编辑这个点' })
      const dp = await point(drill)
      await drill.click()
      await page.waitForTimeout(220)
      await shot({ caption: 'Drill into one real point only when you need it.', camera: fullCamera, hold: 1500, transition: 680 })
    }))

    fs.writeFileSync(path.join(OUT, 'manifests.json'), JSON.stringify(manifests, null, 2), 'utf8')
    console.log(JSON.stringify({ passed: true, demos: manifests.map((m) => ({ title: m.title, frames: m.frames.length })) }, null, 2))
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
