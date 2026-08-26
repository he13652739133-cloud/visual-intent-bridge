const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">
  <rect width="600" height="400" fill="#ffffff"/>
  <polyline points="70,300 110,280 150,260 190,250 230,230 270,200 310,185 350,165 390,145 430,125 470,105" fill="none" stroke="#8B0000" stroke-width="2"/>
  ${Array.from({ length: 11 }, (_, i) => `<circle cx="${70 + i * 40}" cy="${300 - i * 19}" r="4" fill="#8B0000"/>`).join('\n  ')}
  <text x="70" y="45" font-family="Arial" font-size="20">Demo</text>
</svg>`

function starter() {
  return [{ role: 'assistant', content: '旧对话内容' }]
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  page.setDefaultTimeout(8000)
  await page.addInitScript(({ SVG }) => {
    window.__savedProject = null
    window.__savedSvg = ''
    window.__chatCalls = []
    window.__runs = []
    window.__conversationSeq = 2
    window.__openSeq = 0
    window.__activeConversation = 'chat-1'
    window.__conversations = [{ id: 'chat-1', title: '旧图讨论', folder: '论文A', filePath: 'D:/mock/v016.svg', createdAt: '2026-08-24T00:00:00Z', updatedAt: '2026-08-24T00:00:00Z', messages: [{ role: 'assistant', content: '旧对话内容' }] }]
    const meta = (item) => ({ id: item.id, title: item.title, folder: item.folder, filePath: item.filePath, createdAt: item.createdAt, updatedAt: item.updatedAt, messageCount: item.messages.length })
    window.vib = {
      openSvg: async () => ({ filePath: window.__openSeq++ === 1 ? 'D:/mock/v016-b.svg' : 'D:/mock/v016.svg', content: SVG }),
      readSvgPath: async (filePath) => ({ filePath, content: SVG }),
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => ({ version: 1, rules: payload.rules || [] }),
      listConversations: async () => ({ version: 2, activeId: window.__activeConversation, conversations: window.__conversations.map(meta) }),
      readConversation: async (payload = {}) => {
        const id = payload.id || window.__activeConversation
        const item = window.__conversations.find((entry) => entry.id === id) || window.__conversations[0]
        window.__activeConversation = item.id
        return { version: 2, ...JSON.parse(JSON.stringify(item)) }
      },
      createConversation: async (payload = {}) => {
        const id = `chat-${window.__conversationSeq++}`
        const item = { id, title: payload.title || '新对话', folder: payload.folder || '', filePath: payload.filePath, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }
        window.__conversations.push(item); window.__activeConversation = id
        return { version: 2, ...JSON.parse(JSON.stringify(item)) }
      },
      updateConversationMeta: async (payload) => {
        const item = window.__conversations.find((entry) => entry.id === payload.id)
        if (payload.title) item.title = payload.title
        if (payload.folder !== undefined) item.folder = payload.folder
        item.updatedAt = new Date().toISOString()
        return { version: 2, ...JSON.parse(JSON.stringify(item)) }
      },
      removeConversation: async () => ({ version: 2, removed: false, activeId: window.__activeConversation, conversations: window.__conversations.map(meta) }),
      writeConversation: async (payload) => {
        let item = window.__conversations.find((entry) => entry.id === payload.id)
        if (!item) { item = { id: payload.id, title: payload.title || '新对话', folder: '', messages: [] }; window.__conversations.push(item) }
        item.messages = JSON.parse(JSON.stringify(payload.messages || [])); item.filePath = payload.filePath; item.folder = payload.folder || ''; item.title = payload.title || item.title; item.updatedAt = payload.updatedAt
        return { version: 2, ...JSON.parse(JSON.stringify(item)) }
      },
      openReferenceImage: async () => ({ filePath: 'D:/mock/reference.png', name: 'reference.png' }),
      openDataTable: async () => ({ filePath: 'D:/mock/data.csv', name: 'data.csv', columns: ['year', 'value'], rows: [[2024, 1], [2025, 2]], rowCount: 2, sampled: false, stats: [{ name: 'year', type: 'number', missing: 0 }, { name: 'value', type: 'number', missing: 0 }] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      saveSvg: async (payload) => { window.__savedSvg = payload.content; return 'D:/mock/export.svg' },
      saveJson: async (payload) => { window.__savedProject = payload; return `D:/mock/${payload.defaultPath}` },
      openJson: async () => window.__savedProject ? ({ filePath: 'D:/mock/saved.vib-project.json', content: window.__savedProject.content }) : null,
      runGeneratedFigure: async (payload) => {
        window.__runs.push(JSON.parse(JSON.stringify(payload)))
        return {
          code: 0,
          stdout: 'ok',
          stderr: '',
          outputPath: `D:/mock/${payload.filename || 'generated.svg'}`,
          scriptPath: 'D:/mock/figure.py',
          content: SVG,
          executedCode: payload.code,
        }
      },
      runDataTransform: async (payload) => {
        window.__transformRuns = window.__transformRuns || []
        window.__transformRuns.push(JSON.parse(JSON.stringify(payload)))
        return {
          code: 0, stdout: '', stderr: '', backend: 'python', inputPath: 'D:/mock/transform/source-data.csv',
          outputPath: 'D:/mock/transform/cleaned.csv', scriptPath: 'D:/mock/transform/transform.py', jobDir: 'D:/mock/transform', metaPath: 'D:/mock/transform/data-transform-meta.json',
          preview: { filePath: 'D:/mock/transform/cleaned.csv', name: 'cleaned.csv', columns: ['year', 'value'], rows: [[2024, 1], [2025, 2]], rowCount: 2, sampled: false, stats: [{ name: 'year', type: 'number', missing: 0 }, { name: 'value', type: 'number', missing: 0 }] },
        }
      },
      chatAI: async (payload) => {
        window.__chatCalls.push(JSON.parse(JSON.stringify(payload)))
        const system = (payload.messages || []).filter((m) => m.role === 'system').map((m) => String(m.content || '')).join('\n')
        const userMessages = (payload.messages || []).filter((m) => m.role === 'user')
        const lastUser = String(userMessages.at(-2)?.content || userMessages.at(-1)?.content || '')
        const planner = system.includes('只负责理解用户自然语言并输出任务计划')
        const plannerCurrentUser = planner
          ? (lastUser.match(/当前用户话：([^\n]*)/)?.[1] || lastUser)
          : lastUser
        const plan = (intent, steps, extra = {}) => ({
          provider: 'deepseek', model: 'mock', content: JSON.stringify({
            intent,
            confidence: extra.confidence ?? 0.95,
            goal: extra.goal || '按用户当前要求处理',
            steps,
            constraints: {
              reestimate: 'allow', preserveCanvas: true, mutateOriginalData: false,
              useRecentAnalysis: false, useCurrentData: false, requireConfirmation: false,
              ...(extra.constraints || {}),
            },
            clarification: extra.clarification || '',
          }),
        })
        if (planner) {
          if (plannerCurrentUser.includes('把线和点拆开')) return plan('edit_current', [{ type: 'edit-current', source: 'current-canvas' }])
          if (plannerCurrentUser.includes('准备旧方案')) return plan('edit_current', [{ type: 'edit-current', source: 'current-canvas' }], { constraints: { requireConfirmation: true } })
          if (plannerCurrentUser.includes('数据你自己预设')) return plan('generate_new', [{ type: 'synthetic-data', source: 'synthetic' }, { type: 'generate-new', source: 'synthetic' }], { goal: '用预设数据生成一张层次聚类树状图' })
          if (plannerCurrentUser.includes('生成一个树状图')) return plan('chat', [{ type: 'chat', source: 'none' }], { confidence: 0.6, clarification: '生成树状图需要数据，请提供数据文件，或确认使用预设/模拟数据。' })
          if (plannerCurrentUser.includes('格式测试')) return plan('chat', [{ type: 'chat', source: 'none' }])
          if (plannerCurrentUser.includes('你清洗啊')) return plan('data_transform', [{ type: 'transform-data', source: 'current-data' }], { constraints: { useCurrentData: true } })
          return plan('chat', [{ type: 'chat', source: 'none' }])
        }
        if (system.includes('你只负责 Planner 计划中的“数据变换”步骤') || system.includes('待确认数据变换的 consistency auditor')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({
            reply: '我会清洗年份字段并生成新的工作副本。',
            actions: [{
              type: 'transform-data', dataMode: 'attached', backend: 'python', filename: 'cleaned.csv', outputFormat: 'csv',
              code: 'import os, shutil\nshutil.copyfile(os.environ["VIB_DATA_PATH"], os.environ["VIB_OUTPUT_DATA_PATH"])',
            }],
          }) }
        }
        if (system.includes('你只负责 Planner 计划中的“生成模拟数据”步骤')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({
            reply: '我会生成适合层次聚类的预设数值数据。',
            actions: [{
              type: 'transform-data', dataMode: 'synthetic', backend: 'python', filename: 'synthetic-tree.csv', outputFormat: 'csv',
              code: 'import os\nopen(os.environ["VIB_OUTPUT_DATA_PATH"],"w",encoding="utf8").write("sample,f1,f2\\nA,1,2\\nB,2,3\\nC,8,9\\n")',
            }],
          }) }
        }
        if (system.includes('你只负责 Planner 计划中的“生成新图”步骤')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({
            reply: '好的，我用预设数据生成一张层次聚类树状图。',
            actions: [{
              type: 'generate-figure', backend: 'python', filename: 'dendrogram_iris.svg', title: '树状图',
              code: 'import os, pandas as pd\nfrom scipy.cluster.hierarchy import linkage, dendrogram\ndf = pd.read_csv(os.environ["VIB_DATA_PATH"])\nZ = linkage(df.select_dtypes(include="number").to_numpy(), method="ward")\ndendrogram(Z)\nopen(os.environ["VIB_OUTPUT_PATH"],"w",encoding="utf8").write("<svg xmlns=\\"http://www.w3.org/2000/svg\\"></svg>")',
            }],
          }) }
        }
        if (system.includes('上一轮只说')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '补齐真实数据清洗动作。', actions: [{ type: 'transform-data', backend: 'python', filename: 'cleaned.csv', outputFormat: 'csv', code: 'import os\n# read VIB_DATA_PATH and write VIB_OUTPUT_DATA_PATH' }] }) }
        if (lastUser.includes('把线和点拆开')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我会真正拆开当前自动合并的数据系列。', actions: [{ type: 'split-series' }] }) }
        if (lastUser.includes('准备旧方案')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '这是上一轮旧方案。', actions: [{ type: 'add-text', text: 'OLD' }] }) }
        if (lastUser.includes('数据你自己预设')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '好的，我用预设数据生成一张层次聚类树状图。', actions: [
          { type: 'transform-data', dataMode: 'synthetic', backend: 'python', filename: 'synthetic-tree.csv', outputFormat: 'csv', code: 'import os\nopen(os.environ["VIB_OUTPUT_DATA_PATH"],"w",encoding="utf8").write("x,y\\n1,2\\n2,3\\n")' },
          { type: 'generate-figure', backend: 'python', filename: 'dendrogram_iris.svg', title: '树状图', code: 'import os, pandas as pd\nfrom scipy.cluster.hierarchy import linkage, dendrogram\ndf = pd.read_csv(os.environ["VIB_DATA_PATH"])\nZ = linkage(df.select_dtypes(include="number").to_numpy(), method="ward")\ndendrogram(Z)\nopen(os.environ["VIB_OUTPUT_PATH"],"w",encoding="utf8").write("<svg xmlns=\\"http://www.w3.org/2000/svg\\"></svg>")' },
        ] }) }
        if (lastUser.includes('生成一个树状图')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '生成树状图需要数据。你希望提供数据，还是让我使用预设/模拟数据？', actions: [] }) }
        if (lastUser.includes('格式测试')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '1\\. \\*\\*数据来源\\*\\*：上传 CSV/Excel\\n2\\. \\*\\*树状图类型\\*\\*：层次聚类', actions: [] }) }
        if (lastUser.includes('你清洗啊')) return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '我会清洗年份字段并生成新的工作副本。', actions: [{ type: 'transform-data', dataMode: 'attached', backend: 'python', filename: 'cleaned.csv', outputFormat: 'csv', code: 'import os\n# read VIB_DATA_PATH and write VIB_OUTPUT_DATA_PATH' }] }) }
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '没有需要执行的动作。', actions: [] }) }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  const initialCanvasHead = await page.locator('.canvas-head').textContent()
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForSelector('[data-vib-object]')

  // A. AI must really split the semantic line+point series.
  const firstPoint = page.locator('[data-vib-hit-target] circle').first()
  const pointBox = await firstPoint.boundingBox()
  if (!pointBox) throw new Error('point proxy missing')
  await page.mouse.click(pointBox.x + pointBox.width / 2, pointBox.y + pointBox.height / 2)
  await page.waitForTimeout(80)
  const groupedBefore = await page.locator('[data-selected="true"]').count()
  await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('把线和点拆开')
  await page.locator('.prompt-send').click()
  await page.waitForFunction(() => document.body.innerText.includes('已完成：我会真正拆开当前自动合并的数据系列'))
  const splitProposalCount = await page.locator('.ai-proposal-card').count()
  const selectedAfterSplit = await page.locator('[data-selected="true"]').count()
  const secondPoint = page.locator('[data-vib-hit-target] circle').nth(1)
  const secondBox = await secondPoint.boundingBox()
  await page.mouse.click(secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2)
  await page.waitForTimeout(80)
  const selectedAfterPointClick = await page.locator('[data-selected="true"]').count()

  // B. User-created text/shapes are real SVG objects and survive export/project restore.
  await page.getByRole('button', { name: /插入/ }).click()
  await page.getByLabel('插入文本框').click()
  await page.waitForSelector('[data-vib-synthetic="true"] text')
  const userText = page.locator('[data-vib-synthetic="true"] text').last()
  const textBox = await userText.boundingBox()
  await page.mouse.dblclick(textBox.x + textBox.width / 2, textBox.y + textBox.height / 2)
  const editor = page.getByLabel('编辑文字内容')
  await editor.fill('用户新增注释')
  await editor.press('Enter')
  await page.getByRole('button', { name: /插入/ }).click()
  await page.getByLabel('插入矩形').click()
  await page.waitForTimeout(80)
  const rectWithText = page.locator('[data-vib-synthetic="true"]').filter({ has: page.locator('[data-vib-shape-with-text="true"] rect') }).last()
  const rectBox = await rectWithText.boundingBox()
  if (!rectBox) throw new Error('shape-with-text rect missing')
  await page.mouse.click(rectBox.x + rectBox.width / 2, rectBox.y + rectBox.height / 2)
  await page.waitForTimeout(80)
  await page.getByLabel('对象快捷操作').click()
  await page.getByRole('button', { name: '编辑文字' }).click()
  const shapeEditor = page.getByLabel('编辑文字内容')
  await shapeEditor.fill('形状内部文字')
  await shapeEditor.press('Enter')
  await page.waitForTimeout(80)
  const shapeTextVisible = await rectWithText.locator('[data-vib-shape-text="true"]').textContent()
  for (const name of ['圆角矩形', '椭圆', '三角形', '菱形', '直线', '箭头']) {
    await page.getByRole('button', { name: /插入/ }).click()
    await page.getByLabel(`插入${name}`).click()
  }
  await page.waitForTimeout(120)
  const syntheticBeforeSave = await page.locator('[data-vib-synthetic="true"]').count()
  await page.getByRole('button', { name: '导出图' }).click()
  await page.waitForFunction(() => String(window.__savedSvg || '').includes('用户新增注释'))
  const exportFacts = await page.evaluate(() => ({ text: String(window.__savedSvg).includes('用户新增注释'), shapeText: String(window.__savedSvg).includes('形状内部文字'), userObjects: (String(window.__savedSvg).match(/data-vib-user-object/g) || []).length }))
  await page.getByRole('button', { name: '保存项目' }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedProjectHasSynthetic = await page.evaluate(() => String(window.__savedProject?.content || '').includes('"synthetic"') && String(window.__savedProject?.content || '').includes('用户新增注释'))
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForTimeout(100)
  const syntheticAfterReloadSvg = await page.locator('[data-vib-synthetic="true"]').count()
  const chatCountAfterDifferentSvg = await page.evaluate(() => window.__conversations.length)
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForTimeout(100)
  await page.getByRole('button', { name: '打开项目' }).click()
  await page.waitForTimeout(220)
  const syntheticAfterProjectRestore = await page.locator('[data-vib-synthetic="true"]').count()

  // C. Conversations: new chat is user-triggered and clears AI materials, not the canvas.
  await page.getByRole('button', { name: '参考图' }).click()
  await page.getByRole('button', { name: '数据' }).click()
  await page.waitForTimeout(80)
  const materialsBeforeNewChat = {
    reference: await page.locator('.reference-mode-control').count(),
    data: await page.locator('.data-preview-summary').count(),
  }
  const canvasObjectsBeforeNewChat = await page.locator('[data-vib-object]').count()
  await page.getByRole('button', { name: '新建对话' }).click()
  await page.waitForTimeout(80)
  const chatCountAfterCreate = await page.evaluate(() => window.__conversations.length)
  const materialsAfterNewChat = {
    reference: await page.locator('.reference-mode-control').count(),
    data: await page.locator('.data-preview-summary').count(),
    messages: await page.locator('.message').count(),
  }
  const canvasObjectsAfterNewChat = await page.locator('[data-vib-object]').count()
  const emptyConversationCardCount = await page.locator('.chat-empty-state').count()
  await page.getByRole('button', { name: 'AI 输入选项' }).click()
  const promptOptionText = await page.locator('.prompt-add-menu').textContent()
  await page.getByRole('button', { name: 'AI 输入选项' }).click()
  await page.getByRole('button', { name: '对话设置' }).click()
  await page.getByRole('button', { name: '编辑名称与分组' }).click()
  await page.getByLabel('对话名称').fill('新图讨论')
  await page.getByLabel('分组（可选）').fill('论文B')
  await page.getByRole('button', { name: '保存名称' }).click()
  await page.waitForTimeout(100)
  const conversationCurrentText = await page.getByRole('button', { name: '切换 AI 对话' }).textContent()
  const conversationManagerText = await page.locator('.conversation-manager').textContent()

  // D. Lab Glass is now the fixed product baseline; prototype theme controls are removed.
  const fixedLabGlassTheme = await page.locator('.app-shell').evaluate((node) => node.classList.contains('theme-lab-glass'))
  const prototypeThemeControlCount = await page.getByRole('button', { name: /风格稿/ }).count()

  // E. Pending actions must understand natural continuation; explicit generation should auto-run.
  await page.locator('.prompt-box textarea').fill('准备旧方案')
  await page.locator('.prompt-send').click()
  await page.waitForSelector('.ai-proposal-card')
  const oldProposalText = await page.locator('.ai-proposal-card').textContent()
  const chatCallsBeforeContinuation = await page.evaluate(() => window.__chatCalls.length)
  await page.locator('.prompt-box textarea').fill('来吧')
  await page.locator('.prompt-send').click()
  await page.waitForFunction(() => document.body.innerText.includes('已按刚才确认的方案完成当前画布调整。'))
  const chatCallsAfterContinuation = await page.evaluate(() => window.__chatCalls.length)
  const pendingExecutedWithoutModel = chatCallsAfterContinuation === chatCallsBeforeContinuation
  const pendingProposalAfterContinuation = await page.locator('.ai-proposal-card').count()

  // Recreate a stale proposal, then prove a new clarification turn clears it.
  await page.locator('.prompt-box textarea').fill('准备旧方案')
  await page.waitForFunction(() => !document.querySelector('.prompt-send')?.disabled)
  await page.locator('.prompt-send').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.locator('.prompt-box textarea').fill('生成一个树状图哦')
  await page.waitForFunction(() => !document.querySelector('.prompt-send')?.disabled)
  const assistantBeforeTreeClarification = await page.locator('.message.assistant').count()
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, assistantBeforeTreeClarification, { timeout: 20000 })
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout: 20000 })
  const treeClarificationText = await page.locator('.message.assistant').last().textContent()
  const proposalAfterClarificationCount = await page.locator('.ai-proposal-card').count()
  const treeIntentMaxTokens = await page.evaluate(() => window.__chatCalls.find((call) => (call.messages || []).some((m) => m.role === 'user' && String(m.content || '').includes('生成一个树状图哦')))?.maxTokens || 0)
  const generationRunsBeforeTree = await page.evaluate(() => window.__runs.length)
  await page.locator('.prompt-box textarea').fill('数据你自己预设')
  await page.waitForFunction(() => !document.querySelector('.prompt-send')?.disabled)
  const assistantBeforePresetGeneration = await page.locator('.message.assistant').count()
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, assistantBeforePresetGeneration, { timeout: 20000 })
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout: 20000 })
  const followupMaxTokens = await page.evaluate(() => window.__chatCalls.findLast((call) => (call.messages || []).some((m) => m.role === 'user' && String(m.content || '').includes('数据你自己预设')))?.maxTokens || 0)
  const generationRunsAfterTree = await page.evaluate(() => window.__runs.length)
  const proposalAfterAutoGeneration = await page.locator('.ai-proposal-card').count()
  const repairedAssistantText = await page.locator('.message.assistant').last().textContent()
  const rawJsonVisible = /\{\s*"reply"|dendrogram\\_iris|load\\_iris/.test(repairedAssistantText || '')
  const staleProposalVisible = /上一轮旧方案|OLD/.test(repairedAssistantText || '')

  // F. Natural assistant Markdown should render as readable rich text, not raw escape characters.
  await page.locator('.prompt-box textarea').fill('格式测试')
  await page.waitForFunction(() => !document.querySelector('.prompt-send')?.disabled)
  const assistantBeforeFormatTest = await page.locator('.message.assistant').count()
  await page.locator('.prompt-send').click()
  await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, assistantBeforeFormatTest, { timeout: 20000 })
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送', null, { timeout: 20000 })
  const richTextAssistant = page.locator('.message.assistant').last()
  const richTextPlain = await richTextAssistant.textContent()
  const richTextBoldCount = await richTextAssistant.locator('.chat-rich-text strong').count()
  const markdownEscapeVisible = /\\[.*_-]|\*\*/.test(richTextPlain || '')

  // G. Empty-action execution promise must be repaired/blocked rather than looping.
  if (await page.locator('.conversation-manager').count()) await page.getByLabel('对话设置').click()
  await page.getByRole('button', { name:'数据', exact:true }).first().click()
  await page.waitForFunction(() => document.body.innerText.includes('data.csv'))
  const transformRunsBeforeGuard = await page.evaluate(() => (window.__transformRuns || []).length)
  await page.locator('.prompt-box textarea').fill('你清洗啊')
  await page.waitForFunction(() => !document.querySelector('.prompt-send')?.disabled)
  await page.locator('.prompt-send').click()
  await page.waitForFunction((before) => (window.__transformRuns || []).length > before, transformRunsBeforeGuard)
  await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送')
  await page.waitForTimeout(40)
  const latestAssistant = await page.locator('.message.assistant').last().textContent()
  const guardRetryUsed = await page.evaluate(() => (window.__chatCalls || []).some((call) => String(call.messages?.[0]?.content || '').includes('上一轮只说')))
  const guardTransformRuns = await page.evaluate(() => (window.__transformRuns || []).length)
  const guardTransformRunDelta = guardTransformRuns - transformRunsBeforeGuard
  const falsePromiseVisible = /我现在清洗|正在清洗/.test(latestAssistant || '')

  const result = {
    initialCanvasHead,
    groupedBefore,
    splitProposalCount,
    selectedAfterSplit,
    selectedAfterPointClick,
    syntheticBeforeSave,
    shapeTextVisible,
    exportFacts,
    savedProjectHasSynthetic,
    syntheticAfterReloadSvg,
    chatCountAfterDifferentSvg,
    syntheticAfterProjectRestore,
    materialsBeforeNewChat,
    materialsAfterNewChat,
    canvasObjectsBeforeNewChat,
    canvasObjectsAfterNewChat,
    emptyConversationCardCount,
    promptOptionText,
    chatCountAfterCreate,
    conversationCurrentText,
    conversationManagerText,
    fixedLabGlassTheme,
    prototypeThemeControlCount,
    oldProposalText,
    pendingExecutedWithoutModel,
    pendingProposalAfterContinuation,
    treeClarificationText,
    proposalAfterClarificationCount,
    treeIntentMaxTokens,
    followupMaxTokens,
    generationRunsBeforeTree,
    generationRunsAfterTree,
    proposalAfterAutoGeneration,
    repairedAssistantText,
    rawJsonVisible,
    staleProposalVisible,
    richTextPlain,
    richTextBoldCount,
    markdownEscapeVisible,
    guardRetryUsed,
    transformRunsBeforeGuard,
    guardTransformRuns,
    guardTransformRunDelta,
    latestAssistant,
    falsePromiseVisible,
  }
  result.passed = Boolean(
    /内置示例 · 直接试用/.test(initialCanvasHead || '') && groupedBefore === 12 && splitProposalCount === 0 && selectedAfterSplit === 1 && selectedAfterPointClick === 1 &&
    syntheticBeforeSave === 8 && shapeTextVisible === '形状内部文字' && exportFacts.text && exportFacts.shapeText && exportFacts.userObjects === 8 && savedProjectHasSynthetic &&
    syntheticAfterReloadSvg === 0 && chatCountAfterDifferentSvg === 1 && syntheticAfterProjectRestore === 8 &&
    materialsBeforeNewChat.reference === 1 && materialsBeforeNewChat.data === 1 && materialsAfterNewChat.reference === 0 && materialsAfterNewChat.data === 0 && materialsAfterNewChat.messages === 0 && emptyConversationCardCount === 0 && /生成科研图/.test(promptOptionText || '') && /修改当前图/.test(promptOptionText || '') && /挂数据/.test(promptOptionText || '') && /挂参考图/.test(promptOptionText || '') && canvasObjectsAfterNewChat === canvasObjectsBeforeNewChat &&
    chatCountAfterCreate === 2 && /新图讨论/.test(conversationCurrentText || '') && /论文B/.test(conversationManagerText || '') &&
    fixedLabGlassTheme && prototypeThemeControlCount === 0 &&
    /上一轮旧方案/.test(oldProposalText || '') && pendingExecutedWithoutModel && pendingProposalAfterContinuation === 0 && /生成树状图需要数据|提供数据.*预设|预设\/模拟数据/.test(treeClarificationText || '') && proposalAfterClarificationCount === 0 && treeIntentMaxTokens === 0 && followupMaxTokens > 0 && generationRunsAfterTree === generationRunsBeforeTree + 1 && proposalAfterAutoGeneration === 0 && /预设数据生成一张层次聚类树状图/.test(repairedAssistantText || '') && /图已经生成并加载/.test(repairedAssistantText || '') && !rawJsonVisible && !staleProposalVisible &&
    richTextBoldCount === 2 && !markdownEscapeVisible && /数据来源/.test(richTextPlain || '') && /树状图类型/.test(richTextPlain || '') &&
    guardTransformRunDelta === 1 && !falsePromiseVisible && /数据处理完成/.test(latestAssistant || '')
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
