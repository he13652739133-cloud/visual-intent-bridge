const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Local expand project restore</text>`]
  for (let i = 0; i < count; i++) {
    const coord = (i * 7919) % count
    const x = 35 + (coord % cols) * gap
    const y = 55 + Math.floor(coord / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

function installMock(page, svg, getProject) {
  return page.addInitScript(({ svg }) => {
    window.__savedProject = null
    window.__projectContent = null
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/local-expand-project.svg', content: svg }),
      openJson: async () => window.__projectContent ? ({ filePath: 'D:/mock/local-expand-project.vib-project.json', content: window.__projectContent }) : null,
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/local-expand-project.vib-project.json' },
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, { svg }).then(() => getProject && page.evaluate((project) => { window.__projectContent = project }, getProject))
}

async function rightClick(page, locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing member box')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
}

async function main() {
  const svg = svgFor()
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })

  const page1 = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page1.setDefaultTimeout(30000)
  await installMock(page1, svg)
  await page1.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page1.getByRole('button', { name: /打开图/ }).click()
  await page1.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const anchor = page1.locator('[data-vib-owner]').nth(360)
  const ownerId = await anchor.getAttribute('data-vib-owner')
  const anchorSourceIndex = Number(await anchor.getAttribute('data-vib-source-index'))
  if (!ownerId || !Number.isInteger(anchorSourceIndex)) throw new Error('missing anchor')
  await rightClick(page1, anchor)
  await page1.getByRole('button', { name: '展开附近 100 个点' }).click()
  await page1.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  const detachedBefore = await page1.locator('.vib-detached-member [data-vib-source-index]').evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('data-vib-source-index'))).sort((a,b)=>a-b))

  if (!(await page1.locator('.inspector-panel').isVisible())) await page1.getByLabel('切换属性面板').click()
  const anchorSolo = page1.locator(`[data-vib-object="obj-${anchorSourceIndex}-solo"]`)
  await page1.locator('.style-controls input[type="color"]').nth(1).fill('#ff0066')
  await page1.locator('.selection-hit-area').click()
  await page1.keyboard.press('ArrowRight')
  await page1.waitForTimeout(320)
  await page1.getByRole('button', { name: /保存项目/ }).click()
  await page1.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page1.evaluate(() => window.__savedProject.content)
  const savedJson = JSON.parse(savedContent)
  const savedDetached = savedJson.objects.filter((o) => o.aggregateKind === 'detached-member')
  const savedBytes = Buffer.byteLength(savedContent)

  const page2 = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page2.setDefaultTimeout(30000)
  await page2.addInitScript(({ svg, project }) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/local-expand-project.svg', content: svg }),
      openJson: async () => ({ filePath: 'D:/mock/local-expand-project.vib-project.json', content: project }),
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    }
  }, { svg, project: savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page2.getByRole('button', { name: /打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)
  await page2.getByRole('button', { name: /打开项目/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('.vib-detached-member').length === 100)
  await page2.waitForTimeout(160)

  const detachedAfter = await page2.locator('.vib-detached-member [data-vib-source-index]').evaluateAll((nodes) => nodes.map((n) => Number(n.getAttribute('data-vib-source-index'))).sort((a,b)=>a-b))
  const restoredAnchor = page2.locator(`[data-vib-object="obj-${anchorSourceIndex}-solo"]`)
  const restoredFill = await restoredAnchor.locator('[data-vib-source-index]').evaluate((node) => node.style.fill)
  const restoredTransform = await restoredAnchor.getAttribute('transform')
  const aggregateTotal = await page2.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.reduce((sum, node) => sum + Number(node.getAttribute('data-vib-aggregate-count') || 0), 0))
  const sameSet = JSON.stringify(detachedBefore) === JSON.stringify(detachedAfter)

  const result = {
    detachedBefore: detachedBefore.length,
    savedDetached: savedDetached.length,
    savedBytes,
    detachedAfter: detachedAfter.length,
    sameSet,
    restoredFill,
    restoredTransform,
    aggregateTotal,
  }
  result.passed = Boolean(detachedBefore.length === 100 && savedDetached.length === 100 && savedBytes < 900000 && detachedAfter.length === 100 && sameSet && /255, 0, 102|#ff0066/i.test(restoredFill) && restoredTransform?.includes('1 0') && aggregateTotal === 4900)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
