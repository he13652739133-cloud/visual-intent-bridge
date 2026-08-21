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
  await page.waitForTimeout(120)
}

async function selectedCount(page) {
  return page.locator('[data-vib-object][data-selected="true"]').count()
}

async function transform(page, id) {
  return page.locator(`[data-vib-object="${id}"]`).getAttribute('transform')
}

async function main() {
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-vib-object="obj-2"]')
  await page.waitForTimeout(800)
  await page.getByLabel('切换属性面板').click()
  await page.waitForTimeout(120)

  await clickObject(page, 'obj-2')
  const widthBefore = Number(await page.locator('.metric-grid input').nth(2).inputValue())
  await page.locator('.metric-grid input').nth(2).fill(String(Math.round(widthBefore + 40)))
  await page.waitForTimeout(300)
  const widthAfter = Number(await page.locator('.metric-grid input').nth(2).inputValue())

  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-2')
  await clickObject(page, 'obj-3', ['Control'])
  await page.getByTitle('左对齐').click()
  await page.waitForTimeout(300)
  const plotLeft = (await bbox(page, 'obj-2')).x
  const legendLeft = (await bbox(page, 'obj-3')).x

  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-2')
  await clickObject(page, 'obj-3', ['Control'])
  await clickObject(page, 'obj-4', ['Control'])
  await page.getByTitle('水平等距').click()
  await page.waitForTimeout(300)
  const editAfterDistribute = await page.locator('.edit-list').textContent()

  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-3')
  await clickObject(page, 'obj-4', ['Control'])
  await page.getByTitle('成组').click()
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-3')
  const groupSelectedCount = await selectedCount(page)
  const legendBeforeGroupMove = await transform(page, 'obj-3')
  const noteBeforeGroupMove = await transform(page, 'obj-4')
  const legendBox = await bbox(page, 'obj-3')
  await page.mouse.move(legendBox.x + legendBox.width / 2, legendBox.y + legendBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(legendBox.x + legendBox.width / 2 + 40, legendBox.y + legendBox.height / 2 + 20, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(250)
  const legendAfterGroupMove = await transform(page, 'obj-3')
  const noteAfterGroupMove = await transform(page, 'obj-4')
  await page.keyboard.press('Control+Z')
  await page.waitForTimeout(180)
  const legendAfterUndo = await transform(page, 'obj-3')
  const noteAfterUndo = await transform(page, 'obj-4')
  await page.keyboard.press('Control+Y')
  await page.waitForTimeout(180)
  const legendAfterRedo = await transform(page, 'obj-3')
  const noteAfterRedo = await transform(page, 'obj-4')
  await page.getByTitle('解组').click()
  await page.waitForTimeout(250)

  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-2')
  await page.getByTitle('锁定').click()
  await page.waitForTimeout(200)
  const locked = await page.locator('[data-vib-object="obj-2"]').getAttribute('data-locked')
  await page.getByTitle('解锁').click()
  await page.waitForTimeout(200)
  const unlocked = await page.locator('[data-vib-object="obj-2"]').getAttribute('data-locked')
  await page.getByTitle('隐藏').click()
  await page.waitForTimeout(200)
  const hidden = await page.locator('[data-vib-object="obj-2"]').getAttribute('data-hidden')
  await page.locator('.layer-search').fill('plot')
  await page.locator('.layer-list button').filter({ hasText: 'plot' }).first().click()
  await page.getByTitle('显示').click()
  await page.waitForTimeout(250)
  const shown = await page.locator('[data-vib-object="obj-2"]').getAttribute('data-hidden')

  await page.keyboard.press('Escape')
  await clickObject(page, 'obj-3')
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(250)
  const lastObject = await page.locator('[data-vib-object]').last().getAttribute('data-vib-object')

  const editText = await page.locator('.edit-list').textContent()
  const result = {
    widthBefore,
    widthAfter,
    alignedLeftDelta: Math.abs(plotLeft - legendLeft),
    editAfterDistribute,
    groupSelectedCount,
    legendBeforeGroupMove,
    noteBeforeGroupMove,
    legendAfterGroupMove,
    noteAfterGroupMove,
    legendAfterUndo,
    noteAfterUndo,
    legendAfterRedo,
    noteAfterRedo,
    locked,
    unlocked,
    hidden,
    shown,
    lastObject,
    editText,
    passed:
      widthAfter > widthBefore &&
      Math.abs(plotLeft - legendLeft) < 1.5 &&
      Boolean(editAfterDistribute) &&
      groupSelectedCount === 2 &&
      legendAfterGroupMove !== legendBeforeGroupMove &&
      noteAfterGroupMove !== noteBeforeGroupMove &&
      legendAfterUndo === legendBeforeGroupMove &&
      noteAfterUndo === noteBeforeGroupMove &&
      legendAfterRedo === legendAfterGroupMove &&
      noteAfterRedo === noteAfterGroupMove &&
      locked === 'true' &&
      unlocked === 'false' &&
      hidden === 'true' &&
      shown === 'false' &&
      lastObject === 'obj-3' &&
      (editText.includes('z-order') || editText.includes('调整层级')),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
