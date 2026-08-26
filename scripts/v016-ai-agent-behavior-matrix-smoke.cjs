const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
  <rect width="600" height="400" style="fill:#ffffff"/>
  <circle cx="180" cy="190" r="12" style="fill:#4C72B0;stroke:#333333;stroke-width:1"/>
  <text x="70" y="55" style="font-size:20px;font-family:Arial;fill:#222222">Agent Matrix</text>
</svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  page.setDefaultTimeout(10000)

  await page.addInitScript(({ SVG }) => {
    window.__calls = { open: 0, openProject: 0, applyTemplate: 0, data: 0, transform: 0, analysis: 0, reference: 0, inspect: 0, review: 0, export: 0, save: 0, run: 0, chat: 0 }
    window.__lastRunDataPath = ''
    window.__chatPayloads = []
    window.__savedSvg = ''
    window.__savedProject = null
    window.__conversation = { id: 'chat-1', title: 'Agent Matrix', folder: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }
    const styleCapsule = JSON.stringify({
      palette: ['#4C72B0', '#DD8452'], continuousScales: [], fontFamily: 'Arial', fontHierarchy: '10-14pt', panelLabelStyle: '',
      axisAndTickStyle: 'clean', lineAndPointStyle: 'moderate', gridStyle: 'light', borderAndBackground: 'white', spacingAndWhitespace: 'balanced',
      legendAndColorbarStyle: 'compact', emphasisStyle: 'restrained', informationDensity: 'medium'
    })
    window.vib = {
      openSvg: async () => { window.__calls.open += 1; return { filePath: 'D:/mock/agent.svg', content: SVG } },
      readSvgPath: async (filePath) => ({ filePath, content: SVG }),
      openDataTable: async () => { window.__calls.data += 1; return { filePath: 'D:/mock/data.csv', name: 'data.csv', columns: ['x', 'y'], rows: [[1, 2], [2, 4]], rowCount: 2, sampled: false, stats: [{ name: 'x', type: 'number', missing: 0 }, { name: 'y', type: 'number', missing: 0 }] } },
      readDataTablePath: async (filePath) => ({ filePath, name: String(filePath).split('/').pop() || 'data.csv', columns: ['x', 'y'], rows: [[1, 2], [2, 4]], rowCount: 2, sampled: false, stats: [{ name: 'x', type: 'number', missing: 0 }, { name: 'y', type: 'number', missing: 0 }] }),
      openReferenceImage: async () => { window.__calls.reference += 1; return { filePath: 'D:/mock/ref.svg', name: 'ref.svg' } },
      inspectReferenceImage: async (payload) => { window.__calls.inspect += 1; return { observation: payload.taskKind === 'style' ? styleCapsule : '单面板科研图，蓝色点，白底，Arial。', provider: 'qwen', model: 'mock-vision', elapsedMs: 10, route: { strategy: 'single' } } },
      reviewSvgVision: async () => { window.__calls.review += 1; return { observation: '当前图为单面板蓝色点图，白底。', provider: 'qwen', model: 'mock-vision', elapsedMs: 10 } },
      visionStatus: async () => ({ configured: true, provider: 'qwen', baseUrl: 'mock', model: 'mock-vision' }),
      discoverTools: async () => [{ name: 'python', available: true, path: 'python', version: '3.12' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => ({ version: 1, rules: payload.rules || [] }),
      listConversations: async () => ({ version: 2, activeId: 'chat-1', conversations: [{ id: 'chat-1', title: 'Agent Matrix', folder: '', createdAt: window.__conversation.createdAt, updatedAt: window.__conversation.updatedAt, messageCount: window.__conversation.messages.length }] }),
      readConversation: async () => ({ version: 2, ...JSON.parse(JSON.stringify(window.__conversation)) }),
      writeConversation: async (payload) => { window.__conversation = { ...window.__conversation, ...JSON.parse(JSON.stringify(payload)) }; return { version: 2, ...window.__conversation } },
      saveSvg: async (payload) => { window.__calls.export += 1; window.__savedSvg = payload.content; return 'D:/mock/export.svg' },
      saveJson: async (payload) => { window.__calls.save += 1; window.__savedProject = payload; return `D:/mock/${payload.defaultPath}` },
      openJson: async (payload = {}) => {
        if (String(payload.title || '').includes('版式模板')) window.__calls.applyTemplate += 1
        else window.__calls.openProject += 1
        return null
      },
      runDataTransform: async (payload) => { window.__calls.transform += 1; if (String(payload.code || '').includes('FAIL_ONCE')) throw new Error('NameError: simulated transform failure'); return { code: 0, stdout: 'ok', stderr: '', backend: payload.backend, inputPath: 'D:/mock/input-copy.csv', outputPath: 'D:/mock/cleaned-data.csv', scriptPath: 'D:/mock/transform.py', jobDir: 'D:/mock/transform-job', metaPath: 'D:/mock/data-transform-meta.json', preview: { filePath: 'D:/mock/cleaned-data.csv', name: 'cleaned-data.csv', columns: ['x', 'y'], rows: [[1, 2], [2, 4]], rowCount: 2, sampled: false, stats: [{ name: 'x', type: 'number', missing: 0 }, { name: 'y', type: 'number', missing: 0 }] } } },
      runGeneratedFigure: async (payload) => { window.__calls.run += 1; window.__lastRunDataPath = payload.dataPath || ''; return { code: 0, stdout: 'ok', stderr: '', outputPath: `D:/mock/${payload.filename || 'generated.svg'}`, scriptPath: 'D:/mock/figure.py', content: SVG, executedCode: payload.code, dataPath: payload.dataPath } },
      runAnalysis: async (payload) => { window.__calls.analysis += 1; if (payload.backend === 'stata') throw new Error('本机未发现 Stata'); return { code: 0, stdout: 'ok', stderr: '', backend: payload.backend, inputPath: payload.dataPath, scriptPath: 'D:/mock/analysis.py', jobDir: 'D:/mock/analysis-job', metaPath: 'D:/mock/analysis-meta.json', artifacts: [{ name: 'analysis-table.csv', path: 'D:/mock/analysis-table.csv', extension: '.csv', size: 32, preview: 'term,coef,se\nx,0.42,0.10\n' }] } },
      chatAI: async (payload) => {
        window.__calls.chat += 1
        window.__chatPayloads.push(JSON.parse(JSON.stringify(payload)))
        const system = String(payload.messages?.[0]?.content || '')
        if (system.includes('科研图视觉质检器')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ score: 8.2, confidence: 'high', scoreRange: [7.8, 8.6], summary: '整体风格一致。', strengths: ['白底清晰'], issues: [], repairBrief: '无需修正' }) }
        if (system.includes('修复全量数据变换代码')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '已根据真实报错修复数据脚本。', actions: [{ type: 'transform-data', backend: 'python', filename: 'cleaned-data.csv', outputFormat: 'csv', code: "import os\nopen(os.environ['VIB_OUTPUT_DATA_PATH'],'w').write('x,y\\n1,2\\n2,4\\n')" }] }) }
        if (system.includes('修复科研统计分析代码')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: 'Stata 不可用，保持固定效应口径并切换到 Python。', actions: [{ type: 'run-analysis', backend: 'python', analysisKind: 'fixed-effects', title: '固定效应回归', code: "import os\nopen(os.environ['VIB_OUTPUT_CSV'],'w').write('term,coef,se\\nx,0.42,0.10\\n')" }] }) }
        if (system.includes('上一轮只说')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '当前版本不能独立跑回归并产出结果表；可以在后续 Analysis Workspace 中通过本机 R/Python 执行。', actions: [] }) }
        const users = (payload.messages || []).filter((m) => m.role === 'user')
        const lastUser = String(users.at(-2)?.content || users.at(-1)?.content || '')
        if (lastUser.includes('你好')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '你好，有什么图或数据任务要处理？', actions: [] }) }
        if (lastUser.includes('什么是森林图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '森林图常用于展示多个效应量及其置信区间。', actions: [] }) }
        if (lastUser.includes('打开一张图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我来打开本地 SVG。', actions: [{ type: 'open-svg' }] }) }
        if (lastUser.includes('打开我之前的项目')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我来打开以前保存的项目。', actions: [{ type: 'open-project' }] }) }
        if (lastUser.includes('套用这个版式模板')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我来选择并套用版式模板。', actions: [{ type: 'apply-template' }] }) }
        if (lastUser.includes('挂个数据')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我来挂载数据。', actions: [{ type: 'attach-data' }] }) }
        if (lastUser.includes('把 x 字段清洗成整数并另存一份')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我会处理完整数据并生成新的工作副本。', actions: [{ type: 'transform-data', backend: 'python', filename: 'cleaned-data.csv', outputFormat: 'csv', code: "import os\nimport pandas as pd\ndf=pd.read_csv(os.environ['VIB_DATA_PATH'])\ndf['x']=pd.to_numeric(df['x'])\ndf.to_csv(os.environ['VIB_OUTPUT_DATA_PATH'], index=False)" }] }) }
        if (lastUser.includes('先清洗 x，再按 x y 画图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '先清洗完整数据，再用清洗结果出图。', actions: [{ type: 'transform-data', backend: 'python', filename: 'cleaned-data.csv', outputFormat: 'csv', code: "import os\nimport pandas as pd\ndf=pd.read_csv(os.environ['VIB_DATA_PATH'])\ndf.to_csv(os.environ['VIB_OUTPUT_DATA_PATH'], index=False)" }, { type: 'generate-figure', backend: 'python', filename: 'cleaned-plot.svg', code: "import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf=pd.read_csv(os.environ['VIB_DATA_PATH'])\nplt.plot(df['x'],df['y'])\nplt.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')" }] }) }
        if (lastUser.includes('去重并故意先报错')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我会对完整数据去重并保存新副本。', actions: [{ type: 'transform-data', backend: 'python', filename: 'cleaned-data.csv', outputFormat: 'csv', code: 'FAIL_ONCE' }] }) }
        if (lastUser.includes('加个参考图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我来添加参考图。', actions: [{ type: 'attach-reference' }] }) }
        if (lastUser.includes('质检当前图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我来按参考图质检当前图。', actions: [{ type: 'visual-review' }] }) }
        if (lastUser.includes('生成一个甘特图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我用预设数据生成甘特图。', actions: [{ type: 'generate-figure', backend: 'python', filename: 'gantt.svg', code: "import os\nopen(os.environ['VIB_OUTPUT_PATH'],'w').write('<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>')" }] }) }
        if (lastUser.includes('把这个点改成红色')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '把当前点改成红色。', actions: [{ type: 'style', patch: { fill: '#ff0000', stroke: '#ff0000' } }] }) }
        if (lastUser.includes('撤销刚才那个') || lastUser.includes('撤销删除')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '撤销刚才修改。', actions: [{ type: 'undo' }] }) }
        if (lastUser.includes('重做刚才那个')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '重做刚才修改。', actions: [{ type: 'redo' }] }) }
        if (lastUser.includes('删除这个')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '隐藏当前对象，保留可撤销性。', actions: [{ type: 'hide' }] }) }
        if (lastUser.includes('复制这个点')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '复制当前点作为独立用户对象。', actions: [{ type: 'duplicate' }] }) }
        if (lastUser.includes('把这段文字改成新标题')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '把当前文字改成新标题。', actions: [{ type: 'set-text', text: '新标题' }] }) }
        if (lastUser.includes('导出当前图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '导出当前编辑图。', actions: [{ type: 'export-svg' }] }) }
        if (lastUser.includes('保存这个项目')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '保存当前项目。', actions: [{ type: 'save-project' }] }) }
        if (lastUser.includes('准备一个文字标注方案')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '准备插入一个文字标注。', actions: [{ type: 'add-text', text: '待确认标注' }] }) }
        if (lastUser.includes('做个描述统计')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我用当前完整数据做描述统计。', actions: [{ type: 'run-analysis', backend: 'python', analysisKind: 'descriptive', title: '描述统计', code: "import os\nopen(os.environ['VIB_OUTPUT_CSV'],'w').write('variable,mean\\nx,1.5\\n')" }] }) }
        if (lastUser.includes('帮我跑固定效应回归')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我按当前口径用 Stata 跑固定效应回归。', actions: [{ type: 'run-analysis', backend: 'stata', analysisKind: 'fixed-effects', title: '固定效应回归', code: 'display 1' }] }) }
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '收到。', actions: [] }) }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  if (!(await page.locator('.ai-panel').isVisible())) await page.getByLabel('切换 AI 面板').click()
  const send = async (text, waitText) => {
    const input = page.locator('.prompt-box textarea')
    await input.fill(text)
    await page.waitForFunction(() => !document.querySelector('.prompt-send')?.disabled)
    await page.locator('.prompt-send').click()
    if (waitText) await page.waitForFunction((needle) => document.body.innerText.includes(needle), waitText)
    else await page.waitForTimeout(100)
  }

  const cases = []
  const snapshot = async (name, check) => {
    const value = await check()
    cases.push({ name, passed: Boolean(value), detail: value })
  }

  await send('你好', '有什么图或数据任务')
  await snapshot('casual-chat-no-tool', async () => (await page.locator('.ai-proposal-card').count()) === 0 && (await page.evaluate(() => window.__calls.run)) === 0)

  await send('什么是森林图', '效应量及其置信区间')
  await snapshot('knowledge-answer-no-tool', async () => (await page.locator('.ai-proposal-card').count()) === 0)

  await send('帮我打开一张图')
  await page.waitForFunction(() => window.__calls.open === 1)
  await snapshot('open-svg-tool', async () => (await page.evaluate(() => window.__calls.open)) === 1 && /agent\.svg/.test(await page.locator('.canvas-head').textContent()))

  await send('打开我之前的项目')
  await page.waitForFunction(() => window.__calls.openProject === 1)
  await snapshot('open-project-tool', async () => (await page.evaluate(() => window.__calls.openProject)) === 1)

  await send('套用这个版式模板')
  await page.waitForFunction(() => window.__calls.applyTemplate === 1)
  await snapshot('apply-template-tool', async () => (await page.evaluate(() => window.__calls.applyTemplate)) === 1)

  await send('挂个数据')
  await page.waitForFunction(() => window.__calls.data === 1)
  await page.waitForSelector('.data-preview-summary')
  await snapshot('attach-data-tool', async () => (await page.evaluate(() => window.__calls.data)) === 1 && (await page.locator('.data-preview-summary').count()) === 1)

  const transformsBefore = await page.evaluate(() => window.__calls.transform)
  await send('把 x 字段清洗成整数并另存一份')
  await page.waitForFunction((before) => window.__calls.transform === before + 1, transformsBefore)
  await snapshot('transform-data-auto-run', async () => {
    const text = await page.locator('.message.assistant').last().textContent()
    return (await page.evaluate(() => window.__calls.transform)) === transformsBefore + 1 && /数据处理完成/.test(text || '') && /cleaned-data\.csv/.test(text || '') && (await page.locator('.ai-proposal-card').count()) === 0
  })

  const transformChainBefore = await page.evaluate(() => ({ transform: window.__calls.transform, run: window.__calls.run }))
  await send('先清洗 x，再按 x y 画图')
  await page.waitForFunction((before) => window.__calls.transform === before.transform + 1 && window.__calls.run === before.run + 1, transformChainBefore)
  await snapshot('transform-then-generate-uses-new-data', async () => (await page.evaluate(() => window.__lastRunDataPath)) === 'D:/mock/cleaned-data.csv')

  const repairTransformBefore = await page.evaluate(() => ({ transform: window.__calls.transform, chat: window.__calls.chat }))
  await send('去重并故意先报错')
  await page.waitForFunction((before) => window.__calls.transform === before.transform + 2 && window.__calls.chat >= before.chat + 2, repairTransformBefore)
  await snapshot('transform-repair-from-real-error', async () => {
    const text = await page.locator('.message.assistant').last().textContent()
    return /数据处理完成/.test(text || '') && (await page.evaluate(() => window.__calls.transform)) === repairTransformBefore.transform + 2
  })

  await send('加个参考图')
  await page.waitForFunction(() => window.__calls.reference === 1 && window.__calls.inspect === 2)
  await snapshot('attach-reference-tool', async () => (await page.evaluate(() => window.__calls.reference)) === 1 && (await page.evaluate(() => window.__calls.inspect)) === 2)

  await send('质检当前图')
  await page.waitForFunction(() => window.__calls.review === 1)
  await page.waitForSelector('.visual-review-card')
  await snapshot('visual-review-tool', async () => (await page.evaluate(() => window.__calls.review)) === 1 && (await page.locator('.visual-review-card').count()) === 1)

  const runsBefore = await page.evaluate(() => window.__calls.run)
  await send('生成一个甘特图，数据预设')
  await page.waitForFunction((before) => window.__calls.run === before + 1, runsBefore)
  await snapshot('explicit-generation-auto-run', async () => (await page.evaluate(() => window.__calls.run)) === runsBefore + 1 && (await page.locator('.ai-proposal-card').count()) === 0)

  const circle = page.locator('[data-vib-object]').filter({ has: page.locator('circle') }).first()
  const box = await circle.boundingBox()
  if (!box) throw new Error('circle missing')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await send('把这个点改成红色')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：把当前点改成红色'))
  await snapshot('canvas-edit-auto-run', async () => {
    const fill = await circle.locator('circle').evaluate((node) => getComputedStyle(node).fill)
    return /255,\s*0,\s*0/.test(fill) && (await page.locator('.ai-proposal-card').count()) === 0
  })

  await send('撤销刚才那个')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：撤销刚才修改'))
  await snapshot('undo-auto-run', async () => {
    const fill = await circle.locator('circle').evaluate((node) => getComputedStyle(node).fill)
    return /76,\s*114,\s*176/.test(fill)
  })

  await send('重做刚才那个')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：重做刚才修改'))
  await snapshot('redo-auto-run', async () => {
    const fill = await circle.locator('circle').evaluate((node) => getComputedStyle(node).fill)
    return /255,\s*0,\s*0/.test(fill)
  })

  await send('删除这个')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：隐藏当前对象'))
  await snapshot('delete-is-safe-hide', async () => (await circle.evaluate((node) => getComputedStyle(node).display)) === 'none')

  await send('撤销删除')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：撤销刚才修改'))
  await snapshot('undo-delete-restores', async () => (await circle.evaluate((node) => getComputedStyle(node).display)) !== 'none')

  const objectsBeforeAiDuplicate = await page.locator('[data-vib-object]').count()
  await send('复制这个点')
  await page.waitForFunction((before) => document.querySelectorAll('[data-vib-object]').length === before + 1, objectsBeforeAiDuplicate)
  await snapshot('duplicate-auto-run', async () => {
    const clone = page.locator('[data-vib-synthetic="true"]').last()
    return (await page.locator('[data-vib-object]').count()) === objectsBeforeAiDuplicate + 1 && (await clone.count()) === 1 && /复制/.test((await clone.getAttribute('data-vib-label')) || '')
  })

  const titleCandidate = page.locator('[data-vib-object]').filter({ has: page.locator('text', { hasText: 'Agent Matrix' }) }).first()
  const titleId = await titleCandidate.getAttribute('data-vib-object')
  const title = page.locator(`[data-vib-object="${titleId}"]`)
  const titleBox = await title.boundingBox()
  if (!titleId || !titleBox) throw new Error('title missing')
  await page.mouse.click(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2)
  await send('把这段文字改成新标题')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：把当前文字改成新标题'))
  await snapshot('set-text-auto-run', async () => (await title.locator('text').textContent()) === '新标题')

  const exportsBefore = await page.evaluate(() => window.__calls.export)
  await send('导出当前图')
  await page.waitForFunction((before) => window.__calls.export === before + 1, exportsBefore)
  await snapshot('export-svg-tool', async () => (await page.evaluate(() => window.__calls.export)) === exportsBefore + 1 && Boolean(await page.evaluate(() => window.__savedSvg.includes('<svg'))))

  const savesBefore = await page.evaluate(() => window.__calls.save)
  await send('保存这个项目')
  await page.waitForFunction((before) => window.__calls.save === before + 1, savesBefore)
  await snapshot('save-project-tool', async () => (await page.evaluate(() => window.__calls.save)) === savesBefore + 1 && Boolean(await page.evaluate(() => window.__savedProject)))

  await send('准备一个文字标注方案')
  await page.waitForSelector('.ai-proposal-card')
  const chatBeforeContinue = await page.evaluate(() => window.__calls.chat)
  await send('继续')
  await page.waitForFunction(() => document.body.innerText.includes('已完成：准备插入一个文字标注'))
  await snapshot('natural-continuation-no-model', async () => (await page.evaluate(() => window.__calls.chat)) === chatBeforeContinue && (await page.locator('.ai-proposal-card').count()) === 0 && (await page.locator('[data-vib-synthetic="true"] text').filter({ hasText: '待确认标注' }).count()) === 1)

  const analysisBefore = await page.evaluate(() => window.__calls.analysis)
  await send('做个描述统计')
  await page.waitForFunction((before) => window.__calls.analysis === before + 1, analysisBefore)
  await snapshot('descriptive-analysis-auto-run', async () => {
    const text = await page.locator('.message.assistant').last().textContent()
    return /分析完成/.test(text || '') && /0\.42|analysis-table/.test(text || '') && (await page.locator('.ai-proposal-card').count()) === 0
  })

  const fixedBefore = await page.evaluate(() => ({ analysis: window.__calls.analysis, chat: window.__calls.chat }))
  await send('帮我跑固定效应回归')
  await page.waitForFunction((before) => window.__calls.analysis === before.analysis + 2 && window.__calls.chat >= before.chat + 2, fixedBefore)
  await snapshot('fixed-effects-stata-fallback', async () => {
    const text = await page.locator('.message.assistant').last().textContent()
    return /分析完成/.test(text || '') && /Python/.test(text || '') && (await page.locator('.ai-proposal-card').count()) === 0
  })

  const result = {
    cases,
    passed: cases.every((item) => item.passed),
    calls: await page.evaluate(() => window.__calls),
  }
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
