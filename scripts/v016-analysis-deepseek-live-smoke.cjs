const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function makePanel(filePath) {
  const rows = ['firm,year,x,y']
  for (let firm = 1; firm <= 16; firm += 1) {
    for (let t = 0; t < 8; t += 1) {
      const year = 2017 + t
      const x = ((firm * 5 + t * 7) % 17) / 3 + firm * 0.052 + t * 0.111
      const firmFe = firm * 0.27
      const yearFe = (t - 3.5) * 0.19
      const noise = (((firm * (t + 3)) % 11) - 5) * 0.028
      const y = firmFe + yearFe + 1.8 * x + noise
      rows.push(`${firm},${year},${x.toFixed(8)},${y.toFixed(8)}`)
    }
  }
  fs.writeFileSync(filePath, `${rows.join('\n')}\n`, 'utf8')
}

function parseJson(content) {
  const text = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()
  return JSON.parse(text)
}

function exactSpec(spec) {
  if (!spec || typeof spec !== 'object') return false
  const arr = (value) => Array.isArray(value) ? [...value].map(String).sort() : []
  return spec.dependent === 'y'
    && JSON.stringify(arr(spec.independent)) === JSON.stringify(['x'])
    && JSON.stringify(arr(spec.fixedEffects)) === JSON.stringify(['firm','year'])
    && JSON.stringify(arr(spec.clusterBy)) === JSON.stringify(['firm'])
    && spec.standardErrors === 'clustered'
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-deepseek-analysis-'))
  const sourcePath = path.join(tempDir, 'panel.csv')
  makePanel(sourcePath)
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.aiStatus())
    const deepseek = status.providers.find((provider) => provider.provider === 'deepseek')
    if (!deepseek?.configured) {
      console.log(JSON.stringify({ skipped: true, reason: 'DeepSeek not configured' }, null, 2))
      return
    }
    const tools = await page.evaluate(() => window.vib.discoverTools())
    const availableTools = tools.filter((tool) => tool.available).map((tool) => tool.name).join(', ')
    const request = await page.evaluate(({ availableTools }) => window.vib.chatAI({
      provider: 'deepseek', jsonMode: true, thinking: 'disabled', temperature: 0, maxTokens: 5200,
      messages: [
        { role: 'system', content: '你是科研统计 Agent。只返回合法 JSON，不要 Markdown。格式：{"reply":"简短说明","actions":[{"type":"run-analysis","backend":"r|python|stata","analysisKind":"fixed-effects","title":"Two-way FE","modelSpec":{"dependent":"y","independent":["x"],"fixedEffects":["firm","year"],"clusterBy":["firm"],"standardErrors":"clustered"},"code":"完整可执行代码"}]}。代码必须读取 VIB_DATA_PATH，不能使用聊天样本代替全量数据；必须把回归结果写入 VIB_OUTPUT_CSV，CSV 至少包含 term,estimate,std_error,ci_low,ci_high 五列，并把文字摘要写入 VIB_OUTPUT_TEXT。modelSpec 必须严格表达用户指定统计口径；后端选择不能改变模型。R 用 Sys.getenv，Python 用 os.environ，Stata 用 : environment。' },
        { role: 'user', content: `本机可用工具：${availableTools}。数据字段只有 firm, year, x, y。请估计 y 对 x 的企业+年份双向固定效应模型，标准误按 firm 聚类。不要换模型。` },
      ],
    }), { availableTools })
    const proposal = parseJson(request.content)
    const action = proposal.actions?.find((item) => item.type === 'run-analysis')
    if (!action || !exactSpec(action.modelSpec)) throw new Error(`DeepSeek did not preserve requested modelSpec: ${request.content}`)

    let analysis = null
    let repaired = false
    let analysisError = null
    try {
      analysis = await page.evaluate(({ action, sourcePath }) => window.vib.runAnalysis({ ...action, dataPath: sourcePath }), { action, sourcePath })
    } catch (error) {
      analysisError = String(error)
      const repair = await page.evaluate(({ action, errorText, availableTools }) => window.vib.chatAI({
        provider: 'deepseek', jsonMode: true, thinking: 'disabled', temperature: 0, maxTokens: 5200,
        messages: [
          { role: 'system', content: '你负责修复真实统计运行错误。只返回合法 JSON，且只能返回一个 run-analysis action。允许换 R/Python/Stata，但 modelSpec 必须与原合同完全一致；不能改变 y、x、firm+year 双向固定效应、firm 聚类标准误。代码仍必须读取 VIB_DATA_PATH，并写 VIB_OUTPUT_CSV 与 VIB_OUTPUT_TEXT。' },
          { role: 'user', content: `可用工具：${availableTools}\n原动作=${JSON.stringify(action)}\n真实错误=${errorText}` },
        ],
      }), { action, errorText: analysisError, availableTools })
      const repairedProposal = parseJson(repair.content)
      const fixed = repairedProposal.actions?.find((item) => item.type === 'run-analysis')
      if (!fixed || !exactSpec(action.modelSpec)) throw error
      fixed.modelSpec = action.modelSpec
      analysis = await page.evaluate(({ fixed, sourcePath }) => window.vib.runAnalysis({ ...fixed, dataPath: sourcePath }), { fixed, sourcePath })
      repaired = true
    }

    const table = analysis.artifacts.find((artifact) => artifact.name === 'analysis-table.csv')
      || analysis.artifacts.find((artifact) => artifact.extension === '.csv')
    if (!table?.preview) throw new Error('analysis did not produce readable CSV artifact')
    const coefficientRow = table.preview.trim().split(/\r?\n/).slice(1).map((line) => line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, ''))).find((row) => row[0] === 'x')
    const estimate = coefficientRow ? Number(coefficientRow[1]) : NaN

    const figureRequest = await page.evaluate(({ preview }) => window.vib.chatAI({
      provider: 'deepseek', jsonMode: true, thinking: 'disabled', temperature: 0, maxTokens: 4200,
      messages: [
        { role: 'system', content: '你是科研绘图 Agent。只返回合法 JSON：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"r|python","filename":"fe_result.svg","title":"固定效应结果图","code":"完整代码"}]}。这一步禁止重新估计模型。必须直接读取 VIB_ANALYSIS_CSV 中刚才真实分析生成的 term,estimate,std_error,ci_low,ci_high，画一个简洁的系数+95%CI 科研图，并写入 VIB_OUTPUT_PATH。Python matplotlib 必须保持 SVG 文字可编辑；不要加总标题。' },
        { role: 'user', content: `刚才真实分析表的预览如下，仅用于理解列结构；正式绘图必须读取 VIB_ANALYSIS_CSV：\n${preview.slice(0, 3000)}` },
      ],
    }), { preview: table.preview })
    let figureProposal
    try {
      figureProposal = parseJson(figureRequest.content)
    } catch (error) {
      console.log(JSON.stringify({ figureJsonParseError: String(error), figureRaw: figureRequest.content }, null, 2))
      throw error
    }
    const figureAction = figureProposal.actions?.find((item) => item.type === 'generate-figure')
    if (!figureAction || !/VIB_ANALYSIS_CSV/.test(String(figureAction.code || ''))) throw new Error(`DeepSeek figure action did not reuse analysis artifact: ${figureRequest.content}`)
    const figure = await page.evaluate(({ figureAction, artifacts, metaPath }) => window.vib.runGeneratedFigure({
      ...figureAction, analysisArtifacts: artifacts, analysisMetaPath: metaPath,
    }), { figureAction, artifacts: analysis.artifacts, metaPath: analysis.metaPath })

    const meta = JSON.parse(fs.readFileSync(analysis.metaPath, 'utf8'))
    const figureMeta = JSON.parse(fs.readFileSync(figure.metaPath, 'utf8'))
    const result = {
      deepseekModel: deepseek.model,
      requestedBackend: action.backend,
      repaired,
      analysisError,
      modelSpecExact: exactSpec(action.modelSpec),
      metaModelSpecExact: exactSpec(meta.modelSpec),
      estimate,
      estimatePlausible: Number.isFinite(estimate) && Math.abs(estimate - 1.8) < 0.15,
      analysisArtifacts: analysis.artifacts.map((artifact) => artifact.name),
      analysisTablePreview: table.preview.slice(0, 1000),
      figureBackend: figure.backend,
      figureReadsAnalysisCsv: /VIB_ANALYSIS_CSV/.test(figure.executedCode || figureAction.code),
      figureAnalysisBundled: figureMeta.analysis?.included === true && Array.isArray(figureMeta.analysis.artifacts) && figureMeta.analysis.artifacts.length > 0,
      validSvg: /<svg[\s>]/i.test(figure.content),
    }
    result.passed = result.modelSpecExact && result.metaModelSpecExact && result.estimatePlausible
      && result.figureReadsAnalysisCsv && result.figureAnalysisBundled && result.validSvg
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
