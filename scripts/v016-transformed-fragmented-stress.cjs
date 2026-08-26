const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFixture(groups = 100, perGroup = 50) {
  const panelCols = 10
  const panelW = 70
  const panelH = 55
  const width = panelCols * panelW + 40
  const height = Math.ceil(groups / panelCols) * panelH + 70
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="18" y="25" font-family="Arial" font-size="16">Transformed fragmented groups</text>`]
  let source = 0
  for (let g = 0; g < groups; g++) {
    const tx = 20 + (g % panelCols) * panelW
    const ty = 42 + Math.floor(g / panelCols) * panelH
    out.push(`<g transform="translate(${tx} ${ty})" clip-path="url(#clip-${g})">`)
    for (let j = 0; j < perGroup; j++, source++) {
      const x = (j % 10) * 5
      const y = Math.floor(j / 10) * 5
      out.push(`<circle cx="${x}" cy="${y}" r="1.5" fill="#4477AA"/>`)
    }
    out.push('</g>')
  }
  out.push('</svg>')
  return { content: out.join(''), count: groups * perGroup }
}

async function main() {
  const fixture = svgFixture()
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((fixture) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/transformed-fragmented.svg', content: fixture.content }),
      discoverTools: async () => [], checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }), readConversation: async () => ({ version: 1, messages: [] }), writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, fixture)
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction((count) => document.querySelectorAll('[data-vib-owner]').length === count, fixture.count)

  const layers = await page.locator('[data-vib-aggregate-count]').count()
  const member = page.locator('[data-vib-owner]').nth(2525)
  const ownerId = await member.getAttribute('data-vib-owner')
  const box = await member.boundingBox()
  if (!ownerId || !box) throw new Error('missing transformed member')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', ownerId)
  await page.waitForTimeout(50)

  const metrics = await page.evaluate((ownerId) => {
    const members = Array.from(document.querySelectorAll(`[data-vib-owner="${CSS.escape(ownerId)}"]`))
    const rects = members.map((node) => node.getBoundingClientRect())
    const left = Math.min(...rects.map((r) => r.left))
    const top = Math.min(...rects.map((r) => r.top))
    const right = Math.max(...rects.map((r) => r.right))
    const bottom = Math.max(...rects.map((r) => r.bottom))
    const selection = document.querySelector('.selection-box')?.getBoundingClientRect()
    const wrapper = document.querySelector(`[data-vib-object="${CSS.escape(ownerId)}"]`)?.getBoundingClientRect()
    return {
      memberBox: { left, top, right, bottom, width: right - left, height: bottom - top },
      selection: selection ? { left: selection.left, top: selection.top, right: selection.right, bottom: selection.bottom, width: selection.width, height: selection.height } : null,
      wrapper: wrapper ? { left: wrapper.left, top: wrapper.top, right: wrapper.right, bottom: wrapper.bottom, width: wrapper.width, height: wrapper.height } : null,
    }
  }, ownerId)

  const center = (r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 })
  const mc = center(metrics.memberBox)
  const sc = metrics.selection ? center(metrics.selection) : { x: Infinity, y: Infinity }
  const centerError = Math.hypot(mc.x - sc.x, mc.y - sc.y)
  const sizeError = metrics.selection ? Math.abs(metrics.memberBox.width - metrics.selection.width) + Math.abs(metrics.memberBox.height - metrics.selection.height) : Infinity
  const result = { layers, ownerId, ...metrics, centerError, sizeError }
  result.passed = layers === 100 && centerError < 5 && sizeError < 10
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
