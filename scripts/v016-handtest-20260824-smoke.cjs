const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
  <rect width="600" height="400" fill="#fff"/>
  <defs><clipPath id="plotclip"><rect x="80" y="60" width="440" height="260"/></clipPath></defs>
  <g clip-path="url(#plotclip)">
    <path d="M120 240 L240 180 L360 130 L480 90" fill="none" stroke="#990000" stroke-width="3"/>
    <circle cx="120" cy="240" r="6" fill="#990000"/>
    <circle cx="240" cy="180" r="6" fill="#990000"/>
    <circle cx="360" cy="130" r="6" fill="#990000"/>
    <circle cx="480" cy="90" r="6" fill="#990000"/>
  </g>
  <text id="title" x="210" y="35" font-family="Arial" font-size="20">Original title</text>
</svg>`
const GENERATED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="30" y="40">REAL GENERATED</text></svg>`

async function clickCenter(page, locator, modifiers = []) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('missing target box')
  for (const key of modifiers) await page.keyboard.down(key)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  for (const key of [...modifiers].reverse()) await page.keyboard.up(key)
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 } })
  page.setDefaultTimeout(15000)
  await page.addInitScript(({ SVG, GENERATED }) => {
    window.__generationRuns = []
    window.__analysisRuns = []
    window.__chatCalls = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/handtest.svg', content: SVG }),
      openDataTable: async () => ({ filePath: 'D:/mock/data.csv', name: 'data.csv', format: 'csv', columns: ['x','y'], stats: [{name:'x',type:'number',missing:0,distinct:3},{name:'y',type:'number',missing:0,distinct:3}], rowCount:3, sampled:false, rows:[[1,2],[2,4],[3,6]] }),
      readDataTablePath: async (filePath) => ({ filePath, name:'data.csv', format:'csv', columns:['x','y'], stats:[], rowCount:3, sampled:false, rows:[[1,2],[2,4],[3,6]] }),
      discoverTools: async () => [{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }),
      writePreferences: async (payload) => payload,
      listConversations: async () => ({ version:1, activeId:'default', conversations:[{id:'default',title:'当前对话',messageCount:0}] }),
      readConversation: async () => ({ version:1, id:'default', title:'当前对话', messages:[] }),
      writeConversation: async (payload) => ({ version:1, ...payload }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
      chatAI: async (payload) => {
        window.__chatCalls.push(payload)
        const user = [...(payload.messages || [])].reverse().find((m) => m.role === 'user' && !String(m.content || '').startsWith('\n\n当前工作上下文'))
        const text = String(user?.content || '')
        if (text.includes('描述统计')) return { provider:'deepseek', model:'mock', content: JSON.stringify({ reply:'执行描述统计。', actions:[{ type:'run-analysis', backend:'python', analysisKind:'descriptive', title:'Summary', code:'write outputs' }] }) }
        if (text.includes('刚才已经完成的真实分析结果')) return { provider:'deepseek', model:'mock', content: JSON.stringify({ reply:'图已经生成并加载到右侧画布。\nSVG：D:\\FAKE\\never-existed.svg\n脚本：D:\\FAKE\\never-existed.py', actions:[{ type:'generate-figure', backend:'python', filename:'real.svg', code:'read VIB_ANALYSIS_CSV and draw' }] }) }
        return { provider:'deepseek', model:'mock', content: JSON.stringify({ reply:'OK', actions:[] }) }
      },
      runAnalysis: async (payload) => {
        window.__analysisRuns.push(payload)
        return { code:0, stdout:'', stderr:'', backend:'python', inputPath:'D:/mock/analysis/source-data.csv', scriptPath:'D:/mock/analysis/analysis.py', jobDir:'D:/mock/analysis', metaPath:'D:/mock/analysis/analysis-meta.json', artifacts:[{ name:'analysis-table.csv', path:'D:/mock/analysis/analysis-table.csv', extension:'.csv', size:30, preview:'metric,value\nmean,4\n' }] }
      },
      runGeneratedFigure: async (payload) => {
        window.__generationRuns.push(payload)
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:'D:/mock/REAL/real.svg', scriptPath:'D:/mock/REAL/figure.py', jobDir:'D:/mock/REAL', content:GENERATED, executedCode:payload.code, metaPath:'D:/mock/REAL/figure-meta.json', analysisDir:'D:/mock/REAL/analysis' }
      },
    }
  }, { SVG, GENERATED })

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForSelector('[data-vib-object]')

  // A marker sitting on a line must win hit-testing. Split-series uses the same
  // resolver, so this directly covers the user's point-first complaint.
  const firstPoint = page.locator('[data-vib-object] circle').first()
  await clickCenter(page, firstPoint)
  await page.getByLabel('切换属性面板').click()
  const split = page.getByRole('button', { name:'拆系列' })
  if (!(await split.isDisabled())) await split.click()
  const debugBox = await firstPoint.boundingBox()
  const hitDebug = debugBox ? await page.evaluate(({ x, y }) => document.elementsFromPoint(x, y).slice(0, 12).map((el) => ({ tag: el.tagName, cls: el.getAttribute('class'), object: el.closest('[data-vib-object]')?.getAttribute('data-vib-object'), role: el.closest('[data-vib-object]')?.getAttribute('data-vib-role'), hit: el.closest('[data-vib-hit-target]')?.getAttribute('data-vib-hit-target'), handle: el.closest('.resize-handle')?.getAttribute('data-handle') })), { x: debugBox.x + debugBox.width / 2, y: debugBox.y + debugBox.height / 2 }) : []
  await clickCenter(page, firstPoint)
  const selectedPointCount = await page.locator('[data-vib-object][data-selected="true"] circle').count()
  const selectedPathCount = await page.locator('[data-vib-object][data-selected="true"] path').count()

  // Shift click adds, shift click the same object again removes it.
  const secondPoint = page.locator('[data-vib-object] circle').nth(1)
  await clickCenter(page, secondPoint, ['Shift'])
  const selectedAfterAdd = await page.locator('[data-vib-object][data-selected="true"]').count()
  await clickCenter(page, secondPoint, ['Shift'])
  const selectedAfterToggleOff = await page.locator('[data-vib-object][data-selected="true"]').count()

  // Emptying live text and Undo must restore the complete original text.
  const title = page.locator('[data-vib-object]').filter({ has: page.locator('text#title') }).first()
  const titleBox = await title.boundingBox()
  if (!titleBox) throw new Error('title missing')
  await page.mouse.dblclick(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2)
  const editor = page.getByLabel('编辑文字内容')
  await editor.fill('')
  await editor.press('Enter')
  await page.waitForFunction(() => document.querySelector('text#title')?.textContent === '')
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => document.querySelector('text#title')?.textContent === 'Original title')
  const undoRestoredText = await page.locator('text#title').textContent()

  // Move a clipped point outside the white SVG page; a floating preview must keep it visible.
  await clickCenter(page, firstPoint)
  const pointBox = await firstPoint.boundingBox()
  if (!pointBox) throw new Error('point missing before drag')
  await page.mouse.move(pointBox.x + pointBox.width / 2, pointBox.y + pointBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(pointBox.x + pointBox.width / 2, pointBox.y - 300, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  const floatingPreviewCount = await page.locator('[data-vib-floating-owner]').count()

  // Real analysis -> one click on 据此出图 -> real generation. No prompt refill / second click.
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name:'数据' }).click()
  await page.locator('.prompt-box textarea').fill('对这个数据做描述统计。')
  await page.locator('.prompt-send').click()
  await page.waitForFunction(() => document.body.innerText.includes('分析完成'))
  const resultButton = page.getByRole('button', { name:'据此出图' })
  await resultButton.click()
  await page.waitForFunction(() => window.__generationRuns.length === 1)
  await page.waitForFunction(() => document.querySelector('.svg-stage')?.textContent?.includes('REAL GENERATED'))
  const promptAfterClick = await page.locator('.prompt-box textarea').inputValue()
  const latestAssistant = await page.locator('.message.assistant').last().textContent()
  const counters = await page.evaluate(() => ({ analyses:window.__analysisRuns.length, generations:window.__generationRuns.length }))

  const result = {
    hitDebug,
    selectedPointCount,
    selectedPathCount,
    selectedAfterAdd,
    selectedAfterToggleOff,
    pointWinsAfterSplit: selectedPointCount === 1 && selectedPathCount === 0,
    shiftAdds: selectedAfterAdd === 2,
    shiftRepeatTogglesOff: selectedAfterToggleOff === 1,
    undoRestoresFullText: undoRestoredText === 'Original title',
    outsideClipHasFloatingPreview: floatingPreviewCount >= 1,
    oneClickAnalysisToFigure: counters.analyses === 1 && counters.generations === 1,
    resultButtonDoesNotRefillPrompt: promptAfterClick === '',
    fakePathSuppressed: !String(latestAssistant || '').includes('D:\\FAKE') && String(latestAssistant || '').includes('D:/mock/REAL/real.svg'),
  }
  result.passed = result.pointWinsAfterSplit && result.shiftAdds && result.shiftRepeatTogglesOff && result.undoRestoresFullText && result.outsideClipHasFloatingPreview && result.oneClickAnalysisToFigure && result.resultButtonDoesNotRefillPrompt && result.fakePathSuppressed
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
