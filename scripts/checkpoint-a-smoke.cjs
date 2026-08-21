const { chromium } = require('playwright')

async function main() {
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-vib-object="obj-2"]')
  await page.waitForTimeout(800)

  const count = await page.locator('[data-vib-object]').count()
  const title = await page.locator('.brand strong').textContent()
  const selected0 = await page.locator('[data-vib-object][data-selected="true"]').count()

  const target = page.locator('[data-vib-object="obj-2"]')
  const b = await target.boundingBox()
  if (!b) throw new Error('target object missing bbox')

  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(100)
  const selectedAfterClick = await page.locator('[data-vib-object][data-selected="true"]').count()
  const hitAfterClick = await page.evaluate(({ x, y }) => {
    const at = document.elementFromPoint(x, y)
    return {
      tag: at?.tagName,
      object: at?.closest?.('[data-vib-object]')?.getAttribute('data-vib-object'),
      className: at?.getAttribute('class'),
    }
  }, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 + 30, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  const afterMove = await target.getAttribute('transform')
  const selectedAfterMove = await page.locator('[data-vib-object][data-selected="true"]').count()

  const handle = page.locator('.resize-handle.se')
  const hb = await handle.boundingBox()
  if (!hb) throw new Error('resize handle missing')
  const hitHandle = await page.evaluate(({ x, y }) => {
    const at = document.elementFromPoint(x, y)
    return {
      tag: at?.tagName,
      className: at?.getAttribute('class'),
      handle: at?.getAttribute('data-handle'),
    }
  }, { x: hb.x + 5, y: hb.y + 5 })
  await page.mouse.move(hb.x + 5, hb.y + 5)
  await page.mouse.down()
  await page.mouse.move(hb.x + 45, hb.y + 35, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  const afterResize = await target.getAttribute('transform')

  await page.keyboard.press('Control+Z')
  await page.waitForTimeout(100)
  const afterUndoResize = await target.getAttribute('transform')
  await page.keyboard.press('Control+Z')
  await page.waitForTimeout(100)
  const afterUndoMove = await target.getAttribute('transform')
  await page.keyboard.press('Control+Y')
  await page.waitForTimeout(100)
  const afterRedoMove = await target.getAttribute('transform')

  await page.keyboard.press('Escape')
  const stage = await page.locator('.svg-stage-shell').boundingBox()
  if (!stage) throw new Error('stage missing')
  await page.mouse.move(stage.x + 120, stage.y + 130)
  await page.mouse.down()
  await page.mouse.move(stage.x + 820, stage.y + 520, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  const marqueeSelected = await page.locator('[data-vib-object][data-selected="true"]').count()

  const zoomBefore = await page.locator('.zoom-readout').textContent()
  await page.getByTitle('放大').click()
  await page.getByTitle('放大').click()
  await page.getByTitle('放大').click()
  await page.getByTitle('放大').click()
  await page.waitForTimeout(150)
  const zoomAfterIn = await page.locator('.zoom-readout').textContent()
  await page.locator('.canvas-scroll').evaluate((el) => {
    el.scrollLeft = 120
    el.scrollTop = 20
  })
  const scrollBeforePan = await page.locator('.canvas-scroll').evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }))
  const stageForPan = await page.locator('.svg-stage-shell').boundingBox()
  if (!stageForPan) throw new Error('stage missing before pan')
  await page.keyboard.down('Space')
  await page.mouse.move(stageForPan.x + stageForPan.width / 2, stageForPan.y + stageForPan.height / 2)
  await page.mouse.down()
  await page.mouse.move(stageForPan.x + stageForPan.width / 2 - 70, stageForPan.y + stageForPan.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await page.waitForTimeout(150)
  const scrollAfterPan = await page.locator('.canvas-scroll').evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }))
  await page.getByTitle('适合窗口').click()
  await page.waitForTimeout(300)
  const zoomAfterFit = await page.locator('.zoom-readout').textContent()

  const result = {
    title,
    objectCount: count,
    selectedInitially: selected0,
    selectedAfterClick,
    hitAfterClick,
    hitHandle,
    selectedAfterMove,
    afterMove,
    afterResize,
    afterUndoResize,
    afterUndoMove,
    afterRedoMove,
    marqueeSelected,
    zoomBefore,
    zoomAfterIn,
    zoomAfterFit,
    scrollBeforePan,
    scrollAfterPan,
    passed:
      title === 'Visual Intent Bridge' &&
      count >= 4 &&
      selectedAfterMove === 1 &&
      afterMove !== 'matrix(1 0 0 1 0 0)' &&
      afterResize !== afterMove &&
      afterUndoResize === afterMove &&
      afterUndoMove === 'matrix(1 0 0 1 0 0)' &&
      afterRedoMove === afterMove &&
      marqueeSelected >= 2 &&
      zoomAfterIn !== zoomBefore &&
      zoomAfterFit !== zoomAfterIn &&
      scrollAfterPan.left !== scrollBeforePan.left,
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
