const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor() {
  const layerXs = [30, 180, 390, 535, 735, 855]
  const parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 420"><rect width="1000" height="420" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Large command semantics</text>']
  for (let layer = 0; layer < 6; layer++) {
    for (let i = 0; i < 800; i++) {
      const x = layerXs[layer] + (i % 40) * 2
      const y = 60 + Math.floor(i / 40) * 5
      parts.push(`<circle cx="${x}" cy="${y}" r="0.75" fill="#4477AA"/>`)
    }
  }
  parts.push('</svg>')
  return parts.join('')
}

async function setupPage(browser) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.__savedSvg = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/large-command.svg', content: svg }),
      saveSvg: async (payload) => { window.__savedSvg.push(payload.content); return 'D:/mock/large-command-export.svg' },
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
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-aggregate-count]').length === 6)
  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const owners = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-vib-object')))
  if (owners.length !== 6 || owners.some((id) => !id)) throw new Error(`unexpected owners ${owners}`)
  return { page, owners }
}

async function clickOwnerMember(page, ownerId, modifiers = []) {
  const node = page.locator(`[data-vib-owner="${ownerId}"]`).nth(20)
  const box = await node.boundingBox()
  if (!box) throw new Error(`missing member for ${ownerId}`)
  const ctrl = modifiers.includes('Control')
  const shift = modifiers.includes('Shift')
  if (ctrl) await page.keyboard.down('Control')
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  if (shift) await page.keyboard.up('Shift')
  if (ctrl) await page.keyboard.up('Control')
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', ownerId)
}

async function memberTransform(page, ownerId) {
  return page.locator(`[data-vib-owner="${ownerId}"]`).first().getAttribute('transform')
}

async function layerRect(page, ownerId) {
  const box = await page.locator(`[data-vib-object="${ownerId}"]`).boundingBox()
  if (!box) throw new Error(`missing layer box ${ownerId}`)
  return box
}

async function directDataOwnerOrder(page) {
  return page.evaluate(() => Array.from(document.querySelector('.svg-stage svg').children)
    .filter((node) => node.hasAttribute('data-vib-owner'))
    .map((node) => node.getAttribute('data-vib-owner')))
}

async function logicalOwnerOrder(page) {
  return page.evaluate(() => {
    const out = []
    for (const node of Array.from(document.querySelector('.svg-stage svg').children)) {
      const id = node.getAttribute('data-vib-owner')
      if (!id || out.at(-1) === id) continue
      out.push(id)
    }
    return out
  })
}

async function testLock(browser) {
  const { page, owners } = await setupPage(browser)
  const a = owners[0]
  await clickOwnerMember(page, a)
  const before = await memberTransform(page, a)
  await page.getByTitle('锁定').click()
  const lockedFlag = await page.locator(`[data-vib-object="${a}"]`).getAttribute('data-locked')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  const after = await memberTransform(page, a)
  await page.getByTitle('解锁').click()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const unlockedAfter = await memberTransform(page, a)
  const passed = lockedFlag === 'true' && before === after && unlockedAfter !== after
  await page.close()
  return { passed, lockedFlag, unchanged: before === after, unlockMoves: unlockedAfter !== after }
}

async function testResize(browser) {
  const { page, owners } = await setupPage(browser)
  const a = owners[0]
  await clickOwnerMember(page, a)
  const input = page.locator('.metric-grid label').filter({ hasText: 'W' }).locator('input')
  const width = Number(await input.inputValue())
  const before = await memberTransform(page, a)
  await input.fill(String(Math.round(width * 1.18)))
  await page.waitForFunction(({ id, before }) => document.querySelector(`[data-vib-owner="${id}"]`)?.getAttribute('transform') !== before, { id: a, before })
  const after = await memberTransform(page, a)
  const passed = after !== before && /matrix\(/.test(after || '')
  await page.close()
  return { passed, before, after }
}

async function testAlign(browser) {
  const { page, owners } = await setupPage(browser)
  const [a, b] = owners
  await clickOwnerMember(page, a)
  await clickOwnerMember(page, b, ['Control'])
  await page.getByTitle('左对齐').click()
  await page.waitForTimeout(120)
  const ra = await layerRect(page, a)
  const rb = await layerRect(page, b)
  const error = Math.abs(ra.x - rb.x)
  const passed = error < 1.5
  await page.close()
  return { passed, error }
}

async function testDistribute(browser) {
  const { page, owners } = await setupPage(browser)
  const [a, b, c] = owners
  await clickOwnerMember(page, a)
  await clickOwnerMember(page, b, ['Control'])
  await clickOwnerMember(page, c, ['Control'])
  const before = await layerRect(page, b)
  await page.getByTitle('水平等距').click()
  await page.waitForTimeout(120)
  const ra = await layerRect(page, a)
  const rb = await layerRect(page, b)
  const rc = await layerRect(page, c)
  const gap1 = rb.x - (ra.x + ra.width)
  const gap2 = rc.x - (rb.x + rb.width)
  const gapError = Math.abs(gap1 - gap2)
  const moved = Math.abs(rb.x - before.x)
  const passed = gapError < 1.5 && moved > 1
  await page.close()
  return { passed, gapError, moved }
}

async function testGroup(browser) {
  const { page, owners } = await setupPage(browser)
  const [a, b] = owners
  await clickOwnerMember(page, a)
  await clickOwnerMember(page, b, ['Control'])
  await page.getByTitle('成组').click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('.svg-stage [data-selected="true"]').length === 0)
  await clickOwnerMember(page, a)
  const selected = await page.locator('.svg-stage [data-selected="true"]').count()
  const aBefore = await memberTransform(page, a)
  const bBefore = await memberTransform(page, b)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const aAfter = await memberTransform(page, a)
  const bAfter = await memberTransform(page, b)
  await page.getByTitle('解组').click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.querySelectorAll('.svg-stage [data-selected="true"]').length === 0)
  await clickOwnerMember(page, a)
  const selectedAfterUngroup = await page.locator('.svg-stage [data-selected="true"]').count()
  const passed = selected === 2 && aAfter !== aBefore && bAfter !== bBefore && selectedAfterUngroup === 1
  await page.close()
  return { passed, selected, aMoved: aAfter !== aBefore, bMoved: bAfter !== bBefore, selectedAfterUngroup }
}

