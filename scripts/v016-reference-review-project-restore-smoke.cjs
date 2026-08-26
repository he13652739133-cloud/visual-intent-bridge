const { chromium } = require('playwright')
const fs = require('node:fs')

const GEN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 360"><rect width="600" height="360" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="16" font-weight="700">A</text><circle cx="120" cy="150" r="6" fill="#4477AA"/><circle cx="165" cy="130" r="6" fill="#EE6677"/></svg>`
const STYLE = { palette: ['#4477AA', '#EE6677'], continuousScales: [], fontFamily: 'Arial', fontHierarchy: '面板字母较大加粗，轴文字更小', panelLabelStyle: '左上角，粗体', axisAndTickStyle: '细轴线，小刻度', lineAndPointStyle: '线点克制', gridStyle: '无明显网格', borderAndBackground: '白底，无外边框', spacingAndWhitespace: '紧凑但留白均衡', legendAndColorbarStyle: '图例小而紧凑', emphasisStyle: '用颜色和粗体强调', informationDensity: '中等偏高' }
const OBS = '参考图是紧凑的同图型科研图；统一Arial；面板字母左上；蓝红两色；留白克制；无外边框。'

async function install(page, savedProject = null) {
  await page.addInitScript(({ GEN, STYLE, OBS, savedProject }) => {
    window.__savedProject = savedProject
    window.__inspectCount = 0
    window.__reviewCount = 0
    window.__runCount = 0
    window.__repairRun = false
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/project-figure.svg', content: GEN }),
      openJson: async () => window.__savedProject ? ({ filePath: 'D:/mock/project.vib-project.json', content: window.__savedProject.content || window.__savedProject }) : null,
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/project.vib-project.json' },
      discoverTools: async () => [{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock-ds', configured:true }] }),
      checkPackages: async () => ({}),
      installPackages: async () => ({ code:0, stdout:'', stderr:'' }),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (p) => ({ version:1, ...p }),
      visionStatus: async () => ({ configured:true, provider:'qwen', baseUrl:'mock', model:'qwen3-vl-plus', qwenConfigured:true }),
      openReferenceImage: async () => ({ filePath:'D:/private/reference.png', name:'reference.png' }),
      inspectReferenceImage: async () => {
        window.__inspectCount += 1
        return { provider:'qwen', model:'qwen3-vl-plus', elapsedMs:120, observation: window.__inspectCount === 1 ? OBS : JSON.stringify(STYLE) }
      },
      reviewSvgVision: async () => {
        window.__reviewCount += 1
        return { provider:'qwen', model:'qwen3-vl-plus', elapsedMs:140, observation: window.__repairRun ? '修正版当前图；Arial；蓝红配色；面板字母左上；留白更均衡。' : '当前图是同图型科研图；Arial；蓝红配色；面板字母左上；留白克制。' }
      },
      chatAI: async (payload) => {
        const system = String(payload.messages?.[0]?.content || '')
        const joined = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
        if (system.includes('科研图视觉质检器')) {
          const improved = joined.includes('修正版当前图')
          return { provider:'deepseek', model:'mock-ds', content: JSON.stringify(improved
            ? { score:9.0, confidence:'high', scoreRange:[8.7,9.3], summary:'修正版风格更一致。', strengths:['字体、配色和留白一致'], issues:[], repairBrief:'无需继续修正。' }
            : { score:8.2, confidence:'high', scoreRange:[7.8,8.6], summary:'整体风格一致。', strengths:['字体与配色一致'], issues:[{severity:'low',area:'留白',problem:'略紧。',fix:'增加少量间距。',evidence:'当前图与参考观察均为紧凑留白。'}], repairBrief:'仅需轻微放松留白。' }) }
        }
        if (system.includes('依据视觉质检修改科研绘图源代码')) {
          return { provider:'deepseek', model:'mock-ds', content: JSON.stringify({ reply:'按保存的生成源轻微放松留白。', actions:[{ type:'generate-figure', backend:'python', filename:'project-figure-repaired.svg', code:'print("repair-from-project")' }] }) }
        }
        if (joined.includes('生成项目测试图')) {
          return { provider:'deepseek', model:'mock-ds', content: JSON.stringify({ reply:'生成项目测试图。', actions:[{ type:'generate-figure', backend:'python', filename:'project-figure.svg', code:'print("figure")' }] }) }
        }
        return { provider:'deepseek', model:'mock-ds', content: JSON.stringify({ reply:'OK', actions:[] }) }
      },
      runGeneratedFigure: async (payload) => {
        window.__runCount += 1
        window.__repairRun = String(payload.code || '').includes('repair-from-project')
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:'D:/mock/project-figure.svg', scriptPath:'D:/mock/project.py', jobDir:'D:/mock', content:GEN, executedCode:payload.code }
      },
    }
  }, { GEN, STYLE, OBS, savedProject })
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge)?edge:undefined })
  const page = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page.setDefaultTimeout(20000)
  await install(page)
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name:'参考图' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('已经观察参考图'))
  await page.locator('.reference-mode-control select').selectOption('same-type')

  await page.locator('.prompt-box textarea').fill('生成项目测试图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:'确认生成并加载' }).click()
  await page.waitForFunction(() => window.__runCount === 1)
  await page.getByRole('button', { name:'视觉质检' }).click()
  await page.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('8.2 / 10'))

  await page.getByRole('button', { name:/保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page.evaluate(() => window.__savedProject.content)
  const saved = JSON.parse(savedContent)
  const savedReference = saved.workspace?.reference
  const savedReview = saved.workspace?.visualReview
  const savedGeneration = saved.workspace?.generation
  const workspaceNoAbsoluteReferencePath = Boolean(savedReference && !Object.prototype.hasOwnProperty.call(savedReference, 'filePath') && !JSON.stringify(saved.workspace).includes('D:/private/reference.png'))
  const workspaceNoGeneratedPaths = Boolean(savedGeneration?.code === 'print("figure")' && !Object.prototype.hasOwnProperty.call(savedGeneration, 'outputPath') && !Object.prototype.hasOwnProperty.call(savedGeneration, 'scriptPath') && !Object.prototype.hasOwnProperty.call(savedGeneration, 'dataPath') && !Object.prototype.hasOwnProperty.call(savedGeneration, 'metaPath'))
  const savedWorkspaceOk = Boolean(savedReference?.name === 'reference.png' && savedReference?.observation === OBS && savedReference?.styleCapsule?.fontFamily === 'Arial' && savedReference?.mode === 'same-type' && savedReview?.score === 8.2 && workspaceNoAbsoluteReferencePath && workspaceNoGeneratedPaths)

  await page.close()
  const page2 = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page2.setDefaultTimeout(20000)
  await install(page2, { content:savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page2.getByRole('button', { name:/打开图/ }).click()
  await page2.getByRole('button', { name:/打开项目/ }).click()
  await page2.waitForTimeout(150)
  await page2.getByLabel('切换 AI 面板').click()

  const restoredMode = await page2.locator('.reference-mode-control select').inputValue()
  const referenceControlExists = (await page2.locator('.reference-mode-control').count()) === 1
  const reviewText = await page2.locator('.visual-review-card').textContent()
  await page2.getByRole('button', { name:'查看风格规则' }).click()
  const styleText = await page2.locator('.reference-style-card').textContent()
  const reviewButtonEnabled = !(await page2.getByRole('button', { name:'视觉质检' }).isDisabled())
  const repairButtonEnabled = !(await page2.getByRole('button', { name:'按质检一键修正' }).isDisabled())

  // Re-review must work from cached observation/style capsule without the original image path.
  await page2.getByRole('button', { name:'视觉质检' }).click()
  await page2.waitForFunction(() => window.__reviewCount === 1)
  const rerunReviewWorks = Boolean((await page2.locator('.visual-review-card').textContent())?.includes('8.2 / 10'))

  await page2.getByRole('button', { name:'按质检一键修正' }).click()
  await page2.waitForFunction(() => window.__runCount === 1)
  await page2.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('9.0 / 10'))
  const repairAfterRestoreWorks = Boolean((await page2.locator('.visual-review-card').textContent())?.includes('9.0 / 10'))

  const result = {
    savedWorkspaceOk,
    workspaceNoAbsoluteReferencePath,
    workspaceNoGeneratedPaths,
    referenceControlExists,
    restoredMode,
    restoredReview: Boolean(reviewText?.includes('8.2 / 10')),
    restoredStyleCapsule: Boolean(styleText?.includes('#4477AA') && styleText?.includes('Arial')),
    reviewButtonEnabled,
    repairButtonEnabled,
    rerunReviewWorks,
    repairAfterRestoreWorks,
  }
  result.passed = Object.values(result).every(Boolean) && restoredMode === 'same-type'
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
