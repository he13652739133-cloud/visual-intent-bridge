const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 20000) {
  const cols = 180, gap = 4.5, w = cols * gap + 80, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">20k local expand performance</text>`]
  for (let i = 0; i < count; i++) {
    const coord = (i * 15401) % count
    const x = 35 + (coord % cols) * gap
    const y = 55 + Math.floor(coord / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.3" fill="#4477AA"/>`)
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
    window.__saved = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/20k-local-expand.svg', content: svg }),
      saveJson: async (payload) => { window.__saved.push(payload); return 'D:/mock/20k-local-expand.vib-project.json' },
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
  let t = Date.now()
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 20000)
  const openMs = Date.now() - t
  const aggregateLayersBefore = await page.locator('[data-vib-aggregate-count]').count()
  const objectsBefore = await page.locator('[data-vib-object]').count()

  const anchor = page.locator('[data-vib-owner]').nth(420)
  const ownerId = await anchor.getAttribute('data-vib-owner')
  const anchorSourceIndex = Number(await anchor.getAttribute('data-vib-source-index'))
  const box = await anchor.boundingBox()
  if (!ownerId || !box || !Number.isInteger(anchorSourceIndex)) throw new Error('missing anchor')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')

  t = Date.now()
  await page.getByRole('button', { name: '展开附近 100 个点' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const expand100Ms = Date.now() - t
  const objectsAfter = await page.locator('[data-vib-object]').count()
  const aggregateTotalAfter = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))
  const selectedAfter = await page.locator('[data-selected="true"]').count()

  const anchorSolo = page.locator(`[data-vib-object="obj-${anchorSourceIndex}-solo"]`)
  const beforeTransform = await anchorSolo.getAttribute('transform')
  t = Date.now()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(({ id, before }) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('transform') !== before, { id: `obj-${anchorSourceIndex}-solo`, before: beforeTransform })
  const soloMoveMs = Date.now() - t
  await page.waitForTimeout(300)

  t = Date.now()
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const undoMoveMs = Date.now() - t
  t = Date.now()
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)
  const undoExpandMs = Date.now() - t
  const aggregateTotalUndo = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))

  await page.keyboard.press('Control+y')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  t = Date.now()
  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForFunction(() => window.__saved.length === 1)
  const saveMs = Date.now() - t
  const savedChars = await page.evaluate(() => window.__saved[0].content.length)

  const result = {
    openMs,
    aggregateLayersBefore,
    objectsBefore,
    expand100Ms,
    objectsAfter,
    aggregateTotalAfter,
    selectedAfter,
    soloMoveMs,
    undoMoveMs,
    undoExpandMs,
    aggregateTotalUndo,
    saveMs,
    savedChars,
  }
  result.passed = Boolean(
    openMs < 5000 && aggregateLayersBefore > 0 && objectsBefore < 80 &&
    expand100Ms < 1500 && objectsAfter < 180 && aggregateTotalAfter === 19900 && selectedAfter === 1 &&
    soloMoveMs < 350 && undoMoveMs < 600 && undoExpandMs < 1000 && aggregateTotalUndo === 20000 &&
    saveMs < 1200 && savedChars < 800000
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
