const { chromium } = require('playwright')
const fs = require('node:fs')

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(() => {
    window.__qwenConfigureCalls = []
    window.__visionTests = 0
    window.__visionConfigured = false
    window.vib = {
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => window.__visionConfigured
        ? { configured: true, provider: 'qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen3-vl-plus', qwenConfigured: true }
        : { configured: false, baseUrl: '', model: '', qwenConfigured: false },
      configureQwenVision: async (payload) => {
        window.__qwenConfigureCalls.push({ model: payload.model, baseUrl: payload.baseUrl, keyLength: String(payload.apiKey || '').length })
        window.__visionConfigured = true
        return { configured: true, provider: 'qwen', model: payload.model || 'qwen3-vl-plus' }
      },
      testVision: async () => {
        window.__visionTests += 1
        return { provider: 'qwen', model: 'qwen3-vl-plus', observation: '看到了 Visual Intent Bridge 标识。', elapsedMs: 321 }
      },
    }
  })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '视觉配置' }).click()
  const keyInput = page.getByPlaceholder('在这里粘贴你的 Key')
  await keyInput.fill('dummy-qwen-local-test-key')
  await page.getByRole('button', { name: '保存到本机' }).click()
  await page.waitForFunction(() => window.__visionConfigured === true)
  await page.waitForTimeout(80)
  const keyCleared = (await keyInput.inputValue()) === ''
  const statusText = await page.locator('.vision-config-panel').textContent()
  await page.getByRole('button', { name: '测试视觉连接' }).click()
  await page.waitForFunction(() => window.__visionTests === 1)
  const testText = await page.locator('.vision-test-message').textContent()
  const calls = await page.evaluate(() => window.__qwenConfigureCalls)
  const result = {
    keyCleared,
    statusText,
    testText,
    calls,
    passed: Boolean(
      keyCleared && calls.length === 1 && calls[0].keyLength > 12 &&
      calls[0].model === 'qwen3-vl-plus' &&
      String(calls[0].baseUrl).includes('dashscope.aliyuncs.com/compatible-mode/v1') &&
      statusText?.includes('已配置') && testText?.includes('连接成功') && testText?.includes('qwen3-vl-plus')
    ),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
