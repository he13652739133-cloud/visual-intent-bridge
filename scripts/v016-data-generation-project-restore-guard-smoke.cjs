const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 320"><rect width="520" height="320" fill="#fff"/><text x="24" y="30" font-family="Arial">Data figure</text><circle id="vib-main-series" cx="120" cy="150" r="7" fill="#4477AA"/></svg>`
const STYLE = { palette:['#4477AA','#EE6677'], continuousScales:[], fontFamily:'Arial', fontHierarchy:'清晰', panelLabelStyle:'左上', axisAndTickStyle:'细', lineAndPointStyle:'克制', gridStyle:'无', borderAndBackground:'白底', spacingAndWhitespace:'均衡', legendAndColorbarStyle:'紧凑', emphasisStyle:'颜色', informationDensity:'中等' }
const DATA = { filePath:'D:/private/reconnected.csv', name:'reconnected.csv', format:'csv', columns:['x','y'], stats:[{name:'x',type:'number',missing:0,distinct:2},{name:'y',type:'number',missing:0,distinct:2}], rowCount:2, sampled:false, rows:[[1,2],[2,3]] }
const LINEAGE = { schema:'vib-data-lineage/v0.1', bindings:[{ id:'main-series', scope:'series', label:'主系列', columns:['x','y'], sourceIds:['vib-main-series'], encodings:{x:'x',y:'y'} }] }

