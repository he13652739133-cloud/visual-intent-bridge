const { chromium } = require('playwright')

async function main() {
  const generatedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><path d="M40 190 L130 110 L220 150 L350 60" fill="none" stroke="#333"/></svg>`
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  await page.addInitScript(({ generatedSvg }) => {
    window.__runCount = 0
    window.__chatCount = 0
    window.vib = {
      discoverTools: async () => [{ id: 'r', name: 'R', available: true, executable: 'Rscript', version: 'R 4.5.1' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      chatAI: async () => {
        window.__chatCount += 1
        if (window.__chatCount === 1) {
          return { content: JSON.stringify({ reply: '我先用R生成。', actions: [{ type: 'generate-figure', backend: 'r', filename: 'repair.svg', code: 'library(missingPackage)' }] }) }
        }
        return { content: JSON.stringify({ reply: '发现缺包，已改成基础R实现。', actions: [{ type: 'generate-figure', backend: 'r', filename: 'repair.svg', code: 'svg(Sys.getenv("VIB_OUTPUT_PATH")); plot(1:3); dev.off()' }] }) }
      },
      testAI: async () => ({ content: 'OK' }),
      runGeneratedFigure: async () => {
        window.__runCount += 1
        if (window.__runCount === 1) throw new Error("there is no package called 'missingPackage'")
        return { code: 0, stdout: 'ok', stderr: '', backend: 'r', outputPath: 'D:/VisualIntentBridge/outcome/mock/repair.svg', scriptPath: 'D:/VisualIntentBridge/outcome/mock/figure.R', jobDir: 'D:/VisualIntentBridge/outcome/mock', content: generatedSvg }
      },
    }
  }, { generatedSvg })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '切换 AI 面板' }).click()
  await page.locator('.prompt-box textarea').fill('用R生成一张图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name: '确认生成并加载' }).click()
  await page.waitForTimeout(500)
  const runCount = await page.evaluate(() => window.__runCount)
  const chatCount = await page.evaluate(() => window.__chatCount)
  const messages = await page.locator('.message.assistant').allTextContents()
  const canvasTitle = await page.locator('.canvas-head strong').textContent()
  const result = {
    runCount,
    chatCount,
    canvasTitle,
    messages,
    passed: runCount === 2 && chatCount === 2 && canvasTitle === 'repair.svg' && messages.some((item) => item.includes('已改成基础R实现')),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

