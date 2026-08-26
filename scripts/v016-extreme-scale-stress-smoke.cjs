const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count) {
  const cols = Math.ceil(Math.sqrt(count * 1.6))
  const gap = 4
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 80
  const height = rows * gap + 80
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">`,`<rect width="${width}" height="${height}" fill="#fff"/>`,`<text x="30" y="30" font-size="18" font-family="Arial">Extreme ${count}</text>`]
  for (let i = 0; i < count; i++) {
    const x = 40 + (i % cols) * gap
    const y = 50 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.2" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function runCase(browser, count) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(120000)
  const svg = svgFor(count)
  await page.addInitScript(({ count, svg }) => {
    window.__chat = []
    window.__saved = []
    window.vib = {
      openSvg: async () => ({ filePath: `D:/mock/extreme-${count}.svg`, content: svg }),
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async (payload) => { window.__chat.push(payload); return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'ok', actions: [] }) } },
      saveJson: async (payload) => { window.__saved.push(payload); return `D:/mock/extreme-${count}.vib-project.json` },
    }
  }, { count, svg })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })

  let t = Date.now()
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction((expected) => document.querySelector('.canvas-head strong')?.textContent?.includes(`extreme-${expected}.svg`), count)
  await page.waitForFunction(() => document.querySelectorAll('.svg-stage [data-vib-object]').length > 0)
  const openMs = Date.now() - t

  const objects = await page.locator('.svg-stage [data-vib-object]').count()
  const aggregateLayers = await page.locator('.svg-stage [data-vib-aggregate-count]').count()
  const aggregateMembers = await page.locator('[data-vib-owner]').count()
  const owner = page.locator('[data-vib-owner]').nth(Math.floor(count / 2))
  const ownerId = await owner.getAttribute('data-vib-owner')
  const sourceIndex = Number(await owner.getAttribute('data-vib-source-index'))
  const box = await owner.boundingBox()
  if (!box || !ownerId || !Number.isInteger(sourceIndex)) throw new Error(`missing anchor for ${count}`)

  t = Date.now()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  const contextMenuMs = Date.now() - t
  t = Date.now()
  await page.getByRole('button', { name: '展开附近 100 个点' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const detach100Ms = Date.now() - t
  const expand100Ms = contextMenuMs + detach100Ms
  const objectsAfterExpand = await page.locator('.svg-stage [data-vib-object]').count()
  const aggregateTotalAfter = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))

  const anchorSolo = page.locator(`[data-vib-object="obj-${sourceIndex}-solo"]`)
  const before = await anchorSolo.getAttribute('transform')
  t = Date.now()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(({ id, before }) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('transform') !== before, { id: `obj-${sourceIndex}-solo`, before })
  const soloMoveMs = Date.now() - t
  await page.waitForTimeout(320)

  t = Date.now()
  await page.keyboard.press('Control+a')
  const selectAllMs = Date.now() - t
  const selectedAll = await page.locator('.svg-stage [data-selected="true"]').count()

  if (!(await page.locator('.ai-panel').isVisible())) await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('只总结当前选择，不要生成图。')
  t = Date.now()
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => window.__chat.length === 1)
  const aiDispatchMs = Date.now() - t
  const aiPayloadChars = await page.evaluate(() => JSON.stringify(window.__chat[0]).length)

  t = Date.now()
  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForFunction(() => window.__saved.length === 1)
  const saveMs = Date.now() - t
  const savedChars = await page.evaluate(() => window.__saved[0].content.length)
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize || null)

  const result = {
    count,
    svgChars: svg.length,
    openMs,
    objects,
    aggregateLayers,
    aggregateMembers,
    contextMenuMs,
    detach100Ms,
    expand100Ms,
    objectsAfterExpand,
    aggregateTotalAfter,
    soloMoveMs,
    selectAllMs,
    selectedAll,
    aiDispatchMs,
    aiPayloadChars,
    saveMs,
    savedChars,
    heap,
  }
  console.log('EXTREME', JSON.stringify(result))
  await page.close()
  return result
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const results = []
  for (const count of [50000, 100000]) results.push(await runCase(browser, count))
  await browser.close()
  const passed = results.every((r) => r.openMs < 15000 && r.expand100Ms < 6000 && r.soloMoveMs < 500 && r.aiPayloadChars < 20000 && r.saveMs < 2000 && r.objectsAfterExpand < 300)
  console.log(JSON.stringify({ results, passed }, null, 2))
  if (!passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