async function install(page, savedProject = null) {
  await page.addInitScript(({ SVG, STYLE, DATA, LINEAGE, savedProject }) => {
    window.__savedProject = savedProject
    window.__runs = []
    window.__lineageReads = []
    window.__repairRun = false
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/data-project.svg', content:SVG }),
      openJson: async () => window.__savedProject ? ({ filePath:'D:/mock/data-project.vib-project.json', content:window.__savedProject.content || window.__savedProject }) : null,
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/data-project.vib-project.json' },
      discoverTools: async () => [{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (p) => p,
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (p) => ({ version:1, ...p }),
      visionStatus: async () => ({ configured:true, provider:'qwen', baseUrl:'mock', model:'qwen3-vl-plus', qwenConfigured:true }),
      openReferenceImage: async () => ({ filePath:'D:/private/ref.png', name:'ref.png' }),
      inspectReferenceImage: async () => ({ provider:'qwen', model:'qwen3-vl-plus', elapsedMs:50, observation:JSON.stringify(STYLE) }),
      reviewSvgVision: async () => ({ provider:'qwen', model:'qwen3-vl-plus', elapsedMs:50, observation:window.__repairRun ? '修正版视觉。' : '原图视觉。' }),
      openDataTable: async () => DATA,
      readDataTablePath: async (path) => ({ ...DATA, filePath:path, name:path.split(/[\\/]/).pop() || 'data.csv' }),
      readDataLineageView: async (payload) => { window.__lineageReads.push(payload); return { filePath:payload.filePath, columns:payload.columns, rows:[[1,2],[2,3]], matchedRowCount:2, scannedRowCount:2, sampled:false, unsupportedFilters:[] } },
      chatAI: async (payload) => {
        const system = String(payload.messages?.[0]?.content || '')
        const joined = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
        if (system.includes('科研图视觉质检器')) {
          const improved = joined.includes('修正版视觉')
          return { provider:'deepseek', model:'mock', content:JSON.stringify(improved
            ? { score:9.0, confidence:'high', scoreRange:[8.7,9.3], summary:'修正版通过。', strengths:['一致'], issues:[], repairBrief:'无需继续修。' }
            : { score:8.0, confidence:'high', scoreRange:[7.7,8.3], summary:'可改进。', strengths:['结构正确'], issues:[{severity:'low',area:'留白',problem:'略紧',fix:'放松',evidence:'观察'}], repairBrief:'放松留白。' }) }
        }
        if (system.includes('依据视觉质检修改科研绘图源代码')) {
          return { provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'修正。', actions:[{ type:'generate-figure', backend:'python', filename:'data-project-repaired.svg', code:'import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf=pd.read_csv(os.environ["VIB_DATA_PATH"])\nfig,ax=plt.subplots()\nax.scatter(df["x"],df["y"])\nfig.savefig(os.environ["VIB_OUTPUT_PATH"],format="svg")\nprint("repair")' }] }) }
        }
        if (joined.includes('用当前数据生成一张散点图')) {
          return { provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成。', actions:[{ type:'generate-figure', backend:'python', filename:'data-project.svg', code:'import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf=pd.read_csv(os.environ["VIB_DATA_PATH"])\nfig,ax=plt.subplots()\nax.scatter(df["x"],df["y"])\nfig.savefig(os.environ["VIB_OUTPUT_PATH"],format="svg")\nprint("initial")', dataLineage:LINEAGE }] }) }
        }
        return { provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'OK', actions:[] }) }
      },
      runGeneratedFigure: async (payload) => {
        window.__runs.push(payload)
        window.__repairRun = String(payload.code || '').includes('repair')
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:'D:/mock/data-project.svg', scriptPath:'D:/mock/data-project.py', jobDir:'D:/mock', content:SVG, executedCode:payload.code, dataPath:payload.dataPath ? 'D:/mock/job/source-data.csv' : undefined, dataLineage:payload.dataLineage }
      },
    }
  }, { SVG, STYLE, DATA, LINEAGE, savedProject })
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })

  const page1 = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page1.setDefaultTimeout(20000)
  await install(page1)
  await page1.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page1.getByLabel('切换 AI 面板').click()
  await page1.getByRole('button', { name:'参考图' }).click()
  await page1.waitForFunction(() => document.body.innerText.includes('已经观察参考图'))
  await page1.getByRole('button', { name:'数据' }).click()
  await page1.locator('.prompt-box textarea').fill('用当前数据生成一张散点图')
  await page1.locator('.prompt-send').click()
  await page1.waitForFunction(() => window.__runs.length === 1)
  await page1.getByRole('button', { name:'视觉质检' }).click()
  await page1.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('8.0 / 10'))
  await page1.getByRole('button', { name:/保存项目/ }).click()
  await page1.waitForFunction(() => Boolean(window.__savedProject))
  const savedContent = await page1.evaluate(() => window.__savedProject.content)
  const saved = JSON.parse(savedContent)
  const workspaceText = JSON.stringify(saved.workspace || {})
  const generationSanitized = saved.workspace?.generation?.code?.includes('VIB_DATA_PATH') && !workspaceText.includes('D:/private/reconnected.csv') && !workspaceText.includes('source-data.csv')
  const lineagePersisted = saved.workspace?.generation?.dataLineage?.bindings?.[0]?.sourceIds?.[0] === 'vib-main-series'
  const figureSpecPersisted = saved.workspace?.generation?.figureSpec?.version === 'vib-figure-spec/v0.1'
    && saved.workspace?.generation?.figureSpec?.source === 'current-data'
    && saved.workspace?.generation?.figureSpec?.titlePolicy === 'forbid'
  await page1.close()

  const page2 = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page2.setDefaultTimeout(20000)
  await install(page2, { content:savedContent })
  await page2.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page2.getByRole('button', { name:/打开图/ }).click()
  await page2.getByRole('button', { name:/打开项目/ }).click()
  await page2.waitForTimeout(150)
  await page2.getByLabel('切换 AI 面板').click()

  const repair = page2.getByRole('button', { name:'按质检一键修正' })
  const disabledBeforeReconnect = await repair.isDisabled()
  const reconnectNotice = Boolean((await page2.locator('.visual-review-card').textContent())?.includes('请先重新关联数据工作副本'))
  const runsBeforeReconnect = await page2.evaluate(() => window.__runs.length)

  await page2.getByRole('button', { name:'数据' }).click()
  const enabledAfterReconnect = !(await repair.isDisabled())
  const circle = page2.locator('#vib-main-series')
  const circleBox = await circle.boundingBox()
  if (!circleBox) throw new Error('missing restored lineage circle')
  await page2.mouse.click(circleBox.x + circleBox.width / 2, circleBox.y + circleBox.height / 2)
  await page2.waitForFunction(() => document.querySelector('.data-lineage-card')?.textContent?.includes('主系列'))
  await page2.mouse.click(circleBox.x + circleBox.width / 2, circleBox.y + circleBox.height / 2, { button:'right' })
  await page2.waitForSelector('.canvas-context-menu')
  await page2.getByRole('button', { name:'查看关联数据' }).click()
  await page2.waitForFunction(() => window.__lineageReads.length === 1)
  const focusedAfterReconnect = Boolean((await page2.locator('.data-lineage-card').textContent())?.includes('匹配 2 行'))
  await repair.click()
  await page2.waitForFunction(() => window.__runs.length === 1)
  await page2.waitForFunction(() => document.querySelector('.visual-review-card')?.textContent?.includes('9.0 / 10'))
  const repairAfterReconnectWorks = Boolean((await page2.locator('.visual-review-card').textContent())?.includes('9.0 / 10'))
  const runPayload = await page2.evaluate(() => window.__runs[0])
  const repairedLineagePreserved = runPayload?.dataLineage?.bindings?.[0]?.sourceIds?.[0] === 'vib-main-series'
  const repairedFigureSpecPreserved = runPayload?.figureSpec?.version === 'vib-figure-spec/v0.1'
    && runPayload?.figureSpec?.source === 'current-data'
    && runPayload?.figureSpec?.titlePolicy === 'forbid'
  const repairedCircle = page2.locator('#vib-main-series')
  const repairedBox = await repairedCircle.boundingBox()
  if (!repairedBox) throw new Error('missing repaired lineage circle')
  await page2.mouse.click(repairedBox.x + repairedBox.width / 2, repairedBox.y + repairedBox.height / 2)
  await page2.keyboard.press('ArrowRight')
  await page2.waitForTimeout(350)
  const editDataDisabledAfterManualEdit = await page2.getByRole('button', { name:'编辑数据' }).isDisabled()
  const lineageStillVisibleAfterManualEdit = Boolean((await page2.locator('.data-lineage-card').textContent())?.includes('主系列'))

  const result = {
    generationSanitized,
    lineagePersisted,
    figureSpecPersisted,
    disabledBeforeReconnect,
    reconnectNotice,
    noRunBeforeReconnect: runsBeforeReconnect === 0,
    enabledAfterReconnect,
    focusedAfterReconnect,
    repairAfterReconnectWorks,
    repairUsesReconnectedData: runPayload?.dataPath === 'D:/private/reconnected.csv',
    repairedLineagePreserved,
    repairedFigureSpecPreserved,
    editDataDisabledAfterManualEdit,
    lineageStillVisibleAfterManualEdit,
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
