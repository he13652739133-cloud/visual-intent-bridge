const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor() {
  const configs = [
    { tx: 30, ty: 80, scale: 1.0 },
    { tx: 220, ty: 70, scale: 1.5 },
    { tx: 560, ty: 95, scale: 0.8 },
    { tx: 80, ty: 310, scale: 1.2 },
    { tx: 330, ty: 300, scale: 0.9 },
    { tx: 570, ty: 300, scale: 1.3 },
    { tx: 770, ty: 80, scale: 0.7 },
    { tx: 780, ty: 320, scale: 1.0 },
  ]
  const parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 620"><rect width="1100" height="620" fill="#fff"/><text x="24" y="30" font-family="Arial" font-size="18">Transformed command semantics</text>']
  configs.forEach((cfg, gi) => {
    parts.push(`<g data-test-group="${gi}" transform="translate(${cfg.tx} ${cfg.ty}) scale(${cfg.scale})">`)
    for (let i = 0; i < 600; i++) {
      const x = (i % 30) * 2.4
      const y = Math.floor(i / 30) * 4
      parts.push(`<circle cx="${x}" cy="${y}" r="0.8" fill="#4477AA"/>`)
    }
    parts.push('</g>')
  })
  parts.push('</svg>')
  return parts.join('')
}

async function setup(browser) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/transformed-commands.svg', content: svg }),
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, svgFor())
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-aggregate-count]').length === 8)
  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const owners = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-vib-object')))
  return { page, owners }
}

async function clickMember(page, ownerId, additive = false) {
  const member = page.locator(`[data-vib-owner="${ownerId}"]`).nth(20)
  const box = await member.boundingBox()
  if (!box) throw new Error(`missing ${ownerId}`)
  if (additive) await page.keyboard.down('Control')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  if (additive) await page.keyboard.up('Control')
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', ownerId)
}

async function rect(page, ownerId) {
  const r = await page.locator(`[data-vib-object="${ownerId}"]`).boundingBox()
  if (!r) throw new Error(`missing rect ${ownerId}`)
  return r
}

async function waitSelectionBox(page) {
  await page.waitForFunction(() => {
    const box = document.querySelector('.selection-box')
    return box && getComputedStyle(box).display !== 'none'
  })
}

async function testPointerDrag(browser) {
  const { page, owners } = await setup(browser)
  const owner = owners[1]
  await clickMember(page, owner)
  await waitSelectionBox(page)
  const before = await rect(page, owner)
  const hit = page.locator('.selection-hit-area')
  const box = await hit.boundingBox()
  if (!box) throw new Error('missing selection hit area')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  const after = await rect(page, owner)
  const dx = after.x - before.x
  const dy = after.y - before.y
  const passed = Math.abs(dx - 40) < 2.5 && Math.abs(dy) < 1.5
  await page.close()
  return { passed, dx, dy }
}

async function testHandleResize(browser) {
  const { page, owners } = await setup(browser)
  const owner = owners[1]
  await clickMember(page, owner)
  await waitSelectionBox(page)
  const before = await rect(page, owner)
  const handle = page.locator('.resize-handle.e')
  const box = await handle.boundingBox()
  if (!box) throw new Error('missing east resize handle')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  const after = await rect(page, owner)
  const widthDelta = after.width - before.width
  const leftDrift = Math.abs(after.x - before.x)
  const passed = Math.abs(widthDelta - 40) < 3 && leftDrift < 2
  await page.close()
  return { passed, widthDelta, leftDrift }
}

async function testResize(browser) {
  const { page, owners } = await setup(browser)
  const owner = owners[1] // parent scale 1.5
  await clickMember(page, owner)
  const before = await rect(page, owner)
  const widthInput = page.locator('.metric-grid label').filter({ hasText: 'W' }).locator('input')
  const widthValue = Number(await widthInput.inputValue())
  await widthInput.fill(String(widthValue * 1.2))
  await page.waitForTimeout(150)
  const after = await rect(page, owner)
  const widthRatio = after.width / before.width
  const leftDrift = Math.abs(after.x - before.x)
  const passed = Math.abs(widthRatio - 1.2) < 0.03 && leftDrift < 2
  await page.close()
  return { passed, widthRatio, leftDrift, before, after }
}

async function testAlign(browser) {
  const { page, owners } = await setup(browser)
  const [a, b] = owners // scales 1.0 and 1.5
  await clickMember(page, a)
  await clickMember(page, b, true)
  await page.getByTitle('左对齐').click()
  await page.waitForTimeout(150)
  const ra = await rect(page, a)
  const rb = await rect(page, b)
  const error = Math.abs(ra.x - rb.x)
  const passed = error < 2
  await page.close()
  return { passed, error, a: ra.x, b: rb.x }
}

async function testDistribute(browser) {
  const { page, owners } = await setup(browser)
  const [a, b, c] = owners
  await clickMember(page, a)
  await clickMember(page, b, true)
  await clickMember(page, c, true)
  const beforeB = await rect(page, b)
  await page.getByTitle('水平等距').click()
  await page.waitForTimeout(150)
  const ra = await rect(page, a)
  const rb = await rect(page, b)
  const rc = await rect(page, c)
  const gap1 = rb.x - (ra.x + ra.width)
  const gap2 = rc.x - (rb.x + rb.width)
  const gapError = Math.abs(gap1 - gap2)
  const moved = Math.abs(rb.x - beforeB.x)
  const passed = gapError < 2 && moved > 1
  await page.close()
  return { passed, gapError, moved }
}

async function testGroupMove(browser) {
  const { page, owners } = await setup(browser)
  const [a, b] = owners
  await clickMember(page, a)
  await clickMember(page, b, true)
  await page.getByTitle('成组').click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('.svg-stage [data-selected="true"]').length === 0)
  await clickMember(page, a)
  const selected = await page.locator('.svg-stage [data-selected="true"]').count()
  const aBefore = await rect(page, a)
  const bBefore = await rect(page, b)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const aAfter = await rect(page, a)
  const bAfter = await rect(page, b)
  const deltaA = aAfter.x - aBefore.x
  const deltaB = bAfter.x - bBefore.x
  const deltaError = Math.abs(deltaA - deltaB)
  const passed = selected === 2 && Math.abs(deltaA) > 0.1 && deltaError < 0.1
  await page.close()
  return { passed, selected, deltaA, deltaB, deltaError }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const result = {
    pointerDrag: await testPointerDrag(browser),
    handleResize: await testHandleResize(browser),
    resize: await testResize(browser),
    align: await testAlign(browser),
    distribute: await testDistribute(browser),
    groupMove: await testGroupMove(browser),
  }
  result.passed = Object.values(result).every((value) => typeof value !== 'object' || value.passed !== false)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
