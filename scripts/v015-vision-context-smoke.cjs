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
      visionStatus: async () => ({ configured: true, provider: 'auto', baseUrl: '', model: 'deepseek-v4-flash-vision-exp + qwen3-vl-plus', duhaiInstalled: false, paddleConfigured: false, qwenConfigured: true, qwenModel: 'qwen3-vl-plus', deepseekVisionConfigured: true, deepseekVisionModel: 'deepseek-v4-flash-vision-exp' }),
      openReferenceImage: async () => ({ filePath: 'D:/mock/reference.png', name: 'reference.png' }),
      inspectReferenceImage: async ({ prompt }) => ({
        provider: 'qwen',
        model: 'qwen3-vl-plus',
        elapsedMs: 1250,
        deterministicTextFacts: { textCount: 2, capturedCount: 2, complete: true, entries: [{ text: 'SECRET_GENE_X' }, { text: 'SECRET_SAMPLE_Y' }] },
        observation: String(prompt || '').includes('只提取这张科研图的跨图型视觉风格')
          ? JSON.stringify({ palette: ['#4477AA', '#EE6677'], continuousScales: [], fontFamily: 'Arial', fontHierarchy: '标题较大，轴标签中等，刻度与图例较小', panelLabelStyle: '大写粗体字母，左上角', axisAndTickStyle: '细黑轴线和短刻度', lineAndPointStyle: '细线和小实心圆点', gridStyle: '无或极浅网格', borderAndBackground: '白底，无外边框', spacingAndWhitespace: '留白较多，面板间距均匀', legendAndColorbarStyle: '图内右上紧凑图例', emphasisStyle: '克制的蓝红强调', informationDensity: '中等' })
          : '参考图为左右双面板科研图；左侧是蓝色折线与圆点，右侧是带95%置信区间的系数点图；无整图标题；图例位于右上；留白较多。',
      }),
      chatAI: async (payload) => {
        window.__chatCalls.push(payload)
        return { provider: 'deepseek', model: 'mock', thinking: 'disabled', content: JSON.stringify({ reply: '我会沿用参考图的克制配色、字体层级和留白节奏，但不复制面板结构。', actions: [] }) }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '参考图' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('已经观察参考图 reference.png'))
  const status = await page.locator('.ai-context-status').textContent()
  await page.getByRole('button', { name: '查看风格规则' }).click()
  const stylePanelText = await page.locator('.reference-style-card').textContent()

  await page.locator('.prompt-box textarea').fill('参考这张图，告诉我你会怎么画下一张')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => (window.__chatCalls || []).length >= 1)
  const call = await page.evaluate(() => window.__chatCalls[0])
  const context = (call.messages || []).map((item) => String(item.content || '')).join('\n')
  const result = {
    status,
    fullObservationHidden: !context.includes('左右双面板科研图') && !context.includes('95%置信区间'),
    styleCapsuleVisible: context.includes('#4477AA') && context.includes('图内右上紧凑图例') && context.includes('只参考风格'),
    contextHasModel: context.includes('已配置 auto / deepseek-v4-flash-vision-exp + qwen3-vl-plus'),
    contextHasReferenceName: context.includes('reference.png'),
    stylePanelVisible: Boolean(stylePanelText?.includes('#4477AA') && stylePanelText?.includes('留白较多')),
    deterministicReferenceTextHidden: !context.includes('SECRET_GENE_X') && !context.includes('SECRET_SAMPLE_Y') && !context.includes('deterministicTextFacts'),
    assistantMessage: await page.locator('.message.assistant').last().textContent(),
  }
  result.passed = Boolean(
    status?.includes('视觉自动路由') && status?.includes('DS✓') && status?.includes('Qwen✓') && status?.includes('已挂参考图') &&
    result.fullObservationHidden && result.styleCapsuleVisible && result.contextHasModel && result.contextHasReferenceName && result.stylePanelVisible && result.deterministicReferenceTextHidden
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
