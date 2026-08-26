const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Drilldown</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.__savedSvg = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/drill.svg', content: svg }),
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveSvg: async (p) => { window.__savedSvg.push(p.content); return 'D:/mock/drill-export.svg' },
    }
  }, svgFor())

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const member = page.locator('[data-vib-owner]').nth(10)
  const owner = await member.getAttribute('data-vib-owner')
  const sourceIndex = await member.getAttribute('data-vib-source-index')
  const box = await member.boundingBox()
  if (!owner || !sourceIndex || !box) throw new Error('missing aggregate member')

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  const drillButton = page.getByRole('button', { name: '单独编辑这个点' })
  const drillVisible = await drillButton.isVisible()
  await drillButton.click()

  const soloId = `obj-${sourceIndex}-solo`
  await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  const solo = page.locator(`[data-vib-object="${soloId}"]`)
  const selectedSolo = (await solo.getAttribute('data-selected')) === 'true'
  const soloMemberCount = await solo.locator('circle').count()
  const stillOwned = await page.locator(`[data-vib-owner="${owner}"][data-vib-source-index="${sourceIndex}"]`).count()
  const ownerCount = Number(await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))

  await page.keyboard.press('Control+z')
  await page.waitForFunction((id) => !document.querySelector(`[data-vib-object="${id}"]`), soloId)
  const undoRestoredOwner = await page.locator(`[data-vib-owner="${owner}"][data-vib-source-index="${sourceIndex}"]`).count()
  const undoOwnerCount = Number(await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))
  await page.keyboard.press('Control+y')
  await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  const redoDetached = await page.locator(`[data-vib-owner="${owner}"][data-vib-source-index="${sourceIndex}"]`).count()
  const redoOwnerCount = Number(await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))

  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const fill = page.locator('.style-controls input[type="color"]').nth(1)
  await fill.fill('#ff0066')
  await page.waitForTimeout(100)

  const soloCircle = solo.locator('circle')
  const soloFill = await soloCircle.evaluate((node) => node.style.fill)
  const otherPink = await page.locator(`[data-vib-owner="${owner}"][style*="255, 0, 102"], [data-vib-owner="${owner}"][style*="#ff0066"]`).count()

  const soloBox = await soloCircle.boundingBox()
  if (!soloBox) throw new Error('missing solo point')
  await page.mouse.click(soloBox.x + soloBox.width / 2, soloBox.y + soloBox.height / 2)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const soloTransform = await solo.getAttribute('transform')

  await page.getByRole('button', { name: /导出/ }).click()
  await page.waitForFunction(() => window.__savedSvg.length === 1)
  const exported = await page.evaluate(() => window.__savedSvg[0])
  const exportHasSoloFill = /fill:\s*#ff0066|fill:\s*rgb\(255,\s*0,\s*102\)/i.test(exported)
  const exportHasSoloMove = /matrix\(1 0 0 1 1 0\)/.test(exported)

  const soloSelectionBox = await page.locator('.selection-box').boundingBox()
  if (!soloSelectionBox) throw new Error('missing solo selection box before reattach')
  await page.mouse.click(soloSelectionBox.x + soloSelectionBox.width / 2, soloSelectionBox.y + soloSelectionBox.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  const reattachButton = page.getByRole('button', { name: '收回这个元素（保留修改）' })
  const reattachVisible = await reattachButton.isVisible()
  await reattachButton.click()
  await page.waitForFunction((id) => !document.querySelector(`[data-vib-object="${id}"]`), soloId)
  const reattachedMember = page.locator(`[data-vib-owner="${owner}"][data-vib-source-index="${sourceIndex}"]`)
  const reattachedOwned = await reattachedMember.count()
  const reattachedOwnerCount = Number(await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))
  const reattachedFill = await reattachedMember.evaluate((node) => node.style.fill)
  const reattachedTransform = await reattachedMember.getAttribute('transform')

  await page.keyboard.press('Control+z')
  await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  const undoReattachOwnerCount = Number(await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))
  const undoReattachSoloFill = await page.locator(`[data-vib-object="${soloId}"] circle`).evaluate((node) => node.style.fill)
  const undoReattachSoloTransform = await page.locator(`[data-vib-object="${soloId}"]`).getAttribute('transform')
  await page.keyboard.press('Control+y')
  await page.waitForFunction((id) => !document.querySelector(`[data-vib-object="${id}"]`), soloId)
  const redoReattachOwnerCount = Number(await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))
  const redoReattachFill = await reattachedMember.evaluate((node) => node.style.fill)
  const redoReattachTransform = await reattachedMember.getAttribute('transform')

  const ownerSelectedAfterReattach = (await page.locator(`[data-vib-object="${owner}"]`).getAttribute('data-selected')) === 'true'
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const movedOverrideTransform = await reattachedMember.getAttribute('transform')
  const regularMember = page.locator(`[data-vib-owner="${owner}"]`).filter({ hasNot: page.locator(`[data-vib-source-index="${sourceIndex}"]`) }).first()
  const regularTransform = await regularMember.getAttribute('transform')

  await page.getByRole('button', { name: /导出/ }).click()
  await page.waitForFunction(() => window.__savedSvg.length === 2)
  const reattachedExport = await page.evaluate(() => window.__savedSvg[1])
  const reattachedExportKeepsFill = /fill:\s*#ff0066|fill:\s*rgb\(255,\s*0,\s*102\)/i.test(reattachedExport)

  const result = {
    drillVisible,
    selectedSolo,
    soloMemberCount,
    stillOwned,
    ownerCount,
    undoRestoredOwner,
    undoOwnerCount,
    redoDetached,
    redoOwnerCount,
    soloFill,
    otherPink,
    soloTransform,
    exportHasSoloFill,
    exportHasSoloMove,
    reattachVisible,
    reattachedOwned,
    reattachedOwnerCount,
    reattachedFill,
    reattachedTransform,
    undoReattachOwnerCount,
    undoReattachSoloFill,
    undoReattachSoloTransform,
    redoReattachOwnerCount,
    redoReattachFill,
    redoReattachTransform,
    ownerSelectedAfterReattach,
    movedOverrideTransform,
    regularTransform,
    reattachedExportKeepsFill,
  }
  result.passed = drillVisible && selectedSolo && soloMemberCount === 1 && stillOwned === 0 && ownerCount === 799 && undoRestoredOwner === 1 && undoOwnerCount === 800 && redoDetached === 0 && redoOwnerCount === 799 && /255, 0, 102|#ff0066/i.test(soloFill) && otherPink === 0 && Boolean(soloTransform?.includes('1 0')) && exportHasSoloFill && exportHasSoloMove
    && reattachVisible && reattachedOwned === 1 && reattachedOwnerCount === 800 && /255, 0, 102|#ff0066/i.test(reattachedFill) && Boolean(reattachedTransform?.includes('1 0'))
    && undoReattachOwnerCount === 799 && /255, 0, 102|#ff0066/i.test(undoReattachSoloFill) && Boolean(undoReattachSoloTransform?.includes('1 0'))
    && redoReattachOwnerCount === 800 && /255, 0, 102|#ff0066/i.test(redoReattachFill) && Boolean(redoReattachTransform?.includes('1 0'))
    && ownerSelectedAfterReattach && /matrix\(1 0 0 1 2 0\)/.test(movedOverrideTransform || '') && /matrix\(1 0 0 1 1 0\)/.test(regularTransform || '') && reattachedExportKeepsFill
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
