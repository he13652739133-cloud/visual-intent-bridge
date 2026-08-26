const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Restore</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap
    const y = 55 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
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
    window.__savedProject = null
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/restore.svg', content: svg }),
      openJson: async () => window.__savedProject ? ({ filePath: 'D:/mock/restore.vib-project.json', content: window.__savedProject.content }) : null,
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/restore.vib-project.json' },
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
  }, svgFor())

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const member = page.locator('[data-vib-owner]').nth(10)
  const sourceIndex = await member.getAttribute('data-vib-source-index')
  const owner = await member.getAttribute('data-vib-owner')
  const box = await member.boundingBox()
  if (!sourceIndex || !owner || !box) throw new Error('missing drill target')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.getByRole('button', { name: '单独编辑这个点' }).click()
  const soloId = `obj-${sourceIndex}-solo`
  await page.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)

  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  await page.locator('.style-controls input[type="color"]').nth(1).fill('#ff0066')
  const soloCircle = page.locator(`[data-vib-object="${soloId}"] circle`)
  const soloBox = await soloCircle.boundingBox()
  if (!soloBox) throw new Error('missing solo point')
  await page.mouse.click(soloBox.x + soloBox.width / 2, soloBox.y + soloBox.height / 2)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)

  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page.evaluate(() => window.__savedProject.content)
  const saved = JSON.parse(savedContent)
  const savedSolo = saved.objects.find((o) => o.id === `obj-${sourceIndex}-solo`)
  const savedHasDetached = Boolean(savedSolo && savedSolo.aggregateKind === 'detached-member' && savedSolo.style?.fill && savedSolo.matrix?.e === 1)

  // Simulate a fresh renderer/app start: untouched source SVG first, then project.
  await page.close()
  const page2 = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page2.setDefaultTimeout(30000)
  await page2.addInitScript(({ svg, savedContent }) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/restore.svg', content: svg }),
      openJson: async () => ({ filePath: 'D:/mock/restore.vib-project.json', content: savedContent }),
      saveJson: async () => 'D:/mock/restore.vib-project.json',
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
  }, { svg: svgFor(), savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page2.getByRole('button', { name: /打开图/ }).click()
  await page2.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)
  const soloGoneBeforeRestore = (await page2.locator(`[data-vib-object="${soloId}"]`).count()) === 0

  await page2.getByRole('button', { name: /打开项目/ }).click()
  await page2.waitForFunction((id) => Boolean(document.querySelector(`[data-vib-object="${id}"]`)), soloId)
  await page2.waitForTimeout(120)

  const restoredSolo = page2.locator(`[data-vib-object="${soloId}"]`)
  const restoredFill = await restoredSolo.locator('circle').evaluate((node) => node.style.fill)
  const restoredTransform = await restoredSolo.getAttribute('transform')
  const restoredStillOwned = await page2.locator(`[data-vib-owner][data-vib-source-index="${sourceIndex}"]`).count()
  const restoredOwnerCount = Number(await page2.locator(`[data-vib-object="${owner}"]`).getAttribute('data-vib-aggregate-count'))

  const result = {
    savedHasDetached,
    soloGoneBeforeRestore,
    restoredFill,
    restoredTransform,
    restoredStillOwned,
    restoredOwnerCount,
  }
  result.passed = savedHasDetached && soloGoneBeforeRestore && /255, 0, 102|#ff0066/i.test(restoredFill) && restoredTransform?.includes('1 0') && restoredStillOwned === 0 && restoredOwnerCount === 799
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
