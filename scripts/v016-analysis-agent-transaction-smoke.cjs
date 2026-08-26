const { chromium } = require('playwright')
const fs = require('node:fs')

const BASE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="30" y="35">Base chart</text></svg>`
const GENERATED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="30" y="35">Analysis chart</text></svg>`

async function setup(browser, mode) {
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(20000)
  await page.addInitScript(({ BASE, GENERATED, mode }) => {
    const descriptiveFigureCode = `import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf = pd.read_csv(os.environ['VIB_ANALYSIS_CSV'])\nrequired = ['variable','n_valid','missing','mean','std','min','p25','p50','p75','max']\nmissing = [name for name in required if name not in df.columns]\nif missing: raise ValueError('missing columns')\nfig, ax = plt.subplots()\nax.errorbar(df['mean'], range(len(df)), xerr=df['std'], fmt='o')\nax.set_yticks(range(len(df)))\nax.set_yticklabels(df['variable'].astype(str).tolist())\nfig.savefig(os.environ['VIB_OUTPUT_PATH'], format='svg')\nplt.close(fig)`
    window.__analysisRuns = []
    window.__generationRuns = []
    window.__transformRuns = []
    window.__saved = null
    window.__repairPrompts = []
    window.vib = {
      openSvg: async () => ({ filePath: 'D:/mock/base.svg', content: BASE }),
      openDataTable: async () => ({
        filePath: 'D:/mock/source.csv', name: 'source.csv', format: 'csv', columns: ['id', 'value'],
        stats: [{ name: 'id', type: 'number', missing: 0, distinct: 3 }, { name: 'value', type: 'number', missing: 0, distinct: 3 }],
        rowCount: 3, sampled: false, rows: [[1, 10], [2, 20], [3, 30]],
      }),
      readDataTablePath: async (filePath) => ({
        filePath, name: filePath.split('/').pop(), format: 'csv', columns: ['id', 'value'],
        stats: [{ name: 'id', type: 'number', missing: 0, distinct: 3 }, { name: 'value', type: 'number', missing: 0, distinct: 3 }],
        rowCount: 3, sampled: false, rows: [[1, 20], [2, 40], [3, 60]],
      }),
      saveJson: async (payload) => { window.__saved = payload.content; return 'D:/mock/project.vib-project.json' },
      discoverTools: async () => [
        { id: 'python', name: 'Python', executable: 'python', available: true, version: '3.x' },
        { id: 'r', name: 'R', executable: 'Rscript', available: true, version: '4.x' },
      ],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({}),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => payload,
      listConversations: async () => ({ version: 1, activeId: 'default', conversations: [{ id: 'default', title: '当前对话', messageCount: 0 }] }),
      readConversation: async () => ({ version: 1, id: 'default', title: '当前对话', messages: [] }),
      writeConversation: async (payload) => ({ version: 1, id: payload.id || 'default', title: payload.title || '当前对话', messages: payload.messages || [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async (payload) => {
        const joined = (payload.messages || []).map((m) => m.content).join('\n')
        const isRepair = joined.includes('真实运行错误')
        const asksFollowupGeneration = (payload.messages || []).some((m) => m.role === 'user' && String(m.content || '').trim() === '根据刚才结果出图')
        if (isRepair) window.__repairPrompts.push(joined)

        if (mode === 'followup-generation') {
          if (asksFollowupGeneration) return {
            provider: 'deepseek', model: 'mock', content: JSON.stringify({
              reply: '读取刚才真实分析结果出图。',
              actions: [{ type: 'generate-figure', backend: 'python', filename: 'followup.svg', code: descriptiveFigureCode }],
            }),
          }
          return {
            provider: 'deepseek', model: 'mock', content: JSON.stringify({
              reply: '先完成描述统计。',
              actions: [{ type: 'run-analysis', backend: 'python', analysisKind: 'descriptive', title: 'Summary', code: 'analysis code' }],
            }),
          }
        }

        if (mode === 'repair-success') {
          if (!isRepair) return {
            provider: 'deepseek', model: 'mock', content: JSON.stringify({
              reply: '先跑固定效应分析。',
              actions: [{ type: 'run-analysis', backend: 'stata', analysisKind: 'fixed-effects', title: 'FE', modelSpec: { dependent: 'value', independent: ['id'], fixedEffects: ['id'], clusterBy: ['id'], standardErrors: 'clustered' }, code: 'bad stata code' }],
            }),
          }
          return {
            provider: 'deepseek', model: 'mock', content: JSON.stringify({
              reply: '根据真实报错切换到 Python。',
              actions: [{ type: 'run-analysis', backend: 'python', analysisKind: 'fixed-effects', title: 'FE repaired', modelSpec: { dependent: 'id', independent: ['value'], standardErrors: 'conventional' }, code: 'fixed python code' }],
            }),
          }
        }

        if (mode === 'fail-stop') {
          if (!isRepair) return {
            provider: 'deepseek', model: 'mock', content: JSON.stringify({
              reply: '分析后出图并保存。',
              actions: [
                { type: 'run-analysis', backend: 'python', analysisKind: 'ols', title: 'OLS', code: 'bad analysis code' },
                { type: 'generate-figure', backend: 'python', filename: 'should-not-run.svg', code: 'print("should not run")' },
                { type: 'save-project' },
              ],
            }),
          }
          return {
            provider: 'deepseek', model: 'mock', content: JSON.stringify({
              reply: '修复失败，无法安全继续。', actions: [],
            }),
          }
        }

        return {
          provider: 'deepseek', model: 'mock', content: JSON.stringify({
            reply: '清洗、分析并依据结果出图。',
            actions: [
              { type: 'transform-data', backend: 'python', filename: 'cleaned.csv', outputFormat: 'csv', code: 'transform code' },
              { type: 'run-analysis', backend: 'python', analysisKind: 'descriptive', title: 'Summary', code: 'analysis code' },
              { type: 'generate-figure', backend: 'python', filename: 'analysis.svg', code: descriptiveFigureCode },
            ],
          }),
        }
      },
      runDataTransform: async (payload) => {
        window.__transformRuns.push(payload)
        return {
          code: 0, stdout: '', stderr: '', backend: 'python', inputPath: 'D:/mock/transform/source-data.csv',
          outputPath: 'D:/mock/transform/cleaned.csv', scriptPath: 'D:/mock/transform/transform.py', jobDir: 'D:/mock/transform', metaPath: 'D:/mock/transform/data-transform-meta.json',
          preview: { filePath: 'D:/mock/transform/cleaned.csv', name: 'cleaned.csv', format: 'csv', columns: ['id', 'value'], stats: [], rowCount: 3, sampled: false, rows: [[1, 20], [2, 40], [3, 60]] },
        }
      },
      runAnalysis: async (payload) => {
        window.__analysisRuns.push(payload)
        if (mode === 'repair-success' && window.__analysisRuns.length === 1) throw new Error('Stata 分析失败：variable panel_id not found')
        if (mode === 'fail-stop') throw new Error('Python 分析失败：singular matrix')
        const preview = payload.analysisKind === 'descriptive'
          ? 'variable,n_valid,missing,mean,std,min,p25,p50,p75,max\nid,3,0,2,1,1,1.5,2,2.5,3\nvalue,3,0,40,20,20,30,40,50,60\n'
          : 'metric,value\nmean,40\n'
        return {
          code: 0, stdout: '', stderr: '', backend: payload.backend, inputPath: 'D:/mock/analysis/source-data.csv', scriptPath: `D:/mock/analysis/analysis.${payload.backend === 'r' ? 'R' : payload.backend === 'stata' ? 'do' : 'py'}`,
          jobDir: 'D:/mock/analysis', metaPath: 'D:/mock/analysis/analysis-meta.json',
          artifacts: [{ name: 'analysis-table.csv', path: 'D:/mock/analysis/analysis-table.csv', extension: '.csv', size: preview.length, preview }],
        }
      },
      runGeneratedFigure: async (payload) => {
        window.__generationRuns.push(payload)
        return { code: 0, stdout: '', stderr: '', backend: 'python', outputPath: 'D:/mock/generated.svg', scriptPath: 'D:/mock/figure.py', jobDir: 'D:/mock', content: GENERATED, executedCode: payload.code, analysisDir: 'D:/mock/analysis' }
      },
    }
  }, { BASE, GENERATED, mode })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  return page
}

async function attachData(page) {
  const dataButton = page.getByRole('button', { name: '数据', exact: true }).first()
  await dataButton.click()
  await page.waitForFunction(() => document.body.innerText.includes('source.csv'))
}

async function submitAndConfirm(page, text) {
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name: /确认生成并加载|确认执行|应用到当前选择/ }).first().click()
}

async function submitAuto(page, text) {
  await page.locator('.prompt-box textarea').fill(text)
  await page.locator('.prompt-send').click()
}

async function testThreeStage(browser) {
  const page = await setup(browser, 'three-stage')
  await attachData(page)
  await submitAndConfirm(page, '把数据清洗后做描述统计，并根据真实分析结果出图')
  await page.waitForFunction(() => document.body.innerText.includes('图已经生成并加载到右侧画布'))
  const state = await page.evaluate(() => ({ transforms: window.__transformRuns, analyses: window.__analysisRuns, generations: window.__generationRuns }))
  const result = {
    analysisUsesTransformedData: state.analyses[0]?.dataPath === 'D:/mock/transform/cleaned.csv',
    generationReceivesAnalysisArtifacts: state.generations[0]?.analysisArtifacts?.[0]?.name === 'analysis-table.csv',
    generationReceivesAnalysisMeta: state.generations[0]?.analysisMetaPath === 'D:/mock/analysis/analysis-meta.json',
    generatedLoaded: await page.locator('text=Analysis chart').count() > 0,
  }
  result.passed = Object.values(result).every(Boolean)
  await page.close()
  return result
}

async function testRepairSuccess(browser) {
  const page = await setup(browser, 'repair-success')
  await attachData(page)
  await submitAuto(page, '对当前数据做固定效应分析')
  await page.waitForFunction(() => document.body.innerText.includes('分析完成'))
  const state = await page.evaluate(() => ({ analyses: window.__analysisRuns, repairs: window.__repairPrompts }))
  const result = {
    ranTwice: state.analyses.length === 2,
    firstBackendStata: state.analyses[0]?.backend === 'stata',
    repairedToPython: state.analyses[1]?.backend === 'python',
    sameModelKind: state.analyses.every((run) => run.analysisKind === 'fixed-effects'),
    modelSpecLockedAcrossFallback: state.analyses.every((run) => JSON.stringify(run.modelSpec) === JSON.stringify({ dependent: 'value', independent: ['id'], fixedEffects: ['id'], clusterBy: ['id'], standardErrors: 'clustered' })),
    realErrorFedBack: state.repairs.some((text) => text.includes('variable panel_id not found')),
    modelSpecFedBack: state.repairs.some((text) => text.includes('"dependent":"value"') && text.includes('"standardErrors":"clustered"')),
  }
  result.passed = Object.values(result).every(Boolean)
  await page.close()
  return result
}

async function testFailureStopsDownstream(browser) {
  const page = await setup(browser, 'fail-stop')
  await attachData(page)
  await submitAndConfirm(page, '跑 OLS，然后出图并保存项目')
  await page.waitForFunction(() => document.body.innerText.includes('本地分析失败'))
  await page.waitForTimeout(250)
  const state = await page.evaluate(() => ({ analyses: window.__analysisRuns, generations: window.__generationRuns, saved: window.__saved, repairs: window.__repairPrompts }))
  const result = {
    analysisAttempted: state.analyses.length === 1,
    realErrorFedBack: state.repairs.some((text) => text.includes('singular matrix')),
    generationBlocked: state.generations.length === 0,
    saveBlocked: state.saved === null,
  }
  result.passed = Object.values(result).every(Boolean)
  await page.close()
  return result
}

async function testFollowupGeneration(browser) {
  const page = await setup(browser, 'followup-generation')
  await attachData(page)
  await submitAuto(page, '先对当前数据做描述统计')
  await page.waitForFunction(() => document.body.innerText.includes('分析完成'))
  const analysisCountBefore = await page.evaluate(() => window.__analysisRuns.length)
  await page.locator('.prompt-box textarea').fill('根据刚才结果出图')
  await page.locator('.prompt-send').click()
  await page.waitForFunction(() => document.querySelector('.ai-proposal-card') || document.body.innerText.includes('图已经生成并加载到右侧画布'))
  if (await page.locator('.ai-proposal-card').count()) {
    await page.getByRole('button', { name: /确认生成并加载|确认执行/ }).first().click()
  }
  await page.waitForFunction(() => document.body.innerText.includes('图已经生成并加载到右侧画布'))
  const state = await page.evaluate(() => ({ analyses: window.__analysisRuns, generations: window.__generationRuns }))
  const result = {
    generationRan: state.generations.length === 1,
    noAnalysisRerun: state.analyses.length === analysisCountBefore,
    previousArtifactsReused: state.generations[0]?.analysisArtifacts?.[0]?.name === 'analysis-table.csv',
    previousMetaReused: state.generations[0]?.analysisMetaPath === 'D:/mock/analysis/analysis-meta.json',
  }
  result.passed = Object.values(result).every(Boolean)
  await page.close()
  return result
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const only = process.argv[2] || ''
  const result = {}
  if (!only || only === 'three-stage') result.threeStage = await testThreeStage(browser)
  if (!only || only === 'repair-success') result.repairSuccess = await testRepairSuccess(browser)
  if (!only || only === 'fail-stop') result.failureStopsDownstream = await testFailureStopsDownstream(browser)
  if (!only || only === 'followup-generation') result.followupGeneration = await testFollowupGeneration(browser)
  result.passed = Object.values(result).every((item) => typeof item !== 'object' || item.passed !== false)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exitCode = 1
}

main().catch((error) => { console.error(error); process.exit(1) })
