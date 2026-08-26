const { chromium } = require('playwright')
const fs = require('node:fs')

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(() => {
    window.__configureCalls = []
    window.__testCalls = []
    window.__providerState = {
      deepseek: { provider: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-flash', configured: false },
      ark: { provider: 'ark', label: 'Volcano Ark / Doubao', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-0-pro-260215', configured: false },
    }
    window.vib = {
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '', qwenConfigured: false }),
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: Object.values(window.__providerState).map((item) => ({ ...item })) }),
      configureAIProvider: async (payload) => {
        window.__configureCalls.push({ provider: payload.provider, model: payload.model, baseUrl: payload.baseUrl, keyLength: String(payload.apiKey || '').length })
        const current = window.__providerState[payload.provider]
        current.configured = true
        current.model = payload.model || current.model
        current.baseUrl = payload.baseUrl || current.baseUrl
        return { ...current }
      },
      testAI: async ({ provider }) => {
        window.__testCalls.push(provider)
        const current = window.__providerState[provider]
        return { provider, model: current.model, content: 'OK' }
      },
    }
  })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '模型配置' }).click()

  const keyInput = page.getByPlaceholder('在这里粘贴你的 Key').first()
  await keyInput.fill('dummy-deepseek-local-test-key')
  await page.locator('.vision-config-panel').first().getByRole('button', { name: '保存到本机' }).click()
  await page.waitForFunction(() => window.__configureCalls.length === 1)
  await page.waitForTimeout(80)
  const deepseekKeyCleared = (await keyInput.inputValue()) === ''
  const deepseekPanel = await page.locator('.vision-config-panel').first().textContent()
  await page.locator('.vision-config-panel').first().getByRole('button', { name: '测试连接' }).click()
  await page.waitForFunction(() => window.__testCalls.includes('deepseek'))

  await page.getByLabel('模型服务').selectOption('ark')
  await page.waitForTimeout(80)
  const arkPanelLocator = page.locator('.vision-config-panel').first()
  const arkKey = arkPanelLocator.getByPlaceholder('在这里粘贴你的 Key')
  await arkKey.fill('ark-local-test-secret-123456')
  await arkPanelLocator.getByRole('button', { name: '保存到本机' }).click()
  await page.waitForFunction(() => window.__configureCalls.length === 2)
  await page.waitForTimeout(80)
  const arkKeyCleared = (await arkKey.inputValue()) === ''
  const arkPanel = await arkPanelLocator.textContent()
  await arkPanelLocator.getByRole('button', { name: '测试连接' }).click()
  await page.waitForFunction(() => window.__testCalls.includes('ark'))

  const calls = await page.evaluate(() => ({ configure: window.__configureCalls, tests: window.__testCalls }))
  const result = {
    deepseekKeyCleared,
    arkKeyCleared,
    deepseekPanel,
    arkPanel,
    calls,
    passed: Boolean(
      deepseekKeyCleared && arkKeyCleared &&
      deepseekPanel?.includes('已配置') && arkPanel?.includes('已配置') &&
      calls.configure.length === 2 &&
      calls.configure[0].provider === 'deepseek' && calls.configure[0].keyLength > 12 &&
      calls.configure[1].provider === 'ark' && calls.configure[1].keyLength > 12 &&
      calls.tests.includes('deepseek') && calls.tests.includes('ark')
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
