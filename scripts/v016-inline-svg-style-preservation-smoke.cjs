const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const svgPath = path.join(process.cwd(), 'outcome', '2026-08-23_23-06-33-877_gantt_project', 'gantt_project.svg')
  const SVG = fs.readFileSync(svgPath, 'utf8')
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  page.setDefaultTimeout(8000)
  await page.addInitScript(({ SVG }) => {
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/gantt_project.svg', content: SVG }),
      readSvgPath: async () => ({ filePath: 'D:/mock/gantt_project.svg', content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      listConversations: async () => ({ version: 2, activeId: 'chat-1', conversations: [{ id: 'chat-1', title: '新对话', folder: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messageCount: 0 }] }),
      readConversation: async () => ({ version: 2, id: 'chat-1', title: '新对话', folder: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }),
      writeConversation: async (payload) => ({ version: 2, id: payload.id || 'chat-1', title: payload.title || '新对话', folder: payload.folder || '', createdAt: new Date().toISOString(), updatedAt: payload.updatedAt || new Date().toISOString(), messages: payload.messages || [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async () => ({ provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'OK', actions: [] }) }),
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('#patch_2 [data-vib-object] > path')
  await page.waitForTimeout(120)

  const result = await page.evaluate(() => {
    const q = (selector) => document.querySelector(selector)
    const patch1 = q('#patch_1 [data-vib-object] > path')
    const patch2 = q('#patch_2 [data-vib-object] > path')
    const grid = q('#line2d_1 [data-vib-object] > path')
    const label = q('#text_1 [data-vib-object] text')
    const facts = (node) => node ? {
      style: node.getAttribute('style') || '',
      fillInline: node.style?.fill || '',
      strokeInline: node.style?.stroke || '',
      computedFill: getComputedStyle(node).fill,
      computedStroke: getComputedStyle(node).stroke,
      fontSize: getComputedStyle(node).fontSize,
    } : null
    return {
      patch1: facts(patch1),
      patch2: facts(patch2),
      grid: facts(grid),
      label: facts(label),
    }
  })

  const white = (value) => /#ffffff|rgb\(255,\s*255,\s*255\)/i.test(String(value || ''))
  const gridStrokeOkay = /#b0b0b0|rgb\(176,\s*176,\s*176\)/i.test(`${result.grid?.style} ${result.grid?.computedStroke}`)
  const labelSizeOkay = /10px/.test(String(result.label?.fontSize || ''))
  result.passed = Boolean(
    white(`${result.patch1?.style} ${result.patch1?.fillInline} ${result.patch1?.computedFill}`) &&
    white(`${result.patch2?.style} ${result.patch2?.fillInline} ${result.patch2?.computedFill}`) &&
    gridStrokeOkay && labelSizeOkay
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
