const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor() {
  const layerXs = [30, 180, 390, 535, 735, 855]
  const parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 420"><rect width="1000" height="420" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Z order project restore</text>']
  for (let layer = 0; layer < 6; layer++) {
    for (let i = 0; i < 800; i++) {
      const x = layerXs[layer] + (i % 40) * 2
      const y = 60 + Math.floor(i / 40) * 5
      parts.push(`<circle cx="${x}" cy="${y}" r="0.75" fill="#4477AA"/>`)
    }
  }
  parts.push('</svg>')
  return parts.join('')
}

async function ownerOrder(page) {
  return page.evaluate(() => {
    const out = []
    for (const node of Array.from(document.querySelector('.svg-stage svg').children)) {
      const id = node.getAttribute('data-vib-owner')
      if (!id || out.at(-1) === id) continue
      out.push(id)
    }
    return out
  })
}

async function clickOwner(page, ownerId) {
  const member = page.locator(`[data-vib-owner="${ownerId}"]`).nth(20)
  const box = await member.boundingBox()
  if (!box) throw new Error('missing owner member')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', ownerId)
}

function vibMock(svg, savedContent = null) {
  return {
    openSvg: async () => ({ filePath: 'D:/mock/zorder.svg', content: svg }),
    openJson: async () => savedContent ? ({ filePath: 'D:/mock/zorder.vib-project.json', content: savedContent }) : (window.__savedProject ? ({ filePath: 'D:/mock/zorder.vib-project.json', content: window.__savedProject.content }) : null),
    saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/zorder.vib-project.json' },
    discoverTools: async () => [],
    checkPackages: async () => ({ svglite: true, ggplot2: true }),
    aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
    readPreferences: async () => ({ version: 1, rules: [] }),
    writePreferences: async (p) => p,
    readConversation: async () => ({ version: 1, messages: [] }),
    writeConversation: async (p) => ({ version: 1, ...p }),
    visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
    chatAI: async () => ({ provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'ok', actions: [] }) }),
  }
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const svg = svgFor()
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  page.setDefaultTimeout(30000)
  await page.addInitScript((svg) => { window.__savedProject = null; window.vib = { ...window.vib, ...({}) }; }, svg)
  await page.addInitScript((svg) => {
    window.__savedProject = null
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/zorder.svg', content: svg }),
      openJson: async () => window.__savedProject ? ({ filePath: 'D:/mock/zorder.vib-project.json', content: window.__savedProject.content }) : null,
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/zorder.vib-project.json' },
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({ provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'ok', actions: [] }) }),
    }
  }, svg)
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-aggregate-count]').length === 6)
  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const owners = await page.locator('[data-vib-aggregate-count]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-vib-object')))
  const a = owners[0]
  const initialOrder = await ownerOrder(page)
  await clickOwner(page, a)
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(120)
  const liveOrder = await ownerOrder(page)
  const liveFront = liveOrder.at(-1) === a

  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page.evaluate(() => window.__savedProject.content)
  const saved = JSON.parse(savedContent)
  const savedObjectOrder = saved.objects.map((o) => o.id)
  const savedFront = savedObjectOrder.at(-1) === a

  await page.close()
  const page2 = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  page2.setDefaultTimeout(30000)
  await page2.addInitScript(({ svg, savedContent }) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/zorder.svg', content: svg }),
      openJson: async () => ({ filePath: 'D:/mock/zorder.vib-project.json', content: savedContent }),
      saveJson: async () => 'D:/mock/zorder.vib-project.json',
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({ provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'ok', actions: [] }) }),
    }
  }, { svg, savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page2.getByRole('button', { name: /打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-aggregate-count]').length === 6)
  const beforeRestore = await ownerOrder(page2)
  await page2.getByRole('button', { name: /打开项目/ }).click()
  await page2.waitForTimeout(300)
  const restoredOrder = await ownerOrder(page2)
  const restoredFront = restoredOrder.at(-1) === a

  const result = { initialOrder, liveOrder, liveFront, savedFront, beforeRestore, restoredOrder, restoredFront }
  result.passed = liveFront && savedFront && restoredFront
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
