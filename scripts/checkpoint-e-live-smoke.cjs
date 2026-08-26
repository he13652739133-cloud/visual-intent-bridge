const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const app = await electron.launch({ args: ['.'], cwd: root })
  const page = await app.firstWindow()
  await page.waitForSelector('.ai-provider-box', { state: 'attached', timeout: 15000 })
  const status = await page.evaluate(() => window.vib.aiStatus())
  const results = []
  for (const provider of status.providers || []) {
    if (!provider.configured) {
      results.push({ provider: provider.provider, model: provider.model, configured: false, tested: false })
      continue
    }
    try {
      const response = await page.evaluate((name) => window.vib.testAI({ provider: name }), provider.provider)
      results.push({ provider: provider.provider, model: response.model, configured: true, tested: true, ok: Boolean(response.content) })
    } catch (error) {
      results.push({ provider: provider.provider, model: provider.model, configured: true, tested: true, ok: false, error: String(error).slice(0, 500) })
    }
  }
  await app.close()
  const result = {
    results,
    passed: results.every((item) => !item.configured || item.ok),
  }
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
