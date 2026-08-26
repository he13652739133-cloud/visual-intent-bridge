const { chromium } = require('playwright')
const fs = require('node:fs')

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(() => {
    window.vib = {
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '', qwenConfigured: false }),
      // Intentionally omit configureQwenVision/testVision to simulate a renderer
      // hot-reloaded on top of an older Electron preload/main process.
    }
  })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '视觉配置' }).click()
  const panel = page.locator('.vision-config-panel')
  const initialText = await panel.textContent()
  await page.getByPlaceholder('在这里粘贴你的 Key').fill('dummy-qwen-local-test-key')
  await page.getByRole('button', { name: '保存到本机' }).click()
  const afterClick = await panel.textContent()
  const result = {
    initialWarnsRestart: Boolean(initialText?.includes('Electron 主进程还是旧版')),
    clickExplainsRestart: Boolean(afterClick?.includes('请完全关闭 Visual Intent Bridge') && afterClick?.includes('重新双击')),
  }
  result.passed = result.initialWarnsRestart && result.clickExplainsRestart
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
