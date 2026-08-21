const { chromium } = require('playwright')

async function bbox(page, id) {
  const box = await page.locator(`[data-vib-object="${id}"]`).boundingBox()
  if (!box) throw new Error(`${id} missing bbox`)
  return box
}

async function clickObject(page, id, modifiers = []) {
  const box = await bbox(page, id)
  for (const modifier of modifiers) await page.keyboard.down(modifier)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  for (const modifier of [...modifiers].reverse()) await page.keyboard.up(modifier)
  await page.waitForTimeout(100)
}

async function main() {
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-vib-object="obj-3"]')
  await page.waitForTimeout(500)

  const toolbarText = await page.locator('.toolbar').textContent()
  const inspectorText = await page.locator('.inspector-panel').textContent()

  const zoomBefore = await page.locator('.zoom-readout').textContent()
  await page.locator('.canvas-scroll').hover()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -220)
  await page.keyboard.up('Control')
  await page.waitForTimeout(180)
  const zoomAfterWheel = await page.locator('.zoom-readout').textContent()

  await page.keyboard.press('Control+A')
  await page.waitForTimeout(120)
  const selectedAfterAll = await page.locator('[data-vib-object][data-selected="true"]').count()
  await page.keyboard.press('Escape')

  await clickObject(page, 'obj-3')
  await clickObject(page, 'obj-4', ['Control'])
  await page.keyboard.press('Control+G')
  await page.waitForTimeout(160)
  const groupedCount = await page.locator('.layer-list .group-chip').count()
  await page.keyboard.press('Control+Shift+G')
  await page.waitForTimeout(160)
  const groupedAfterUngroup = await page.locator('.layer-list .group-chip').count()

  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-1')
  const fontSizeInput = page.locator('.style-controls input[type="number"]').first()
  await fontSizeInput.fill('19')
  await page.waitForTimeout(180)
  const fontSize = await page.locator('[data-vib-object="obj-1"] text').first().evaluate((node) => node.style.fontSize)

  const textColorInput = page.locator('.style-controls input[type="color"]').first()
  await textColorInput.fill('#cc2200')
  await page.waitForTimeout(180)
  const textColor = await page.locator('[data-vib-object="obj-1"] text').first().evaluate((node) => node.style.fill)

  const result = {
    toolbarText,
    inspectorHasChinese: inspectorText?.includes('组合 / 显示 / 层级') && inspectorText?.includes('修改记录'),
    zoomBefore,
    zoomAfterWheel,
    selectedAfterAll,
    groupedCount,
    groupedAfterUngroup,
    fontSize,
    textColor,
    passed:
      toolbarText?.includes('保存调整') &&
      toolbarText?.includes('套用版式') &&
      inspectorText?.includes('组合 / 显示 / 层级') &&
      inspectorText?.includes('修改记录') &&
      zoomBefore !== zoomAfterWheel &&
      selectedAfterAll >= 4 &&
      groupedCount >= 2 &&
      groupedAfterUngroup === 0 &&
      fontSize === '19px' &&
      ['#cc2200', 'rgb(204, 34, 0)'].includes(textColor),
  }

  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
