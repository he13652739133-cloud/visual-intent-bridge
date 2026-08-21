const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const app = await electron.launch({ args: ['.'], cwd: root })
  const page = await app.firstWindow()
  await page.getByRole('button', { name: '切换 AI 面板' }).click()
  await page.waitForSelector('.ai-provider-box', { timeout: 15000 })
  const status = await page.evaluate(() => window.vib.aiStatus())
  const visible = await page.locator('.ai-provider-box').textContent()
  await app.close()

  const providers = status.providers || []
  const deepseek = providers.find((provider) => provider.provider === 'deepseek')
  const ark = providers.find((provider) => provider.provider === 'ark')
  const serialized = JSON.stringify(status)
  const result = {
    defaultProvider: status.defaultProvider,
    deepseek,
    ark,
    visible,
    exposesApiKeyField: serialized.includes('apiKey') || serialized.includes('API_KEY'),
    passed:
      Boolean(deepseek) &&
      Boolean(ark) &&
      deepseek.baseUrl === 'https://api.deepseek.com' &&
      Boolean(deepseek.model) &&
      ark.baseUrl === 'https://ark.cn-beijing.volces.com/api/v3' &&
      Boolean(ark.model) &&
      !serialized.includes('sk-') &&
      !serialized.includes('apiKey') &&
      !serialized.includes('API_KEY'),
  }
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
