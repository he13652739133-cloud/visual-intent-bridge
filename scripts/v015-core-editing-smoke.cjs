const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
  <rect x="-30" y="-20" width="660" height="440" fill="#fff"/>
  <text id="title" x="45" y="42" font-family="Arial" font-size="24" fill="#111">Demo Title</text>
  <rect id="a" x="80" y="110" width="52" height="42" fill="#4f74d0"/>
  <rect id="b" x="245" y="165" width="66" height="48" fill="#6d8fda"/>
  <rect id="c" x="445" y="230" width="58" height="44" fill="#a8c7f0"/>
</svg>`

async function clickObject(page, id, modifiers = []) {
  const box = await page.locator(`[data-vib-object="${id}"]`).boundingBox()
  if (!box) throw new Error(`${id} missing`)
  for (const modifier of modifiers) await page.keyboard.down(modifier)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  for (const modifier of [...modifiers].reverse()) await page.keyboard.up(modifier)
  await page.waitForTimeout(80)
}

async function objectBox(page, id) {
  const box = await page.locator(`[data-vib-object="${id}"]`).boundingBox()
  if (!box) throw new Error(`${id} missing bbox`)
  return box
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  await page.addInitScript(({ SVG }) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/core-edit.svg', content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({
        provider: 'deepseek', model: 'mock', thinking: 'disabled',
        content: JSON.stringify({ reply: '把当前标题改成绿色并放大到 32。', actions: [{ type: 'style', patch: { textColor: '#00aa00', fontSize: 32 } }] }),
      }),
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object="obj-4"]')

  const background = page.locator('[data-vib-object="obj-0"]')
  const backgroundLocked = await background.getAttribute('data-locked')
  const backgroundPointer = await background.evaluate((node) => node.style.pointerEvents)

  // Ctrl+A should follow normal office-app expectations: select editable content,
  // not locked canvas/panel backgrounds.
  await page.keyboard.press('Control+A')
  await page.waitForTimeout(80)
  const selectedAfterAll = await page.locator('[data-vib-object][data-selected="true"]').count()
  const backgroundSelectedAfterAll = await background.getAttribute('data-selected')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Tab')
  await page.waitForTimeout(60)
  const selectedAfterTab = await page.locator('[data-vib-object][data-selected="true"]').count()
  const backgroundSelectedAfterTab = await background.getAttribute('data-selected')
  await page.keyboard.press('Escape')

  // Manual text style controls.
  await clickObject(page, 'obj-1')
  await page.getByLabel('切换属性面板').click()
  const fontInput = page.locator('.style-controls input[type="number"]').first()
  const textColorInput = page.locator('.style-controls input[type="color"]').first()
  await fontInput.fill('28')
  await textColorInput.fill('#cc2200')
  await page.waitForTimeout(120)
  const manualFont = await page.locator('[data-vib-object="obj-1"] text').evaluate((node) => node.style.fontSize)
  const manualColor = await page.locator('[data-vib-object="obj-1"] text').evaluate((node) => node.style.fill)

  // AI style edit on the same selected text.
  await page.locator('.selection-toolbar-trigger').hover()
  await page.locator('.selection-toolbar').getByRole('button', { name: '问 AI' }).click()
  await page.locator('.prompt-box textarea').fill('把这个标题改成绿色，字号32')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name: '应用到当前选择' }).click()
  await page.waitForTimeout(160)
  const aiFont = await page.locator('[data-vib-object="obj-1"] text').evaluate((node) => node.style.fontSize)
  const aiColor = await page.locator('[data-vib-object="obj-1"] text').evaluate((node) => node.style.fill)

  // Select the 3 rectangles and align left.
  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-2')
  await clickObject(page, 'obj-3', ['Control'])
  await clickObject(page, 'obj-4', ['Control'])
  await page.getByTitle('左对齐').click()
  await page.waitForTimeout(120)
  const aligned = await Promise.all(['obj-2', 'obj-3', 'obj-4'].map((id) => objectBox(page, id)))
  const alignedSpread = Math.max(...aligned.map((box) => box.x)) - Math.min(...aligned.map((box) => box.x))

  // Undo and distribute horizontally.
  await page.keyboard.press('Control+Z')
  await page.waitForTimeout(120)
  await page.getByTitle('水平等距').click()
  await page.waitForTimeout(120)
  const distributed = await Promise.all(['obj-2', 'obj-3', 'obj-4'].map((id) => objectBox(page, id)))
  distributed.sort((x, y) => x.x - y.x)
  const gap1 = distributed[1].x - (distributed[0].x + distributed[0].width)
  const gap2 = distributed[2].x - (distributed[1].x + distributed[1].width)

  // Group/ungroup muscle memory.
  await page.keyboard.press('Control+G')
  await page.waitForTimeout(100)
  const groupChips = await page.locator('.layer-list .group-chip').count()
  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-2')
  const selectedWhenGrouped = await page.locator('[data-vib-object][data-selected="true"]').count()
  await page.keyboard.press('Control+Shift+G')
  await page.waitForTimeout(100)
  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-2')
  const selectedAfterUngroup = await page.locator('[data-vib-object][data-selected="true"]').count()

  // Lock/unlock and hide/show.
  await page.getByTitle('锁定').click()
  await page.waitForTimeout(80)
  const locked = await page.locator('[data-vib-object="obj-2"]').getAttribute('data-locked')
  await page.getByTitle('解锁').click()
  await page.waitForTimeout(80)
  const unlocked = await page.locator('[data-vib-object="obj-2"]').getAttribute('data-locked')
  await page.getByTitle('隐藏').click()
  await page.waitForTimeout(80)
  const hiddenDisplay = await page.locator('[data-vib-object="obj-2"]').evaluate((node) => node.style.display)
  await page.locator('.layer-search').fill('obj-2')
  const layerA = page.locator('.layer-list button').first()
  await layerA.click()
  await page.locator('.layer-search').fill('')
  await page.getByTitle('显示').click()
  await page.waitForTimeout(80)
  const shownDisplay = await page.locator('[data-vib-object="obj-2"]').evaluate((node) => node.style.display)

  // z-order: selected obj-2 should become last editable wrapper after 置顶.
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(80)
  const lastObjectId = await page.locator('.svg-stage [data-vib-object]').last().getAttribute('data-vib-object')

  const result = {
    backgroundLocked,
    backgroundPointer,
    selectedAfterAll,
    backgroundSelectedAfterAll,
    selectedAfterTab,
    backgroundSelectedAfterTab,
    manualFont,
    manualColor,
    aiFont,
    aiColor,
    alignedSpread,
    gaps: [gap1, gap2],
    groupChips,
    selectedWhenGrouped,
    selectedAfterUngroup,
    locked,
    unlocked,
    hiddenDisplay,
    shownDisplay,
    lastObjectId,
  }
  result.passed = Boolean(
    backgroundLocked === 'true' && backgroundPointer === 'none' && selectedAfterAll === 4 && backgroundSelectedAfterAll !== 'true' && selectedAfterTab === 1 && backgroundSelectedAfterTab !== 'true' &&
    manualFont === '28px' && ['#cc2200', 'rgb(204, 34, 0)'].includes(manualColor) &&
    aiFont === '32px' && ['#00aa00', 'rgb(0, 170, 0)'].includes(aiColor) &&
    alignedSpread < 1.5 && Math.abs(gap1 - gap2) < 1.5 &&
    groupChips >= 3 && selectedWhenGrouped === 3 && selectedAfterUngroup === 1 &&
    locked === 'true' && unlocked === 'false' && hiddenDisplay === 'none' && shownDisplay !== 'none' &&
    lastObjectId === 'obj-2'
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
