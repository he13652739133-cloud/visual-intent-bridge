const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
  <polygon points="0,0 600,0 600,400 0,400" fill="#ffffff"/>
  <path d="M80 300 L180 220 L300 250 L500 120" fill="none" stroke="#4f74d0" stroke-width="2"/>
  <circle cx="80" cy="300" r="3" fill="#4f74d0"/>
  <circle cx="500" cy="120" r="3" fill="#4f74d0"/>
  <text id="chart-title" x="185" y="48" font-family="Arial" font-size="24" fill="#111111">Old title</text>
</svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(({ SVG }) => {
    window.__savedSvg = ''
    window.__savedProjects = []
    window.__conversationWrites = []
    window.__chatCalls = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/v016.svg', content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => ({ version: 1, rules: payload.rules || [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => { window.__conversationWrites.push(JSON.parse(JSON.stringify(payload))); return { version: 1, ...payload } },
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveSvg: async (payload) => { window.__savedSvg = payload.content; return 'D:/mock/export.svg' },
      saveJson: async (payload) => { window.__savedProjects.push(payload); return `D:/mock/${payload.defaultPath}` },
      chatAI: async (payload) => {
        window.__chatCalls.push(payload)
        const system = String(payload.messages?.[0]?.content || '')
        if (system.includes('用户明确要求实际生成一张科研图')) {
          return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '已补齐真实生成动作。', actions: [{ type: 'generate-figure', backend: 'r', filename: 'similar.svg', code: 'svg(Sys.getenv("VIB_OUTPUT_PATH")); plot(1:3); dev.off()' }] }) }
        }
        return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '好的，马上生成。', actions: [] }) }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object]')

  const background = page.locator('[data-vib-role="background"]')
  const backgroundCount = await background.count()
  const backgroundLocked = backgroundCount ? await background.first().getAttribute('data-locked') : null
  const backgroundPointer = backgroundCount ? await background.first().evaluate((node) => node.style.pointerEvents) : null

  const pointProxy = page.locator('[data-vib-hit-target] circle').first()
  const pointProxyBox = await pointProxy.boundingBox()
  if (!pointProxyBox) throw new Error('point hit proxy missing')
  await page.mouse.click(pointProxyBox.x + pointProxyBox.width / 2, pointProxyBox.y + pointProxyBox.height / 2)
  await page.waitForTimeout(80)
  const selectedSeries = await page.locator('[data-vib-semantic-group="data-series-1"][data-selected="true"]').count()

  const title = page.locator('[data-vib-object]').filter({ has: page.locator('text#chart-title') }).first()
  const titleBox = await title.boundingBox()
  if (!titleBox) throw new Error('title missing')
  await page.mouse.dblclick(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2)
  const editor = page.getByLabel('编辑文字内容')
  await editor.waitFor()
  await editor.fill('New title from user')
  await editor.press('Enter')
  await page.waitForTimeout(100)
  const editedText = await title.locator('text').textContent()

  await page.getByRole('button', { name: '导出图' }).click()
  await page.waitForFunction(() => String(window.__savedSvg || '').includes('New title from user'))
  const exportedHasText = await page.evaluate(() => String(window.__savedSvg || '').includes('New title from user'))

  await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('给我生成一个类似的图，然后我拿它测试模板')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const proposalText = await page.locator('.ai-proposal-card').textContent()
  const generationRetryUsed = await page.evaluate(() => (window.__chatCalls || []).some((call) => String(call.messages?.[0]?.content || '').includes('用户明确要求实际生成一张科研图')))
  const conversationPersisted = await page.waitForFunction(() => (window.__conversationWrites || []).some((item) => (item.messages || []).some((m) => m.role === 'user' && String(m.content).includes('生成一个类似的图'))), null, { timeout: 5000 }).then(() => true).catch(() => false)

  const editListText = await page.locator('.edit-list').textContent().catch(() => '')
  const result = {
    backgroundCount,
    backgroundLocked,
    backgroundPointer,
    pointProxyWidth: pointProxyBox.width,
    pointProxyHeight: pointProxyBox.height,
    selectedSeries,
    editedText,
    exportedHasText,
    proposalText,
    generationRetryUsed,
    conversationPersisted,
    editListText,
  }
  result.passed = Boolean(
    backgroundCount >= 1 && backgroundLocked === 'true' && backgroundPointer === 'none' &&
    pointProxyBox.width >= 14 && pointProxyBox.height >= 14 && selectedSeries === 3 &&
    editedText === 'New title from user' && exportedHasText &&
    proposalText?.includes('确认生成并加载') && generationRetryUsed && conversationPersisted
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
