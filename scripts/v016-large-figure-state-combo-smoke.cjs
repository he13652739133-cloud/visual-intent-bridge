const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor() {
  const parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 980 720"><rect width="980" height="720" fill="#fff"/><text x="24" y="30" font-family="Arial" font-size="18">State Combo</text>']
  for (let g = 0; g < 8; g++) {
    const tx = 25 + (g % 4) * 235
    const ty = 65 + Math.floor(g / 4) * 310
    const scale = g % 2 === 0 ? 1 : 1.25
    parts.push(`<g id="panel-${g}" transform="translate(${tx} ${ty}) scale(${scale})">`)
    for (let i = 0; i < 600; i++) {
      const x = 8 + (i % 30) * 6
      const y = 8 + Math.floor(i / 30) * 6
      parts.push(`<circle cx="${x}" cy="${y}" r="1.7" fill="#4477AA"/>`)
    }
    parts.push('</g>')
  }
  parts.push('</svg>')
  return parts.join('')
}

async function installMocks(page, svg, savedProject = null) {
  await page.addInitScript(({ svg, savedProject }) => {
    window.__savedProject = savedProject
    window.__savedSvg = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/state-combo.svg', content: svg }),
      openJson: async () => window.__savedProject ? ({ filePath: 'D:/mock/state-combo.vib-project.json', content: window.__savedProject.content || window.__savedProject }) : null,
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/state-combo.vib-project.json' },
      saveSvg: async (payload) => { window.__savedSvg.push(payload.content); return 'D:/mock/state-combo-export.svg' },
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({ provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'ok', actions: [] }) }),
    }
  }, { svg, savedProject })
}

async function clickMember(page, ownerId, additive = false) {
  const member = page.locator(`[data-vib-owner="${ownerId}"]`).nth(10)
  const box = await member.boundingBox()
  if (!box) throw new Error(`missing member ${ownerId}`)
  if (additive) await page.keyboard.down('Control')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  if (additive) await page.keyboard.up('Control')
}

async function dataOrder(page, panelId) {
  return page.evaluate((panelId) => {
    const panel = document.querySelector(`#${panelId}`)
    if (!panel) return []
    const seen = []
    for (const child of panel.children) {
      const owner = child.getAttribute('data-vib-owner')
      if (owner && !seen.includes(owner)) seen.push(owner)
    }
    return seen
  }, panelId)
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const svg = svgFor()

  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(30000)
  await installMocks(page, svg)
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-object].vib-aggregate-layer').length === 8)
  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()

  const owners = await page.locator('[data-vib-object].vib-aggregate-layer').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-vib-object')))
  const [a,b,c,d] = owners
  if (!a || !b || !c || !d) throw new Error('missing owners')

  // Drill one real point from transformed layer A, then style and move it.
  const drillMember = page.locator(`[data-vib-owner="${a}"]`).nth(33)
  const drillSource = await drillMember.getAttribute('data-vib-source-index')
  const drillBox = await drillMember.boundingBox()
  if (!drillSource || !drillBox) throw new Error('missing drill target')
  await page.mouse.click(drillBox.x + drillBox.width/2, drillBox.y + drillBox.height/2, { button: 'right' })
  await page.getByRole('button', { name: /单独编辑这个点/ }).click()
  const soloId = `obj-${drillSource}-solo`
  await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  await page.locator('.style-controls input[type="color"]').nth(1).fill('#ff0066')
  const soloShape = page.locator(`[data-vib-object="${soloId}"] circle`)
  const soloBox = await soloShape.boundingBox()
  if (!soloBox) throw new Error('missing solo box')
  await page.mouse.click(soloBox.x + soloBox.width/2, soloBox.y + soloBox.height/2)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)

  // Group B+C and move together; parents have different scale.
  await page.keyboard.press('Escape')
  await clickMember(page, b)
  await clickMember(page, c, true)
  await page.getByTitle('成组').click()
  await page.waitForTimeout(100)
  await page.keyboard.press('Escape')
  await clickMember(page, b)
  const groupedSelected = await page.locator('.svg-stage [data-selected="true"]').count()
  const bBefore = await page.locator(`[data-vib-owner="${b}"]`).nth(0).boundingBox()
  const cBefore = await page.locator(`[data-vib-owner="${c}"]`).nth(0).boundingBox()
  await page.keyboard.press('Shift+ArrowRight')
  await page.waitForTimeout(320)
  const bAfter = await page.locator(`[data-vib-owner="${b}"]`).nth(0).boundingBox()
  const cAfter = await page.locator(`[data-vib-owner="${c}"]`).nth(0).boundingBox()
  const groupMoveEqual = !!bBefore && !!bAfter && !!cBefore && !!cAfter && Math.abs((bAfter.x-bBefore.x) - (cAfter.x-cBefore.x)) < 0.1

  // Put grouped B+C to front. Because each lives in a different parent, rank must persist even if DOM reordering is per-parent.
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(100)

  // Hide D.
  await page.keyboard.press('Escape')
  await clickMember(page, d)
  await page.getByTitle('隐藏').click()
  await page.waitForTimeout(100)
  const hiddenBeforeSave = await page.locator(`[data-vib-owner="${d}"][display="none"]`).count()

  // Save project.
  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page.evaluate(() => window.__savedProject.content)
  const saved = JSON.parse(savedContent)
  const savedSolo = saved.objects.find((o) => o.id === soloId)
  const savedB = saved.objects.find((o) => o.id === b)
  const savedC = saved.objects.find((o) => o.id === c)
  const savedD = saved.objects.find((o) => o.id === d)
  const savedComboState = Boolean(savedSolo?.aggregateKind === 'detached-member' && savedSolo?.style?.fill && savedSolo?.matrix?.e !== 0 && savedB?.groupId && savedB?.groupId === savedC?.groupId && savedD?.hidden && Number.isFinite(savedB?.stackOrder) && Number.isFinite(savedC?.stackOrder))

  // Fresh renderer: source first, then project.
  await page.close()
  const page2 = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page2.setDefaultTimeout(30000)
  await installMocks(page2, svg, { content: savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page2.getByRole('button', { name: /打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-object].vib-aggregate-layer').length === 8)
  await page2.getByRole('button', { name: /打开项目/ }).click()
  await page2.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  await page2.waitForTimeout(180)

  const restoredSolo = page2.locator(`[data-vib-object="${soloId}"]`)
  const restoredSoloFill = await restoredSolo.locator('circle').evaluate((n) => n.style.fill)
  const restoredSoloTransform = await restoredSolo.getAttribute('transform')
  const restoredDHidden = await page2.locator(`[data-vib-owner="${d}"][display="none"]`).count()

  // Clicking B should restore the group selection of B+C.
  await clickMember(page2, b)
  const restoredGroupedSelection = await page2.locator('.svg-stage [data-selected="true"]').count()

  const result = {
    groupedSelected,
    groupMoveEqual,
    hiddenBeforeSave,
    savedComboState,
    restoredSoloFill,
    restoredSoloTransform,
    restoredDHidden,
    restoredGroupedSelection,
    restoredOrderPanel1: await dataOrder(page2, 'panel-1'),
    restoredOrderPanel2: await dataOrder(page2, 'panel-2'),
  }
  result.passed = groupedSelected === 2 && groupMoveEqual && hiddenBeforeSave === 600 && savedComboState && /255, 0, 102|#ff0066/i.test(restoredSoloFill) && Boolean(restoredSoloTransform && restoredSoloTransform !== 'matrix(1 0 0 1 0 0)') && restoredDHidden === 600 && restoredGroupedSelection === 2
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
