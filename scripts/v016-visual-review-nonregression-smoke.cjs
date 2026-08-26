const { chromium } = require('playwright')
const fs = require('node:fs')

const INITIAL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="20" y="30">A</text><circle cx="150" cy="150" r="8" fill="#4477AA"/></svg>`
const CANDIDATE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="20" y="30">A</text><circle cx="150" cy="150" r="18" fill="#ff0000"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1400, height: 880 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ INITIAL, CANDIDATE }) => {
    window.__runCount = 0
    window.__reviewCount = 0
    window.__inspectCount = 0
    window.vib = {
      discoverTools: async () => [{ id: 'python', name: 'Python', executable: 'python', available: true }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({}), installPackages: async () => ({ code: 0, stdout: '', stderr: '' }),
      readPreferences: async () => ({ version: 1, rules: [] }), readConversation: async () => ({ version: 1, messages: [] }), writeConversation: async (p) => p,
      visionStatus: async () => ({ configured: true, provider: 'qwen', baseUrl: 'mock', model: 'qwen3-vl-plus', qwenConfigured: true }),
      openReferenceImage: async () => ({ filePath: 'D:/mock/ref.png', name: 'ref.png' }),
      inspectReferenceImage: async () => {
        window.__inspectCount += 1
        return { provider: 'qwen', model: 'qwen3-vl-plus', elapsedMs: 100, observation: window.__inspectCount === 1
          ? '完整参考结构观察，不应进入风格模式。'
          : JSON.stringify({ palette: ['#4477AA'], continuousScales: [], fontFamily: 'Arial', fontHierarchy: '层级清晰', panelLabelStyle: '左上粗体', axisAndTickStyle: '细轴', lineAndPointStyle: '小点', gridStyle: '浅灰细线', borderAndBackground: '白底无框', spacingAndWhitespace: '均衡留白', legendAndColorbarStyle: '紧凑', emphasisStyle: '单一强调色', informationDensity: '中等' }) }
      },
      reviewSvgVision: async ({ svgContent }) => {
        window.__reviewCount += 1
        const candidate = String(svgContent).includes('r="18"')
        return { provider: 'qwen', model: 'qwen3-vl-plus', elapsedMs: 100, observation: candidate ? '当前图点过大且高饱和红色。' : '当前图蓝色小点，留白均衡。' }
      },
      chatAI: async (payload) => {
        const system = String(payload.messages?.[0]?.content || '')
        const joined = JSON.stringify(payload.messages || [])
        if (system.includes('科研图视觉质检器')) {
          const worse = joined.includes('点过大')
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify(worse
            ? { score: 6.0, summary: '候选更差。', strengths: [], issues: [{ severity: 'high', area: '颜色', problem: '过饱和', fix: '恢复克制蓝色' }], repairBrief: '恢复克制蓝色' }
            : { score: 7.2, summary: '当前图尚可。', strengths: ['颜色克制'], issues: [{ severity: 'medium', area: '留白', problem: '可微调', fix: '略增留白' }], repairBrief: '略增留白' }) }
        }
        if (system.includes('依据视觉质检修改科研绘图源代码')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '生成候选修正版', actions: [{ type: 'generate-figure', backend: 'python', filename: 'candidate.svg', code: 'candidate-code' }] }) }
        }
        if (joined.includes('生成初始图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '生成初始图', actions: [{ type: 'generate-figure', backend: 'python', filename: 'initial.svg', code: 'initial-code' }] }) }
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'OK', actions: [] }) }
      },
      runGeneratedFigure: async (action) => {
        window.__runCount += 1
        const candidate = String(action.code).includes('candidate')
        return { code: 0, stdout: '', stderr: '', backend: 'python', outputPath: candidate ? 'D:/mock/candidate.svg' : 'D:/mock/initial.svg', scriptPath: candidate ? 'D:/mock/candidate.py' : 'D:/mock/initial.py', jobDir: 'D:/mock', content: candidate ? CANDIDATE : INITIAL, executedCode: action.code }
      },
    }
  }, { INITIAL, CANDIDATE })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '参考图' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('风格胶囊'))
  await page.locator('.prompt-box textarea').fill('生成初始图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name: '确认生成并加载' }).click()
  await page.waitForFunction(() => window.__runCount === 1)
  await page.getByRole('button', { name: '视觉质检' }).click()
  await page.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('7.2 / 10'))
  await page.getByRole('button', { name: '按质检一键修正' }).click()
  await page.waitForFunction(() => window.__runCount === 2 && window.__reviewCount === 2)
  await page.waitForFunction(() => document.body.innerText.includes('没有高于当前'))
  const currentTitle = await page.locator('.canvas-head strong').textContent()
  const reviewText = await page.locator('.visual-review-card').textContent()
  const messageText = await page.locator('.message-list').textContent()
  const result = {
    currentTitle,
    reviewText,
    messageHasReject: String(messageText).includes('没有高于当前 7.2/10'),
    runCount: await page.evaluate(() => window.__runCount),
    passed: String(currentTitle).includes('initial.svg') && String(reviewText).includes('7.2 / 10') && String(messageText).includes('没有高于当前 7.2/10'),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
