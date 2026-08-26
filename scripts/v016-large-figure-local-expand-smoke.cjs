const { chromium } = require('playwright')
const fs = require('node:fs')

function shuffledSvg(count = 5000) {
  const cols = 100
  const gap = 6
  const width = 680
  const height = Math.ceil(count / cols) * gap + 90
  const coords = Array.from({ length: count }, (_, i) => ({ x: 35 + (i % cols) * gap, y: 55 + Math.floor(i / cols) * gap }))
  // Deterministic permutation: source order no longer tracks spatial adjacency.
  const order = Array.from({ length: count }, (_, i) => (i * 7919) % count)
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Local expand stress</text>`]
  order.forEach((coordIndex) => {
    const { x, y } = coords[coordIndex]
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  })
  parts.push('</svg>')
  return parts.join('')
}

async function nearestSourceIndices(page, ownerId, anchorSourceIndex, count) {
  return page.evaluate(({ ownerId, anchorSourceIndex, count }) => {
    const esc = (value) => CSS.escape(value)
    const anchor = document.querySelector(`[data-vib-owner="${esc(ownerId)}"][data-vib-source-index="${anchorSourceIndex}"]`)
    if (!anchor) return []
    const parent = anchor.parentElement
    if (!parent) return []
    const ar = anchor.getBoundingClientRect()
    const ax = ar.left + ar.width / 2
    const ay = ar.top + ar.height / 2
    const items = Array.from(parent.children)
      .filter((node) => node.hasAttribute('data-vib-owner') && node.hasAttribute('data-vib-source-index') && ['circle', 'ellipse', 'use'].includes(node.tagName.toLowerCase()))
      .map((node) => {
        const r = node.getBoundingClientRect()
        const sourceIndex = Number(node.getAttribute('data-vib-source-index'))
        return { ownerId: node.getAttribute('data-vib-owner'), sourceIndex, distance: Math.hypot(r.left + r.width / 2 - ax, r.top + r.height / 2 - ay) }
      })
      .sort((a, b) => a.distance - b.distance)
    const strict = items.slice(0, count).map((item) => ({ ownerId: item.ownerId, sourceIndex: item.sourceIndex, distance: item.distance }))
    const cutoff = strict.at(-1)?.distance ?? 0
    const allowed = items.filter((item) => item.distance <= cutoff + 0.05).map((item) => item.sourceIndex)
    return { strict, allowed, cutoff }
  }, { ownerId, anchorSourceIndex, count })
}

async function aggregateMemberTotal(page) {
  return page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))
}

async function rightClickAnchor(page, ownerId, sourceIndex) {
  const anchor = page.locator(`[data-vib-owner="${ownerId}"][data-vib-source-index="${sourceIndex}"]`)
  const box = await anchor.boundingBox()
  if (!box) throw new Error('missing anchor member')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
}

async function detachedIndices(page) {
  return page.locator('.vib-detached-member [data-vib-source-index]').evaluateAll((nodes) => nodes.map((node) => Number(node.getAttribute('data-vib-source-index'))).sort((a, b) => a - b))
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/local-expand.svg', content: svg }),
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, shuffledSvg())

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const anchor = page.locator('[data-vib-owner]').nth(350)
  const ownerId = await anchor.getAttribute('data-vib-owner')
  const anchorSourceIndex = Number(await anchor.getAttribute('data-vib-source-index'))
  if (!ownerId || !Number.isInteger(anchorSourceIndex)) throw new Error('missing owner/anchor')
  const originalOwnerCount = Number(await page.locator(`[data-vib-object="${ownerId}"]`).getAttribute('data-vib-aggregate-count'))
  const originalAggregateTotal = await aggregateMemberTotal(page)

  const expected20Info = await nearestSourceIndices(page, ownerId, anchorSourceIndex, 20)
  const expected20 = expected20Info.strict.map((item) => item.sourceIndex).sort((a, b) => a - b)
  const expected20Layers = new Set(expected20Info.strict.map((item) => item.ownerId)).size
  await rightClickAnchor(page, ownerId, anchorSourceIndex)
  await page.getByRole('button', { name: '展开附近 20 个点' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 20)
  const actual20 = await detachedIndices(page)
  const after20AggregateTotal = await aggregateMemberTotal(page)
  const selectedAfter20 = await page.locator('[data-selected="true"]').count()
  const selectedAnchor20 = (await page.locator(`[data-vib-object="obj-${anchorSourceIndex}-solo"]`).getAttribute('data-selected')) === 'true'
  const spatial20Exact = JSON.stringify(actual20) === JSON.stringify(expected20)
  const spatial20Equivalent = actual20.every((sourceIndex) => expected20Info.allowed.includes(sourceIndex))

  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)
  const undo20AggregateTotal = await aggregateMemberTotal(page)
  await page.keyboard.press('Control+y')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 20)
  const redo20AggregateTotal = await aggregateMemberTotal(page)
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 0)

  const expected100Info = await nearestSourceIndices(page, ownerId, anchorSourceIndex, 100)
  const expected100 = expected100Info.strict.map((item) => item.sourceIndex).sort((a, b) => a - b)
  const expected100Layers = new Set(expected100Info.strict.map((item) => item.ownerId)).size
  await rightClickAnchor(page, ownerId, anchorSourceIndex)
  await page.getByRole('button', { name: '展开附近 100 个点' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const actual100 = await detachedIndices(page)
  const after100AggregateTotal = await aggregateMemberTotal(page)
  const selectedAfter100 = await page.locator('[data-selected="true"]').count()
  const selectedAnchor100 = (await page.locator(`[data-vib-object="obj-${anchorSourceIndex}-solo"]`).getAttribute('data-selected')) === 'true'
  const spatial100Exact = JSON.stringify(actual100) === JSON.stringify(expected100)

  // After expansion, another nearby point must be individually selectable.
  const another = actual100.find((sourceIndex) => sourceIndex !== anchorSourceIndex)
  const anotherNode = page.locator(`[data-vib-object="obj-${another}-solo"] [data-vib-source-index="${another}"]`)
  const anotherBox = await anotherNode.boundingBox()
  if (!anotherBox) throw new Error('missing secondary detached point')
  await page.mouse.click(anotherBox.x + anotherBox.width / 2, anotherBox.y + anotherBox.height / 2)
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', `obj-${another}-solo`)
  const selectedIndependent = await page.locator('[data-selected="true"]').count()

  const result = {
    originalOwnerCount,
    originalAggregateTotal,
    anchorSourceIndex,
    spatial20Exact,
    spatial20Equivalent,
    expected20Layers,
    detached20: actual20.length,
    after20AggregateTotal,
    selectedAfter20,
    selectedAnchor20,
    undo20AggregateTotal,
    redo20AggregateTotal,
    spatial100Exact,
    expected100Layers,
    detached100: actual100.length,
    after100AggregateTotal,
    selectedAfter100,
    selectedAnchor100,
    selectedIndependent,
  }
  result.passed = Boolean(
    originalOwnerCount >= 100 && originalAggregateTotal === 5000 &&
    spatial20Equivalent && expected20Layers > 1 && actual20.length === 20 && after20AggregateTotal === 4980 && selectedAfter20 === 1 && selectedAnchor20 &&
    undo20AggregateTotal === 5000 && redo20AggregateTotal === 4980 &&
    spatial100Exact && expected100Layers > 1 && actual100.length === 100 && after100AggregateTotal === 4900 && selectedAfter100 === 1 && selectedAnchor100 && selectedIndependent === 1
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
