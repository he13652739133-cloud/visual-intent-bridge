const { chromium } = require('playwright')
const fs = require('node:fs')

function fragmentedSvg({ groups = 1000, perGroup = 50, kind = 'circle' }) {
  const count = groups * perGroup
  const cols = 250, gap = 3.5
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 50, height = rows * gap + 80
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="18" y="28" font-family="Arial" font-size="16">Fragmented ${kind}</text>`]
  let index = 0
  for (let g = 0; g < groups; g++) {
    out.push(`<g data-panel="${g}">`)
    for (let j = 0; j < perGroup; j++, index++) {
      const x = 20 + (index % cols) * gap
      const y = 45 + Math.floor(index / cols) * gap
      if (kind === 'circle') out.push(`<circle cx="${x}" cy="${y}" r="1.4" fill="#4477AA"/>`)
      else out.push(`<rect x="${x}" y="${y}" width="3" height="3" fill="#66c2a4"/>`)
    }
    out.push('</g>')
  }
  out.push('</svg>')
  return { content: out.join(''), count, groups, perGroup }
}

async function runCase(browser, config) {
  const fixture = fragmentedSvg(config)
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(60000)
  await page.addInitScript(({ content, name }) => {
    window.vib = {
      openSvg: async () => ({ filePath: `D:/mock/${name}.svg`, content }),
      discoverTools: async () => [], checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }), readConversation: async () => ({ version: 1, messages: [] }), writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, { content: fixture.content, name: `${config.kind}-${fixture.count}` })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  const t = Date.now()
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('.svg-stage [data-vib-object]').length > 0)
  const openMs = Date.now() - t
  const objects = await page.locator('.svg-stage [data-vib-object]').count()
  const aggregateLayers = await page.locator('[data-vib-aggregate-count]').count()
  const aggregateMembers = await page.locator('[data-vib-owner]').count()
  const layerButtons = await page.locator('.layer-list button').count()
  const result = { kind: config.kind, count: fixture.count, groups: fixture.groups, perGroup: fixture.perGroup, openMs, objects, aggregateLayers, aggregateMembers, layerButtons }
  result.passed = openMs < 15000 && objects < 2500 && aggregateMembers === fixture.count
  console.log('FRAGMENTED', JSON.stringify(result))
  await page.close()
  return result
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const results = []
  results.push(await runCase(browser, { groups: 1000, perGroup: 50, kind: 'circle' }))
  results.push(await runCase(browser, { groups: 1000, perGroup: 50, kind: 'rect' }))
  await browser.close()
  const passed = results.every((r) => r.passed)
  console.log(JSON.stringify({ results, passed }, null, 2))
  if (!passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
