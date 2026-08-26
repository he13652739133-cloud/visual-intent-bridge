const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const root = path.resolve(__dirname, '..')
  const sourcePath = path.join(root, 'outcome', '2026-08-22_15-57-08-410_revolution_quota_facet', 'revolution_quota_facet.svg')
  const svg = fs.readFileSync(sourcePath, 'utf8')
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(20000)
  await page.addInitScript(({ svg, sourcePath }) => {
    window.__chatPayloads = []
    window.vib = {
      openSvg: async () => ({ filePath: sourcePath, content: svg }),
      discoverTools: async () => [{ id: 'r', name: 'R', executable: 'Rscript', available: true, version: '4.x' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async (payload) => {
        window.__chatPayloads.push(payload)
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '已收到压缩后的大规模选择摘要。', actions: [] }) }
      },
    }
  }, { svg, sourcePath })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  const start = Date.now()
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('revolution_quota_facet.svg'))
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-object]').length > 1800)
  const openMs = Date.now() - start

  const domStats = await page.evaluate(() => ({
    objects: document.querySelectorAll('[data-vib-object]').length,
    circles: document.querySelectorAll('.svg-stage [data-vib-object] circle').length,
    hitCircles: document.querySelectorAll('[data-vib-hit-layer] circle').length,
    hitTargets: document.querySelectorAll('[data-vib-hit-target]').length,
  }))

  const circleBoxes = await page.locator('.svg-stage [data-vib-object] circle').evaluateAll((nodes) => nodes.slice(0, 250).map((node) => {
    const r = node.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  }).filter((r) => r.w > 0 && r.h > 0))
  if (circleBoxes.length < 2) throw new Error('not enough visible points')
  const first = circleBoxes[0]
  let second = circleBoxes.find((box) => Math.hypot(box.x - first.x, box.y - first.y) > 30) || circleBoxes[circleBoxes.length - 1]

  const clickStart = Date.now()
  await page.mouse.click(first.x + first.w / 2, first.y + first.h / 2)
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-object][data-selected="true"]').length === 1)
  const firstSelected = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  await page.mouse.click(second.x + second.w / 2, second.y + second.h / 2)
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-object][data-selected="true"]').length === 1)
  const secondSelected = await page.locator('[data-vib-object][data-selected="true"]').getAttribute('data-vib-object')
  const twoClicksMs = Date.now() - clickStart

  const title = page.locator('.svg-stage text').filter({ hasText: '废科举前' }).first()
  const titleBox = await title.boundingBox()
  if (!titleBox) throw new Error('facet title not found')
  await page.mouse.dblclick(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2)
  await page.waitForSelector('.inline-text-editor')
  const titleEditorValue = await page.getByLabel('编辑文字内容').inputValue()
  const titleSelectedCount = await page.locator('[data-vib-object][data-selected="true"]').count()
  await page.getByLabel('编辑文字内容').press('Escape')

  const layerButtons = await page.locator('.layer-list button').count()
  const densityNote = await page.locator('.layer-density-note').first().textContent()

  // Deliberately select everything to prove AI context is compacted instead of
  // serializing ~1,800 full SVG object records.
  await page.keyboard.press('Control+a')
  await page.getByLabel('切换 AI 面板').click().catch(() => {})
  if (!(await page.locator('.ai-panel').isVisible())) await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('只总结当前大规模选择，不要生成图。')
  const preSend = await page.evaluate(() => ({ selected: document.querySelectorAll('[data-vib-object][data-selected="true"]').length, aiVisible: Boolean(document.querySelector('.ai-panel') && getComputedStyle(document.querySelector('.ai-panel')).display !== 'none') }))
  const sendDisabled = await page.locator('.prompt-box button').isDisabled()
  console.log('pre-send', { ...preSend, sendDisabled })
  await page.locator('.prompt-box button').click()
  await page.waitForTimeout(1200)
  const afterSend = await page.evaluate(() => ({ chatCalls: (window.__chatPayloads || []).length, messages: Array.from(document.querySelectorAll('.message')).slice(-3).map((node) => node.textContent) }))
  console.log('after-send', afterSend)
  await page.waitForFunction(() => (window.__chatPayloads || []).length >= 1, null, { timeout: 30000 })
  const payload = await page.evaluate(() => window.__chatPayloads[0])
  const chatCalls = await page.evaluate(() => (window.__chatPayloads || []).length)
  const payloadText = JSON.stringify(payload)
  const contextCompacted = payloadText.includes('compacted') && payloadText.includes('选择对象很多')

  const toolSlot = await page.locator('.ai-tools-slot').boundingBox()
  const messageBox = await page.locator('.message-list').boundingBox()
  const toolStyle = await page.locator('.ai-provider-box').evaluate((node) => ({ maxHeight: getComputedStyle(node).maxHeight, grid: getComputedStyle(node).gridTemplateColumns }))

  const result = {
    openMs,
    objects: domStats.objects,
    denseCircles: domStats.circles,
    hitCircles: domStats.hitCircles,
    hitTargets: domStats.hitTargets,
    singlePointFirst: Boolean(firstSelected),
    switchedPoint: Boolean(secondSelected && secondSelected !== firstSelected),
    twoClicksMs,
    titleEditable: titleEditorValue.includes('废科举前') && titleSelectedCount === 1,
    layerButtons,
    densityNote: Boolean(densityNote?.includes('高密度图层')),
    aiPayloadChars: payloadText.length,
    contextCompacted,
    singleChatCall: chatCalls === 1,
    toolSlotHeight: toolSlot?.height || 0,
    messageHeight: messageBox?.height || 0,
    twoColumnTools: toolStyle.grid.split(' ').length >= 2,
  }
  result.passed = Boolean(
    result.objects > 1800 && result.denseCircles > 1800 && result.hitCircles < 100 &&
    result.singlePointFirst && result.switchedPoint && result.titleEditable && result.layerButtons < 100 && result.densityNote &&
    result.aiPayloadChars < 120000 && result.contextCompacted && result.singleChatCall && result.toolSlotHeight <= 180 && result.messageHeight > 250 && result.twoColumnTools
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
