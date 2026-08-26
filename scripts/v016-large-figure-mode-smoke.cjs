const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count = 5000) {
  const cols = 100, gap = 6, w = 680, h = Math.ceil(count / cols) * gap + 90
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">Large Figure Title</text>`]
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
    window.__savedSvg = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/large.svg', content: svg }),
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (p) => ({ version: 1, ...p }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveSvg: async (p) => { window.__savedSvg.push(p.content); return 'D:/mock/large-export.svg' },
    }
  }, svgFor())
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })

  console.log('step open')
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-aggregate-count]').length > 0)
  const aggregateLayers = await page.locator('[data-vib-aggregate-count]').count()
  const aggregateMembers = await page.locator('[data-vib-owner]').count()
  const modeText = await page.locator('.canvas-head').textContent()
  console.log('step opened', { aggregateLayers, aggregateMembers })

  const member = page.locator('[data-vib-owner]').first()
  const owner = await member.getAttribute('data-vib-owner')
  const box = await member.boundingBox()
  if (!box || !owner) throw new Error('missing aggregate member')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForFunction((id) => document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('data-selected') === 'true', owner)
  const selected = await page.locator('[data-selected="true"]').count()
  console.log('step selected', { owner, selected })

  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const fill = page.locator('.style-controls input[type="color"]').nth(1)
  console.log('step style', { colorInputs: await page.locator('.style-controls input[type="color"]').count() })
  await fill.fill('#ff0066')
  await page.waitForTimeout(150)
  const sampleStyles = await page.locator(`[data-vib-owner="${owner}"]`).evaluateAll((nodes) => nodes.slice(0, 5).map((n) => n.style.fill))
  const styledCount = await page.locator(`[data-vib-owner="${owner}"][style*="fill"]`).count()
  console.log('step styled', { styledCount, sampleStyles })

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  const activeTag = await page.evaluate(() => document.activeElement?.tagName || '')
  const beforeTransform = await member.getAttribute('transform')
  const wrapperBefore = await page.locator(`[data-vib-object="${owner}"]`).getAttribute('transform')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(150)
  const movedTransform = await member.getAttribute('transform')
  const wrapperAfter = await page.locator(`[data-vib-object="${owner}"]`).getAttribute('transform')
  console.log('step moved', { activeTag, beforeTransform, movedTransform, wrapperBefore, wrapperAfter })

  await page.getByRole('button', { name: /导出/ }).click()
  await page.waitForFunction(() => window.__savedSvg.length === 1)
  const exported = await page.evaluate(() => window.__savedSvg[0])
  const exportedKeepsFill = /fill:\s*#ff0066|fill:\s*rgb\(255,\s*0,\s*102\)/i.test(exported)
  const exportedKeepsMove = /matrix\(1 0 0 1 1 0\)/.test(exported)
  console.log('step exported', { exportedKeepsFill, exportedKeepsMove })

  const title = page.locator('.svg-stage [data-vib-role="text"] text').filter({ hasText: 'Large Figure Title' }).first()
  const tr = await title.boundingBox()
  if (!tr) throw new Error('missing title')
  await page.mouse.dblclick(tr.x + tr.width / 2, tr.y + tr.height / 2)
  const titleEditable = await page.locator('.inline-text-editor').isVisible()

  const result = {
    aggregateLayers,
    aggregateMembers,
    modeVisible: Boolean(modeText?.includes('高密度图 · 数据层模式')),
    selected,
    styledCount,
    movedTransform,
    exportedKeepsFill,
    exportedKeepsMove,
    titleEditable,
  }
  result.passed = aggregateLayers > 0 && aggregateMembers === 5000 && result.modeVisible && selected === 1 && styledCount > 100 && Boolean(movedTransform) && exportedKeepsFill && exportedKeepsMove && titleEditable
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
