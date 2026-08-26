const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG_A = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><rect width="420" height="260" fill="#fff"/><text x="24" y="32">A</text><circle cx="120" cy="140" r="8" fill="#4477AA"/></svg>`
const SVG_B = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><rect width="420" height="260" fill="#fff"/><text x="24" y="32">B</text><circle cx="190" cy="140" r="8" fill="#4477AA"/></svg>`
const STYLE = { palette:['#4477AA','#EE6677'], continuousScales:[], fontFamily:'Arial', fontHierarchy:'清晰层级', panelLabelStyle:'左上粗体', axisAndTickStyle:'细轴线', lineAndPointStyle:'克制', gridStyle:'无网格', borderAndBackground:'白底', spacingAndWhitespace:'均衡', legendAndColorbarStyle:'紧凑', emphasisStyle:'颜色强调', informationDensity:'中等' }
const OBS = '参考图使用Arial、蓝红配色、均衡留白。'

async function install(page, { svg, path, savedProject }) {
  await page.addInitScript(({ svg, path, savedProject, STYLE, OBS }) => {
    window.__savedProject = savedProject || null
    window.__runCount = 0
    window.vib = {
      openSvg: async () => ({ filePath:path, content:svg }),
      openJson: async () => window.__savedProject ? ({ filePath:'D:/mock/project.vib-project.json', content:window.__savedProject }) : null,
      saveJson: async (payload) => { window.__savedProject = payload.content; return 'D:/mock/project.vib-project.json' },
      discoverTools: async () => [{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (p) => ({ version:1, ...p }),
      visionStatus: async () => ({ configured:true, provider:'qwen', baseUrl:'mock', model:'qwen3-vl-plus', qwenConfigured:true }),
      openReferenceImage: async () => ({ filePath:'D:/private/reference.png', name:'reference.png' }),
      inspectReferenceImage: async () => ({ provider:'qwen', model:'qwen3-vl-plus', elapsedMs:50, observation: JSON.stringify(STYLE) }),
      reviewSvgVision: async () => ({ provider:'qwen', model:'qwen3-vl-plus', elapsedMs:50, observation:'当前图视觉观察。' }),
      chatAI: async (payload) => {
        const system = String(payload.messages?.[0]?.content || '')
        const joined = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
        if (system.includes('科研图视觉质检器')) {
          return { provider:'deepseek', model:'mock', content:JSON.stringify({ score:8.2, confidence:'high', scoreRange:[7.8,8.6], summary:'原图质检结果。', strengths:['风格一致'], issues:[], repairBrief:'微调。' }) }
        }
        if (joined.includes('生成原图')) {
          return { provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成原图。', actions:[{ type:'generate-figure', backend:'python', filename:'a.svg', code:'print("source-a")' }] }) }
        }
        return { provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'OK', actions:[] }) }
      },
      runGeneratedFigure: async (payload) => {
        window.__runCount += 1
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:path, scriptPath:'D:/mock/a.py', jobDir:'D:/mock', content:svg, executedCode:payload.code }
      },
    }
  }, { svg, path, savedProject, STYLE, OBS })
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })

  const page1 = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page1.setDefaultTimeout(20000)
  await install(page1, { svg:SVG_A, path:'D:/mock/a.svg' })
  await page1.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page1.getByLabel('切换 AI 面板').click()
  await page1.getByRole('button', { name:'参考图' }).click()
  await page1.waitForFunction(() => document.body.innerText.includes('已经观察参考图'))
  await page1.locator('.prompt-box textarea').fill('生成原图')
  await page1.locator('.prompt-box button').click()
  await page1.waitForSelector('.ai-proposal-card')
  await page1.getByRole('button', { name:'确认生成并加载' }).click()
  await page1.waitForFunction(() => window.__runCount === 1)
  await page1.getByRole('button', { name:'视觉质检' }).click()
  await page1.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('8.2 / 10'))
  await page1.getByRole('button', { name:/保存项目/ }).click()
  await page1.waitForFunction(() => Boolean(window.__savedProject))
  const savedProject = await page1.evaluate(() => window.__savedProject)
  await page1.close()

  const page2 = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page2.setDefaultTimeout(20000)
  page2.on('dialog', async (dialog) => dialog.accept())
  await install(page2, { svg:SVG_B, path:'D:/mock/b.svg', savedProject })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page2.getByRole('button', { name:/打开图/ }).click()
  await page2.getByRole('button', { name:/打开项目/ }).click()
  await page2.waitForTimeout(200)
  await page2.getByLabel('切换 AI 面板').click()

  const referenceRestored = (await page2.locator('.reference-mode-control').count()) === 1
  const oldReviewVisible = (await page2.locator('.visual-review-card').count()) > 0
  const oldReviewText = oldReviewVisible ? await page2.locator('.visual-review-card').textContent() : ''
  const body = await page2.locator('body').textContent()
  const result = {
    referenceRestored,
    oldReviewCleared: !oldReviewVisible && !String(oldReviewText).includes('8.2 / 10'),
    oldGenerationCleared: String(body).includes('当前图没有可追溯的 R/Python 生成脚本') || !String(body).includes('按质检一键修正'),
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
