const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420"><rect width="640" height="420" fill="#fff"/><line x1="100" y1="210" x2="540" y2="210" stroke="#999"/><circle cx="420" cy="210" r="8" fill="#333"/><text x="400" y="190" font-family="Arial" font-size="14">x</text></svg>`
const DATA = { filePath: 'D:/mock/raw-xy.csv', name: 'raw-xy.csv', format: 'csv', columns: ['x', 'y'], rows: [[1,2.1],[2,4.2],[3,6.2],[4,8.1]], rowCount: 4, sampled: false, stats: [{name:'x',type:'number',missing:0},{name:'y',type:'number',missing:0}] }
const RESULT_CSV = 'term,estimate,std_error,ci_low,ci_high,p_value\nconst,0.10,0.03,0.04,0.16,0.02\nx,2.00,0.05,1.90,2.10,0.0001\n'

function plan({ intent, goal, steps, useRecentAnalysis = false, useCurrentData = false, reestimate = 'allow' }) {
  return JSON.stringify({
    intent,
    confidence: 0.99,
    goal,
    steps,
    constraints: {
      reestimate,
      preserveCanvas: true,
      mutateOriginalData: false,
      useRecentAnalysis,
      useCurrentData,
      requireConfirmation: false,
    },
  })
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } })
  page.setDefaultTimeout(20000)

  await page.addInitScript(({ SVG, DATA, RESULT_CSV }) => {
    window.__calls = { chat: 0, analysis: 0, figure: 0 }
    window.__analysisPayloads = []
    window.__figurePayloads = []
    window.__conversation = { id: 'pending-analysis-smoke', title: 'Pending analysis smoke', folder: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }

    const currentPlannerText = (joined) => {
      const match = joined.match(/当前用户话：([^\n]*)/)
      return match?.[1]?.trim() || ''
    }
    const analysisAction = {
      type: 'run-analysis',
      backend: 'python',
      analysisKind: 'ols',
      dataMode: 'attached',
      title: 'y ~ x OLS',
      modelSpec: { dependent: 'y', independent: ['x'], fixedEffects: [], clusterBy: [], standardErrors: 'conventional' },
      artifactContract: { requiredCsvColumns: ['term', 'estimate', 'std_error', 'ci_low', 'ci_high'] },
      code: "import os\nimport pandas as pd\ndf=pd.read_csv(os.environ['VIB_DATA_PATH'])\n# analysis happens here, not in figure code\nopen(os.environ['VIB_OUTPUT_CSV'],'w').write('term,estimate,std_error,ci_low,ci_high,p_value\\nconst,0.10,0.03,0.04,0.16,0.02\\nx,2.00,0.05,1.90,2.10,0.0001\\n')",
    }
    const figureAction = {
      type: 'generate-figure',
      backend: 'python',
      filename: 'pending_coefficient.svg',
      title: '系数图',
      code: "import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf=pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])\nrequired=['term','estimate','ci_low','ci_high']\nrow=df[df['term']=='x'].iloc[0]\nest=float(row['estimate']); lo=float(row['ci_low']); hi=float(row['ci_high'])\nfig,ax=plt.subplots()\nax.errorbar([est],[0],xerr=[[est-lo],[hi-est]],fmt='o')\nax.axvline(x=0,linestyle='--')\nax.set_yticks([0]); ax.set_yticklabels(['x'])\nfig.savefig(os.environ['VIB_OUTPUT_PATH'],format='svg')\n",
    }

    window.vib = {
      openDataTable: async () => DATA,
      readDataTablePath: async (filePath) => ({ ...DATA, filePath }),
      discoverTools: async () => [{ id: 'python', name: 'Python', executable: 'python', available: true, version: '3.12' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ pandas: true, matplotlib: true, numpy: true, statsmodels: true, svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => payload,
      listConversations: async () => ({ version: 2, activeId: window.__conversation.id, conversations: [{ id: window.__conversation.id, title: window.__conversation.title, folder: '', createdAt: window.__conversation.createdAt, updatedAt: window.__conversation.updatedAt, messageCount: window.__conversation.messages.length }] }),
      readConversation: async () => ({ version: 2, ...JSON.parse(JSON.stringify(window.__conversation)) }),
      writeConversation: async (payload) => { window.__conversation = { ...window.__conversation, ...JSON.parse(JSON.stringify(payload)) }; return { version: 2, ...window.__conversation } },
      visionStatus: async () => ({ configured: false, provider: 'none', baseUrl: '', model: '' }),
      runAnalysis: async (payload) => {
        window.__calls.analysis += 1
        window.__analysisPayloads.push(JSON.parse(JSON.stringify(payload)))
        return {
          code: 0,
          stdout: 'ok',
          stderr: '',
          backend: 'python',
          inputPath: payload.dataPath,
          scriptPath: 'D:/mock/analysis.py',
          jobDir: 'D:/mock/analysis-job',
          metaPath: 'D:/mock/analysis-meta.json',
          artifactGraph: { runId: 'run:pending-analysis-smoke' },
          artifacts: [
            { name: 'analysis-table.csv', path: 'D:/mock/analysis-table.csv', extension: '.csv', size: RESULT_CSV.length, preview: RESULT_CSV },
            { name: 'analysis-summary.txt', path: 'D:/mock/analysis-summary.txt', extension: '.txt', size: 20, preview: 'OLS y ~ x\nCoefficient x = 2.00' },
          ],
        }
      },
      runGeneratedFigure: async (payload) => {
        window.__calls.figure += 1
        window.__figurePayloads.push(JSON.parse(JSON.stringify(payload)))
        return {
          code: 0,
          stdout: 'ok',
          stderr: '',
          backend: 'python',
          outputPath: 'D:/mock/pending_coefficient.svg',
          scriptPath: 'D:/mock/figure.py',
          jobDir: 'D:/mock/figure-job',
          content: SVG,
          executedCode: payload.code,
          semanticContract: payload.semanticContract,
          figureSpec: payload.figureSpec,
          intentResolution: payload.intentResolution,
          metaPath: 'D:/mock/figure-meta.json',
          analysisDir: 'D:/mock/analysis-copy',
          analysisArtifacts: payload.analysisArtifacts || [],
        }
      },
      chatAI: async (payload) => {
        window.__calls.chat += 1
        const system = String(payload.messages?.[0]?.content || '')
        const joined = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
        if (payload.jsonSchemaName === 'vib_task_plan' || system.includes('Visual Intent Bridge 的 Planner')) {
          const current = currentPlannerText(joined)
          if (/跑个回归/.test(current)) {
            return { provider: 'deepseek', model: 'mock', content: JSON.stringify({
              intent: 'analysis', confidence: 0.99, goal: '对当前 x/y 数据运行 OLS',
              steps: [{ type: 'run-analysis', source: 'current-data', note: '真实运行 y~x OLS', confirmBefore: false }],
              constraints: { reestimate: 'allow', preserveCanvas: true, mutateOriginalData: false, useRecentAnalysis: false, useCurrentData: true, requireConfirmation: false },
            }) }
          }
          if (/生成系数图|继续/.test(current) && /有最近分析=true/.test(joined)) {
            return { provider: 'deepseek', model: 'mock', content: JSON.stringify({
              intent: 'figure_from_analysis', confidence: 0.99, goal: '使用最近 OLS 结果生成系数图',
              steps: [{ type: 'figure-from-analysis', source: 'latest-analysis', note: '只读已有分析结果渲染', confirmBefore: false }],
              constraints: { reestimate: 'forbid', preserveCanvas: true, mutateOriginalData: false, useRecentAnalysis: true, useCurrentData: false, requireConfirmation: false },
            }) }
          }
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ intent: 'chat', confidence: 0.95, goal: '等待', steps: [], constraints: { reestimate: 'allow', preserveCanvas: true, mutateOriginalData: false, useRecentAnalysis: false, useCurrentData: false, requireConfirmation: false } }) }
        }
        if (system.includes('基于分析结果出图')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '只读已有分析结果生成系数图。', actions: [figureAction] }) }
        }
        if (system.includes('科研统计分析') || system.includes('统计分析') || joined.includes('跑个回归')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '运行 OLS。', actions: [analysisAction] }) }
        }
        if (joined.includes('生成系数图') && joined.includes('最近分析')) {
          return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '使用已有结果出图。', actions: [figureAction] }) }
        }
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '收到。', actions: [] }) }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
    }
  }, { SVG, DATA, RESULT_CSV })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  if (!(await page.locator('.ai-panel').isVisible())) await page.getByLabel('切换 AI 面板').click()

  await page.getByRole('button', { name: '数据' }).click()
  await page.waitForSelector('.data-preview-summary')

  async function send(text, expected) {
    const before = await page.locator('.message.assistant').count()
    await page.locator('.prompt-box textarea').fill(text)
    await page.locator('.prompt-send').click()
    await page.waitForFunction((count) => document.querySelectorAll('.message.assistant').length > count, before)
    await page.waitForFunction(() => document.querySelector('.prompt-send span')?.textContent?.trim() === '发送')
    const reply = await page.locator('.message.assistant').last().innerText()
    if (expected && !reply.includes(expected)) {
      const debug = await page.evaluate(() => ({ calls: window.__calls, body: document.body.innerText.slice(-5000) }))
      throw new Error(`Expected ${expected} after ${text}, got reply=${reply}\nDEBUG=${JSON.stringify(debug)}`)
    }
    return reply
  }

  const readiness = await send('生成系数图', '等待分析结果')
  const countsAfterReadiness = await page.evaluate(() => ({ ...window.__calls }))
  const analysisReply = await send('跑个回归', '分析完成')
  const countsAfterAnalysis = await page.evaluate(() => ({ ...window.__calls }))
  const continueReply = await send('继续', '图已经生成并加载')
  const countsAfterContinue = await page.evaluate(() => ({ ...window.__calls }))
  const figurePayload = await page.evaluate(() => window.__figurePayloads.at(-1))
  const analysisPayload = await page.evaluate(() => window.__analysisPayloads.at(-1))

  const result = {
    readinessBlocksRawDataFigure: /语义完整度：100%/.test(readiness) && /等待分析结果/.test(readiness) && /term/.test(readiness) && /estimate/.test(readiness),
    readinessDoesNotCallAnalysisOrFigure: countsAfterReadiness.analysis === 0 && countsAfterReadiness.figure === 0,
    analysisPassesThroughPendingIntent: /分析完成/.test(analysisReply) && countsAfterAnalysis.analysis === 1 && countsAfterAnalysis.figure === 0,
    analysisUsesCurrentRawData: analysisPayload?.dataPath === DATA.filePath,
    continueResumesWithoutRestatingFigure: /图已经生成并加载/.test(continueReply) && countsAfterContinue.figure === 1,
    continueUsesAnalysisArtifactOnly: /VIB_ANALYSIS_(CSV|TEXT|JSON|DIR)/.test(figurePayload?.code || '') && !/VIB_DATA_PATH/.test(figurePayload?.code || ''),
    resumedFigureSpecIsCoefficientRenderOnly: figurePayload?.figureSpec?.kind === 'coefficient'
      && figurePayload?.figureSpec?.source === 'analysis-artifact'
      && figurePayload?.figureSpec?.renderMode === 'render-only'
      && figurePayload?.figureSpec?.uncertainty?.axis === 'x',
    sameAnalysisRunIsReused: figurePayload?.executionContext?.runId === 'run:pending-analysis-smoke',
    figureDoesNotReestimate: !/\.groupby\s*\(|\.agg\s*\(|\.(?:mean|std|sem)\s*\(|\b(?:statsmodels|OLS|GLM)\b|\.fit\s*\(/i.test(figurePayload?.code || ''),
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify({ ...result, excerpts: { readiness, analysisReply, continueReply, calls: countsAfterContinue, figureSpec: figurePayload?.figureSpec || null } }, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
