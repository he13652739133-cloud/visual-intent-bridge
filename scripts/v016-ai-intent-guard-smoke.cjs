const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 320"><rect width="500" height="320" fill="#fff"/><text x="120" y="40">Current edited chart</text><path d="M60 250 L200 150 L420 180" fill="none" stroke="#4f74d0" stroke-width="3"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(({ SVG }) => {
    window.__saveCalls = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/current.svg', content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveJson: async (payload) => { window.__saveCalls.push(payload); return `D:/mock/${payload.defaultPath}` },
      chatAI: async (payload) => {
        const joined = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
        const system = String(payload.messages?.[0]?.content || '')
        if (system.includes('禁止重新生成整张图')) {
          return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '保留当前图，只把选中对象的线条加粗一点。', actions: [{ type: 'style', patch: { strokeWidth: 2 } }] }) }
        }
        if (joined.includes('帮我保存当前项目')) {
          return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '我来保存当前项目。', actions: [{ type: 'save-project' }] }) }
        }
        if (joined.includes('优化一下当前图')) {
          return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '我重新生成一张优化图。', actions: [{ type: 'generate-figure', backend: 'r', filename: 'wrong.svg', code: 'svg(Sys.getenv("VIB_OUTPUT_PATH")); plot(1:2); dev.off()' }] }) }
        }
        return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: 'OK', actions: [] }) }
      },
    }
  }, { SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.getByLabel('切换 AI 面板').click()

  await page.locator('.prompt-box textarea').fill('优化一下当前图，但保留我刚才手工修改的状态')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const optimizeCard = await page.locator('.ai-proposal-card').textContent()
  const optimizeButtonDisabled = await page.locator('.ai-proposal-card button').first().isDisabled()
  const guarded = !String(optimizeCard).includes('确认生成并加载') && !optimizeButtonDisabled && String(optimizeCard).includes('保留当前图')
  await page.locator('.ai-proposal-card .secondary').click()

  await page.locator('.prompt-box textarea').fill('帮我保存当前项目')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const saveCard = await page.locator('.ai-proposal-card').textContent()
  await page.getByRole('button', { name: '确认执行' }).click()
  await page.waitForFunction(() => (window.__saveCalls || []).length === 1)
  const saveCalls = await page.evaluate(() => window.__saveCalls.length)

  const result = { guarded, optimizeCard, optimizeButtonDisabled, saveCard, saveCalls }
  result.passed = Boolean(guarded && saveCard?.includes('确认执行') && saveCalls === 1)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
