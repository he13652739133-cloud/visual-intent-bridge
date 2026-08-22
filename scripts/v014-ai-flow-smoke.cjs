const { chromium } = require('playwright')

async function main() {
  const generatedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><g id="plot"><path d="M50 240 L150 160 L250 190 L400 80" fill="none" stroke="#333" stroke-width="3"/></g><g id="title"><text x="50" y="45">AI generated figure</text></g></svg>`
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(({ generatedSvg }) => {
    window.__chatPayloads = []
    window.__generatedCalls = 0
    window.vib = {
      discoverTools: async () => [
        { id: 'r', name: 'R', available: true, executable: 'Rscript', version: 'R 4.5.1' },
        { id: 'python', name: 'Python', available: true, executable: 'python', version: 'Python 3.13' },
      ],
      aiStatus: async () => ({
        defaultProvider: 'deepseek',
        providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock-v4', configured: true }],
      }),
      chatAI: async (payload) => {
        window.__chatPayloads.push(payload)
        return {
          provider: 'deepseek',
          model: 'mock-v4',
          content: JSON.stringify({
            reply: '可以。我会先用 R 生成一张折线图，生成后自动放到右侧画布。',
            actions: [{ type: 'generate-figure', backend: 'r', filename: 'trend.svg', title: '趋势图', code: 'out <- Sys.getenv("VIB_OUTPUT_PATH")' }],
          }),
        }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock-v4', content: 'OK' }),
      runGeneratedFigure: async () => {
        window.__generatedCalls += 1
        return {
          code: 0,
          stdout: 'ok', stderr: '', backend: 'r',
          outputPath: 'D:/VisualIntentBridge/outcome/mock/trend.svg',
          scriptPath: 'D:/VisualIntentBridge/outcome/mock/figure.R',
          jobDir: 'D:/VisualIntentBridge/outcome/mock',
          content: generatedSvg,
        }
      },
    }
  }, { generatedSvg })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  console.log('step: loaded')
  await page.getByRole('button', { name: '切换 AI 面板' }).click()
  console.log('step: ai opened')
  await page.locator('.prompt-box textarea').fill('用R生成一张折线图')
  await page.locator('.prompt-box button').click()
  console.log('step: prompt sent')
  await page.waitForSelector('.ai-proposal-card')
  console.log('step: proposal visible')
  const reply = await page.locator('.message.assistant').last().textContent()
  await page.getByRole('button', { name: '确认生成并加载' }).click()
  console.log('step: generation confirmed')
  await page.waitForSelector('[data-vib-object]')
  await page.waitForTimeout(250)
  const canvasTitle = await page.locator('.canvas-head strong').textContent()
  const chatPayloads = await page.evaluate(() => window.__chatPayloads)
  const generatedCalls = await page.evaluate(() => window.__generatedCalls)

  await page.locator('.ai-provider-box select').nth(1).selectOption('deep')
  console.log('step: deep selected')
  await page.locator('.prompt-box textarea').fill('这张图适合什么样的学术表达？')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  console.log('step: deep response')
  const deepPayloads = await page.evaluate(() => window.__chatPayloads)

  const result = {
    reply,
    canvasTitle,
    generatedCalls,
    fastThinking: chatPayloads[0]?.thinking,
    deepThinking: deepPayloads[1]?.thinking,
    passed: Boolean(
      reply?.includes('先用 R 生成') &&
      canvasTitle === 'trend.svg' &&
      generatedCalls === 1 &&
      chatPayloads[0]?.thinking === 'disabled' &&
      deepPayloads[1]?.thinking === 'enabled'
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