async function testHideShow(browser) {
  const { page, owners } = await setupPage(browser)
  const a = owners[0]
  await clickOwnerMember(page, a)
  await page.getByTitle('隐藏').click()
  await page.waitForTimeout(100)
  const hiddenMembers = await page.locator(`[data-vib-owner="${a}"][display="none"]`).count()
  const hiddenLayerButton = page.locator('.layer-list button').filter({ hasText: '[隐藏]' }).first()
  await hiddenLayerButton.click()
  await page.getByTitle('显示').click()
  await page.waitForTimeout(100)
  const visibleMembers = await page.locator(`[data-vib-owner="${a}"]:not([display="none"])`).count()
  const passed = hiddenMembers === 800 && visibleMembers === 800
  await page.close()
  return { passed, hiddenMembers, visibleMembers }
}

async function testZOrder(browser) {
  const { page, owners } = await setupPage(browser)
  const a = owners[0]
  const before = await directDataOwnerOrder(page)
  await clickOwnerMember(page, a)
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(120)
  const front = await directDataOwnerOrder(page)
  const zFrontReal = front.at(-1) === a
  await page.getByTitle('置底').click()
  await page.waitForTimeout(120)
  const back = await directDataOwnerOrder(page)
  const zBackReal = back[0] === a
  await page.close()
  return { passed: zFrontReal && zBackReal, beforeFirst: before[0], beforeLast: before.at(-1), frontLast: front.at(-1), backFirst: back[0], zFrontReal, zBackReal }
}

async function testZOrderUndoRedo(browser) {
  const { page, owners } = await setupPage(browser)
  const a = owners[0]
  const before = await logicalOwnerOrder(page)
  await clickOwnerMember(page, a)
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(120)
  const front = await logicalOwnerOrder(page)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(120)
  const undone = await logicalOwnerOrder(page)
  await page.keyboard.press('Control+y')
  await page.waitForTimeout(120)
  const redone = await logicalOwnerOrder(page)
  const passed = front.at(-1) === a && JSON.stringify(undone) === JSON.stringify(before) && redone.at(-1) === a
  await page.close()
  return { passed, before, front, undone, redone }
}

async function testZOrderStep(browser) {
  const { page, owners } = await setupPage(browser)
  const b = owners[1]
  const before = await logicalOwnerOrder(page)
  await clickOwnerMember(page, b)
  await page.getByTitle('上移一层').click()
  await page.waitForTimeout(120)
  const forward = await logicalOwnerOrder(page)
  const forwardWorks = forward[2] === b && forward[1] === owners[2]
  await page.getByTitle('下移一层').click()
  await page.waitForTimeout(120)
  const backward = await logicalOwnerOrder(page)
  const backwardWorks = backward[1] === b && backward[2] === owners[2]
  await page.close()
  return { passed: forwardWorks && backwardWorks, before, forward, backward, forwardWorks, backwardWorks }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const result = {
    lock: await testLock(browser),
    resize: await testResize(browser),
    align: await testAlign(browser),
    distribute: await testDistribute(browser),
    group: await testGroup(browser),
    hideShow: await testHideShow(browser),
    zOrder: await testZOrder(browser),
    zOrderUndoRedo: await testZOrderUndoRedo(browser),
    zOrderStep: await testZOrderStep(browser),
  }
  result.passed = Object.values(result).every((item) => typeof item !== 'object' || item.passed !== false)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
