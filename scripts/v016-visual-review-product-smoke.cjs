const { chromium } = require('playwright')
const fs = require('node:fs')

const GEN1 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 360"><rect width="600" height="360" fill="#fff"/><text x="30" y="35">A</text><text x="320" y="35">B</text><circle cx="120" cy="150" r="8" fill="#d33"/><circle cx="165" cy="130" r="8" fill="#36c"/><rect x="330" y="90" width="55" height="190" fill="#d33"/><rect x="400" y="140" width="55" height="140" fill="#36c"/></svg>`
const GEN2 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 360"><rect width="600" height="360" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="16" font-weight="700">A</text><text x="314" y="28" font-family="Arial" font-size="16" font-weight="700">B</text><circle cx="120" cy="150" r="6" fill="#4477AA"/><circle cx="165" cy="130" r="6" fill="#EE6677"/><rect x="330" y="90" width="55" height="190" fill="#4477AA"/><rect x="400" y="140" width="55" height="140" fill="#EE6677"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ GEN1, GEN2 }) => {
    window.__runCount = 0
    window.__compareCount = 0
    window.__reviewCount = 0
    window.__inspectCount = 0
    window.__aiPayloads = []
    window.vib = {
      discoverTools: async () => [{ id: 'python', name: 'Python', executable: 'python', available: true, version: '3.x' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock-ds', configured: true }] }),
      checkPackages: async () => ({}),
      installPackages: async () => ({ code: 0, stdout: '', stderr: '' }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: true, provider: 'qwen', baseUrl: 'mock', model: 'qwen3-vl-plus', qwenConfigured: true }),
      openReferenceImage: async () => ({ filePath: 'D:/mock/reference.png', name: 'reference.png' }),
      inspectReferenceImage: async () => {
        window.__inspectCount += 1
        return {
          provider: 'qwen', model: 'qwen3-vl-plus', elapsedMs: 200,
          observation: window.__inspectCount === 1
            ? '参考图是紧凑的双面板科研图；统一Arial；面板字母左上；蓝红两色；留白克制；无外边框。'
            : JSON.stringify({ palette: ['#4477AA', '#EE6677'], continuousScales: [], fontFamily: 'Arial', fontHierarchy: '面板字母较大加粗，轴文字更小', panelLabelStyle: '左上角，粗体', axisAndTickStyle: '细轴线，小刻度', lineAndPointStyle: '线点克制', gridStyle: '无明显网格', borderAndBackground: '白底，无外边框', spacingAndWhitespace: '紧凑但留白均衡', legendAndColorbarStyle: '图例小而紧凑', emphasisStyle: '用颜色和粗体强调', informationDensity: '中等偏高' }),
        }
      },
      reviewSvgVision: async ({ svgContent }) => {
        window.__reviewCount += 1
        return {
          provider: 'qwen', model: 'qwen3-vl-plus', elapsedMs: 220,
          observation: String(svgContent).includes('font-weight="700"')
            ? '当前图实际可见两个面板；A/B字母统一加粗并左上对齐；蓝红配色统一；边距一致；无外边框。'
            : '当前图实际可见两个面板；A/B字母偏小且位置不一致；红蓝颜色过饱和；左右面板边距不统一；无外边框。',
        }
      },
      chatAI: async (payload) => {
        window.__aiPayloads.push(JSON.stringify(payload.messages || []))
        const system = String(payload.messages?.[0]?.content || '')
        const joined = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
        if (system.includes('科研图视觉质检器')) {
          window.__compareCount += 1
          const improved = joined.includes('统一加粗并左上对齐')
          return {
            provider: 'deepseek', model: 'mock-ds', content: JSON.stringify(improved
              ? { score: 9.1, summary: '主要视觉规则已经一致。', strengths: ['面板字母统一', '配色统一'], issues: [{ severity: 'low', area: '留白', problem: '仍可略微放松。', fix: '面板间距增加少量。' }], repairBrief: '微调留白即可。' }
              : { score: 6.4, summary: '结构正确，但面板字母、配色和边距还没有统一。', strengths: ['双面板结构正确'], issues: [{ severity: 'high', area: '面板层级', problem: 'A/B字母过小且位置不一致。', fix: '统一为左上角16pt Arial Bold。' }, { severity: 'medium', area: '颜色', problem: '颜色过饱和。', fix: '换成克制的蓝红配色。' }, { severity: 'high', area: '面板布局', problem: '参考图是2x2网格，当前不是。', fix: '把当前图改成2x2。' }], repairBrief: '统一面板字母、配色和边距，并改成2x2。' })
          }
        }
        if (system.includes('依据视觉质检修改科研绘图源代码')) {
          return { provider: 'deepseek', model: 'mock-ds', content: JSON.stringify({ reply: '已按质检统一面板字母、配色和边距。', actions: [{ type: 'generate-figure', backend: 'python', filename: 'review_repaired.svg', title: 'repair', code: 'repair-code' }] }) }
        }
        if (joined.includes('生成测试图')) {
          return { provider: 'deepseek', model: 'mock-ds', content: JSON.stringify({ reply: '生成测试图。', actions: [{ type: 'generate-figure', backend: 'python', filename: 'review_initial.svg', title: 'initial', code: 'initial-code' }] }) }
        }
        return { provider: 'deepseek', model: 'mock-ds', content: JSON.stringify({ reply: 'OK', actions: [] }) }
      },
      runGeneratedFigure: async (action) => {
        window.__runCount += 1
        const repaired = String(action.code).includes('repair-code')
        return {
          code: 0, stdout: '', stderr: '', backend: 'python',
          outputPath: repaired ? 'D:/mock/review_repaired.svg' : 'D:/mock/review_initial.svg',
          scriptPath: repaired ? 'D:/mock/repaired.py' : 'D:/mock/initial.py',
          jobDir: 'D:/mock', content: repaired ? GEN2 : GEN1, executedCode: action.code,
        }
      },
    }
  }, { GEN1, GEN2 })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '参考图' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('已经观察参考图'))

  await page.locator('.prompt-box textarea').fill('生成测试图')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => window.__runCount === 1 || Boolean(document.querySelector('.ai-proposal-card')))
  if (await page.locator('.ai-proposal-card').count()) await page.getByRole('button', { name: '确认生成并加载' }).click()
  await page.waitForFunction(() => window.__runCount === 1)

  await page.getByRole('button', { name: '视觉质检' }).click()
  await page.waitForSelector('.visual-review-card')
  await page.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('6.4 / 10'))
  const beforeText = await page.locator('.visual-review-card').textContent()
  const repairDisabled = await page.getByRole('button', { name: '按质检一键修正' }).isDisabled()
  await page.getByRole('button', { name: '按质检一键修正' }).click()
  await page.waitForFunction(() => window.__runCount === 2 && window.__compareCount === 2)
  await page.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('9.1 / 10'))
  const afterText = await page.locator('.visual-review-card').textContent()
  const counters = await page.evaluate(() => ({ runs: window.__runCount, reviews: window.__reviewCount, compares: window.__compareCount, inspects: window.__inspectCount }))
  const styleIsolation = await page.evaluate(() => {
    const payloads = window.__aiPayloads || []
    return payloads.every((text) => !String(text).includes('参考图是紧凑的双面板科研图'))
  })
  const result = {
    beforeText,
    afterText,
    repairDisabled,
    counters,
    styleIsolation,
    structuralReviewFiltered: !String(beforeText).includes('2x2') && !String(beforeText).includes('面板布局'),
    passed: Boolean(beforeText?.includes('6.4 / 10') && afterText?.includes('9.1 / 10') && !repairDisabled && styleIsolation && !String(beforeText).includes('2x2') && !String(beforeText).includes('面板布局') && counters.runs === 2 && counters.reviews === 2 && counters.compares === 2 && counters.inspects === 2),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
