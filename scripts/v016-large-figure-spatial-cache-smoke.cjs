const { chromium } = require('playwright')
const fs = require('node:fs')

function fixture(count = 5000) {
  const cols = 100
  const gap = 6
  const width = 680
  const height = Math.ceil(count / cols) * gap + 90
  const coords = Array.from({ length: count }, (_, i) => ({ x: 35 + (i % cols) * gap, y: 55 + Math.floor(i / cols) * gap }))
  const order = Array.from({ length: count }, (_, i) => (i * 7919) % count)
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Spatial cache invalidation</text>`]
  order.forEach((coordIndex) => {
    const { x, y } = coords[coordIndex]
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  })
  parts.push('</svg>')
  return parts.join('')
}

async function nearestActual(page, ownerId, sourceIndex, count) {
  return page.evaluate(({ ownerId, sourceIndex, count }) => {
    const anchor = document.querySelector(`[data-vib-owner="${CSS.escape(ownerId)}"][data-vib-source-index="${sourceIndex}"]`)
    if (!anchor) return []
    const parent = anchor.parentElement
    if (!parent) return []
    const ar = anchor.getBoundingClientRect()
    const ax = ar.left + ar.width / 2
    const ay = ar.top + ar.height / 2
    return Array.from(parent.children)
      .filter((node) => node.hasAttribute('data-vib-owner') && node.hasAttribute('data-vib-source-index') && ['circle', 'ellipse', 'use'].includes(node.tagName.toLowerCase()))
      .map((node) => {
        const r = node.getBoundingClientRect()
        return {
          sourceIndex: Number(node.getAttribute('data-vib-source-index')),
          distance: Math.hypot(r.left + r.width / 2 - ax, r.top + r.height / 2 - ay),
        }
      })
      .filter((item) => Number.isInteger(item.sourceIndex))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, count)
  }, { ownerId, sourceIndex, count })
}

async function detached(page) {
  return page.locator('.vib-detached-member [data-vib-source-index]').evaluateAll((nodes) => nodes.map((node) => Number(node.getAttribute('data-vib-source-index'))))
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/spatial-cache.svg', content: svg }),
      discoverTools: async () => [], checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }), readConversation: async () => ({ version: 1, messages: [] }), writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, fixture())

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const anchor = page.locator('[data-vib-owner]').nth(350)
  const ownerId = await anchor.getAttribute('data-vib-owner')
  const sourceIndex = Number(await anchor.getAttribute('data-vib-source-index'))
  if (!ownerId || !Number.isInteger(sourceIndex)) throw new Error('missing anchor')

  // Build the lazy spatial cache once, then undo the drilldown.
  let box = await anchor.boundingBox()
  if (!box) throw new Error('missing anchor box')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.getByRole('button', { name: '展开附近 20 个点' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 20)
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)

  // Select the owning data layer and move it substantially.
  const liveAnchor = page.locator(`[data-vib-owner="${ownerId}"][data-vib-source-index="${sourceIndex}"]`)
  box = await liveAnchor.boundingBox()
  if (!box) throw new Error('missing live anchor')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', ownerId)
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('Shift+ArrowRight')
  await page.waitForTimeout(320)

  const expected = await nearestActual(page, ownerId, sourceIndex, 20)
  const cutoff = expected.at(-1)?.distance ?? 0

  box = await liveAnchor.boundingBox()
  if (!box) throw new Error('missing moved anchor')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.getByRole('button', { name: '展开附近 20 个点' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 20)
  const actual = await detached(page)

  const actualDistances = await page.evaluate(({ ownerId, sourceIndex, actual }) => {
    const anchor = document.querySelector(`[data-vib-object="obj-${sourceIndex}-solo"] [data-vib-source-index="${sourceIndex}"]`) || document.querySelector(`[data-vib-source-index="${sourceIndex}"]`)
    if (!anchor) return []
    const ar = anchor.getBoundingClientRect()
    const ax = ar.left + ar.width / 2
    const ay = ar.top + ar.height / 2
    return actual.map((idx) => {
      const node = document.querySelector(`[data-vib-object="obj-${idx}-solo"] [data-vib-source-index="${idx}"]`) || document.querySelector(`[data-vib-owner][data-vib-source-index="${idx}"]`)
      if (!node) return Infinity
      const r = node.getBoundingClientRect()
      return Math.hypot(r.left + r.width / 2 - ax, r.top + r.height / 2 - ay)
    })
  }, { ownerId, sourceIndex, actual })

  const equivalent = actual.length === 20 && actualDistances.every((distance) => distance <= cutoff + 0.01)
  const result = { ownerId, sourceIndex, cutoff, maxActualDistance: Math.max(...actualDistances), detached: actual.length, equivalent }
  result.passed = equivalent
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
