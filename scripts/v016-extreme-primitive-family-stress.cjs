const { chromium } = require('playwright')
const fs = require('node:fs')

function rectSvg(count) {
  const cols = 250, gap = 3
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 50, height = rows * gap + 70
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="18" y="26" font-family="Arial" font-size="16">Extreme rect heatmap</text>`]
  for (let i = 0; i < count; i++) {
    const x = 20 + (i % cols) * gap, y = 42 + Math.floor(i / cols) * gap
    const fill = ['#2166ac','#67a9cf','#d1e5f0','#fddbc7','#ef8a62','#b2182b'][i % 6]
    out.push(`<rect x="${x}" y="${y}" width="2.7" height="2.7" fill="${fill}"/>`)
  }
  out.push('</svg>')
  return out.join('')
}

function pathSvg(count) {
  const cols = 180, gap = 4
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 50, height = rows * gap + 70
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="18" y="26" font-family="Arial" font-size="16">Extreme map regions</text>`]
  for (let i = 0; i < count; i++) {
    const x = 20 + (i % cols) * gap, y = 42 + Math.floor(i / cols) * gap
    const fill = ['#edf8fb','#b2e2e2','#66c2a4','#238b45'][i % 4]
    out.push(`<path d="M ${x} ${y} L ${x + 3.4} ${y} L ${x + 3.1} ${y + 3.2} L ${x + 0.3} ${y + 3.5} Z" fill="${fill}" stroke="none"/>`)
  }
  out.push('</svg>')
  return out.join('')
}

function lineSvg(count) {
  const cols = 200, gap = 4
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 50, height = rows * gap + 70
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="18" y="26" font-family="Arial" font-size="16">Extreme network edges</text>`]
  for (let i = 0; i < count; i++) {
    const x = 20 + (i % cols) * gap, y = 42 + Math.floor(i / cols) * gap
    out.push(`<line x1="${x}" y1="${y}" x2="${x + 3.4}" y2="${y + (i % 3 - 1) * 1.2}" stroke="#5f6b76" stroke-width="1"/>`)
  }
  out.push('</svg>')
  return out.join('')
}

const CASES = [
  { name: 'rect_heatmap_50k', count: 50000, svg: rectSvg(50000), label: '单元格', tag: 'rect' },
  { name: 'filled_path_map_50k', count: 50000, svg: pathSvg(50000), label: '区域', tag: 'path' },
  { name: 'stroke_line_network_50k', count: 50000, svg: lineSvg(50000), label: '线段', tag: 'line' },
]

async function runCase(browser, test) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(45000)
  await page.addInitScript(({ svg, name }) => {
    window.__savedSvg = []
    window.vib = {
      openSvg: async () => ({ filePath: `D:/mock/${name}.svg`, content: svg }),
      discoverTools: async () => [], checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }), readConversation: async () => ({ version: 1, messages: [] }), writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveSvg: async (p) => { window.__savedSvg.push(p.content); return `D:/mock/${name}-export.svg` },
    }
  }, { svg: test.svg, name: test.name })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  let t = Date.now()
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction((count) => document.querySelectorAll('[data-vib-owner]').length === count, test.count)
  const openMs = Date.now() - t
  const layers = await page.locator('[data-vib-aggregate-count]').count()
  const objects = await page.locator('[data-vib-object]').count()
  const hitTargets = await page.locator('[data-vib-hit-target]').count()

  const member = page.locator('[data-vib-owner]').nth(Math.floor(test.count / 2))
  const ownerId = await member.getAttribute('data-vib-owner')
  const sourceIndex = Number(await member.getAttribute('data-vib-source-index'))
  const box = await member.boundingBox()
  if (!ownerId || !Number.isInteger(sourceIndex) || !box) throw new Error(`${test.name}: missing member`)
  t = Date.now()
  const clickX = box.x + box.width / 2
  const clickY = box.y + box.height / 2
  await page.mouse.click(clickX, clickY, { button: 'right' })
  await page.waitForTimeout(250)
  if ((await page.locator('.canvas-context-menu').count()) === 0) {
    const probe = await page.evaluate(({ x, y, ownerId, sourceIndex }) => {
      const hit = document.elementFromPoint(x, y)
      const member = document.querySelector(`[data-vib-owner="${ownerId}"][data-vib-source-index="${sourceIndex}"]`)
      const rect = member?.getBoundingClientRect()
      return {
        hitTag: hit?.tagName || null,
        hitOwner: hit?.getAttribute?.('data-vib-owner') || null,
        hitClass: hit?.getAttribute?.('class') || null,
        memberRect: rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
        stageRect: document.querySelector('.svg-stage')?.getBoundingClientRect().toJSON?.() || null,
      }
    }, { x: clickX, y: clickY, ownerId, sourceIndex })
    console.log('NO_MENU', test.name, JSON.stringify(probe))
  }
  await page.waitForSelector('.canvas-context-menu')
  const menuMs = Date.now() - t
  const drill = page.getByRole('button', { name: `单独编辑这个${test.label}` })
  const dynamicLabelOk = await drill.isVisible()
  await drill.click()
  const soloId = `obj-${sourceIndex}-solo`
  await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  const solo = page.locator(`[data-vib-object="${soloId}"]`)
  const childCount = await solo.locator(test.tag).count()
  const aggregateTotal = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))

  const before = await solo.getAttribute('transform')
  t = Date.now()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(({ id, before }) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('transform') !== before, { id: soloId, before })
  const moveMs = Date.now() - t
  await page.waitForTimeout(300)
  const moved = await solo.getAttribute('transform')

  await page.getByRole('button', { name: /导出/ }).click()
  await page.waitForFunction(() => window.__savedSvg.length === 1)
  const exported = await page.evaluate(() => window.__savedSvg[0])
  const exportKeepsMove = /matrix\(1 0 0 1 1 0\)/.test(exported)

  const result = {
    name: test.name, count: test.count, openMs, layers, objects, hitTargets, menuMs, dynamicLabelOk,
    childCount, aggregateTotal, moveMs, moved, exportKeepsMove,
  }
  result.passed = Boolean(
    openMs < 9000 && layers > 0 && objects < 200 && dynamicLabelOk && childCount === 1 && aggregateTotal === test.count - 1 &&
    moveMs < 500 && moved?.includes('1 0') && exportKeepsMove
  )
  console.log('FAMILY', JSON.stringify(result))
  await page.close()
  return result
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const results = []
  for (const test of CASES) results.push(await runCase(browser, test))
  await browser.close()
  const passed = results.every((r) => r.passed)
  console.log(JSON.stringify({ results, passed }, null, 2))
  if (!passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
