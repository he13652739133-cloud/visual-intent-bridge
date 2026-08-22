const { chromium } = require('playwright')
const fs = require('node:fs')

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(7000)
  await page.addInitScript(() => {
    window.__chatCalls = []
    window.vib = {
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: true, provider: 'qwen', baseUrl: 'mock', model: 'qwen3-vl-plus', duhaiInstalled: false, paddleConfigured: false, qwenConfigured: true }),
      openReferenceImage: async () => ({ filePath: 'D:/mock/reference.png', name: 'reference.png' }),
      inspectReferenceImage: async () => ({
        provider: 'qwen',
        model: 'qwen3-vl-plus',
        elapsedMs: 1250,
        observation: '参考图为左右双面板科研图；左侧是蓝色折线与圆点，右侧是带95%置信区间的系数点图；无整图标题；图例位于右上；留白较多。',
      }),
      chatAI: async (payload) => {
        window.__chatCalls.push(payload)
        return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '我会按参考图的双面板结构来设计。', actions: [] }) }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '参考图' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('已经观察参考图 reference.png'))
  const status = await page.locator('.ai-context-status').textContent()

  await page.locator('.prompt-box textarea').fill('参考这张图，告诉我你会怎么画下一张')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => (window.__chatCalls || []).length >= 1)
  const call = await page.evaluate(() => window.__chatCalls[0])
  const context = (call.messages || []).map((item) => String(item.content || '')).join('\n')
  const result = {
    status,
    contextHasObservation: context.includes('左右双面板科研图') && context.includes('95%置信区间'),
    contextHasModel: context.includes('已配置 qwen / qwen3-vl-plus'),
    contextHasReferenceName: context.includes('reference.png'),
    assistantMessage: await page.locator('.message.assistant').last().textContent(),
  }
  result.passed = Boolean(
    status?.includes('视觉已配置 qwen3-vl-plus') && status?.includes('已挂参考图') &&
    result.contextHasObservation && result.contextHasModel && result.contextHasReferenceName
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
