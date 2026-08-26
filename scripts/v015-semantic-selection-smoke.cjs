const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const root = path.resolve(__dirname, '..')
  const outcome = path.join(root, 'outcome')
  const svgPath = fs.readdirSync(outcome, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(outcome, entry.name, 'line_plot.svg'))
    .filter((file) => fs.existsSync(file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
  if (!svgPath) throw new Error('real line_plot.svg not found')
  const svgText = fs.readFileSync(svgPath, 'utf8')

  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(({ svgText, svgPath }) => {
    window.vib = {
      openSvg: async () => ({ filePath: svgPath, content: svgText }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: false }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({ provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '把当前标题改成红色。', actions: [{ type: 'style', patch: { textColor: '#cc0000' } }] }) }),
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { svgText, svgPath })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object="obj-1"]')

  const background = page.locator('[data-vib-role="background"]')
  const backgroundCount = await background.count()
  const backgroundPointerEvents = backgroundCount ? await background.first().evaluate((node) => node.style.pointerEvents) : ''
  const backgroundLocked = backgroundCount ? await background.first().getAttribute('data-locked') : ''

  const series = page.locator('[data-vib-semantic-group="data-series-1"]')
  const seriesCount = await series.count()
  const target = page.locator('[data-vib-hit-target="obj-1"] > *')
  const box = await target.boundingBox()
  if (!box) throw new Error('line hit proxy missing')
  const hitBefore = await page.evaluate(({ x, y }) => {
    const node = document.elementFromPoint(x, y)
    return node ? {
      tag: node.tagName,
      cls: node.getAttribute('class'),
      proxy: node.closest?.('[data-vib-hit-proxy]')?.getAttribute('data-vib-hit-proxy') || null,
      object: node.closest?.('[data-vib-hit-target]')?.getAttribute('data-vib-hit-target') || node.closest?.('[data-vib-object]')?.getAttribute('data-vib-object') || null,
    } : null
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(80)
  const selectedCount = await page.locator('[data-vib-semantic-group="data-series-1"][data-selected="true"]').count()
  const selectedBackgrounds = await page.locator('[data-vib-role="background"][data-selected="true"]').count()

  // Base R svg() glyph text: color remains editable, font face/size must not pretend to be editable.
  await page.keyboard.press('Escape')
  console.log('step: series selection ok')
  const title = page.locator('[data-vib-object="obj-39"]')
  const titleBox = await title.boundingBox()
  if (!titleBox) throw new Error('base-R title missing')
  const titleHit = await page.evaluate(({ x, y }) => {
    const node = document.elementFromPoint(x, y)
    return node ? {
      tag: node.tagName,
      object: node.closest?.('[data-vib-object]')?.getAttribute('data-vib-object') || null,
      pointer: getComputedStyle(node).pointerEvents,
    } : null
  }, { x: titleBox.x + titleBox.width / 2, y: titleBox.y + titleBox.height / 2 })
  console.log('title hit:', titleHit)
  await page.mouse.click(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2)
  console.log('selected after title click:', await page.locator('[data-vib-object][data-selected="true"]').allTextContents())
  console.log('step: title clicked')
  await page.locator('.selection-toolbar-trigger').hover()
  await page.locator('.selection-toolbar').getByRole('button', { name: '问 AI' }).click()
  console.log('step: ai opened')
  await page.locator('.prompt-box textarea').fill('把这个标题改成红色')
  await page.locator('.prompt-box button').click()
  console.log('step: prompt sent')
  await page.waitForSelector('.ai-proposal-card')
  console.log('step: proposal')
  await page.getByRole('button', { name: '应用到当前选择' }).click()
  console.log('step: applied')
  await page.waitForTimeout(100)
  await page.getByLabel('切换属性面板').click()
  const fontDisabled = await page.locator('.style-controls select').first().isDisabled()
  const sizeDisabled = await page.locator('.style-controls input[type="number"]').first().isDisabled()
  const glyphNote = await page.locator('.text-edit-note').textContent()
  const glyphColor = await title.locator('g').first().evaluate((node) => node.style.fill)

  const result = {
    svgPath,
    backgroundCount,
    backgroundLocked,
    backgroundPointerEvents,
    seriesCount,
    hitBefore,
    selectedCount,
    selectedBackgrounds,
    fontDisabled,
    sizeDisabled,
    glyphNote,
    glyphColor,
    passed:
      backgroundCount >= 1 && backgroundLocked === 'true' && backgroundPointerEvents === 'none' &&
      seriesCount === 9 && selectedCount === 9 && selectedBackgrounds === 0 &&
      fontDisabled && sizeDisabled && Boolean(glyphNote?.includes('轮廓字形')) && ['#cc0000', 'rgb(204, 0, 0)'].includes(glyphColor),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
