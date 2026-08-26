const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function parseJson(text) {
  const raw = String(text || '').trim()
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let candidate = fenced?.[1]?.trim() || raw
  if (!candidate.startsWith('{')) {
    const first = candidate.indexOf('{')
    const last = candidate.lastIndexOf('}')
    if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
  }
  return JSON.parse(candidate)
}

async function observeTarget(page, svgContent) {
  return page.evaluate((content) => window.vib.reviewSvgVision({
    svgContent: content,
    prompt: '只观察这张当前科研图，不知道任何参考图。请准确描述实际可见的：面板数量与网格；每个面板图型/图像类型；面板字母；字体层级；颜色；图例/色条；显微图与统计图混排；留白、对齐、信息密度、裁切或拥挤。不要推断研究结论，不要描述图中不存在的元素。',
  }), svgContent)
}

async function compareObservations(page, referenceObservation, targetObservation) {
  const response = await page.evaluate(({ referenceObservation, targetObservation }) => window.vib.chatAI({
    provider: 'deepseek',
    jsonMode: true,
    thinking: 'disabled',
    temperature: 0,
    maxTokens: 2200,
    messages: [
      {
        role: 'system',
        content: '你是科研图视觉质检器。你不能看图，只比较两份独立视觉观察，绝不能补充观察里没有的元素。本次模式是“只参考风格”：禁止把参考图的面板数量、面板类型、标签文字、坐标轴语义、数据编码方式、显微图数量或图例内容当成目标图必须复现的项目；只比较配色、字体、字号层级、线宽、边框、留白、面板字母、图例组织方式、对齐和信息密度等通用视觉语言。不比较数据值或研究结论。请返回JSON：{"score":0到10,"summary":"一句话","strengths":["..."],"issues":[{"severity":"high|medium|low","area":"...","problem":"...","fix":"..."}],"repairBrief":"只改视觉实现的修正指令"}。参考图只能决定怎么画，不能改变目标图的数据语义或面板内容。',
      },
      { role: 'user', content: `参考图观察：\n${referenceObservation}\n\n当前图观察：\n${targetObservation}` },
    ],
  }), { referenceObservation, targetObservation })
  return { response, parsed: parseJson(response.content) }
}

async function runPythonWithOneRepair(page, action) {
  try {
    return await page.evaluate((payload) => window.vib.runGeneratedFigure(payload), action)
  } catch (error) {
    const message = String(error)
    const repair = await page.evaluate(({ action, message }) => window.vib.chatAI({
      provider: 'deepseek',
      jsonMode: true,
      thinking: 'disabled',
      temperature: 0,
      maxTokens: 5200,
      messages: [
        {
          role: 'system',
          content: '你负责根据真实Python运行错误修复科研绘图代码。只返回JSON：{"reply":"说明","actions":[{"type":"generate-figure","backend":"python","filename":"complex_biology_reference_transfer_repaired.svg","code":"完整修复代码"}]}。不得改变数据生成逻辑、随机种子、变量含义、面板类型或文字语义；只修代码错误并保留原视觉修改。最终SVG写到 os.environ["VIB_OUTPUT_PATH"]。',
        },
        { role: 'user', content: `真实错误：\n${message}\n\n失败代码：\n${action.code}` },
      ],
    }), { action, message })
    const parsed = parseJson(repair.content)
    const fixed = (parsed.actions || []).find((item) => item.type === 'generate-figure')
    if (!fixed?.code) throw error
    return page.evaluate((payload) => window.vib.runGeneratedFigure(payload), fixed)
  }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const testDir = path.join(root, 'demo', 'output', 'v016-complex-biology-python-live')
  fs.mkdirSync(testDir, { recursive: true })
  const referencePath = path.join(testDir, 'pmc-single-cell-reference.jpg')
  const referenceUrl = 'https://cdn.ncbi.nlm.nih.gov/pmc/blobs/0534/10763608/91646fee1b61/nihms-1945426-f0008.jpg'
  const response = await fetch(referenceUrl)
  if (!response.ok) throw new Error(`reference download failed: ${response.status}`)
  fs.writeFileSync(referencePath, Buffer.from(await response.arrayBuffer()))

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')

    const reference = await page.evaluate((filePath) => window.vib.inspectReferenceImage({
      filePath,
      prompt: '这是一张复杂生物医学科研多面板图。请作为视觉设计师拆解，不解释研究结论。分成：A 面板网格与视觉层级；B 每个面板的图型/图像类型；C 配色、字体、字号、面板字母、图例、留白和对齐；D 跨生物科研图可迁移的8条风格规则；E 只属于当前数据结构、不能照搬的内容。特别观察 UMAP/聚类散点、比例图、dot plot、显微图等混排时如何保持统一。',
    }), referencePath)

    const styleCapsuleResult = await page.evaluate((filePath) => window.vib.inspectReferenceImage({
      filePath,
      prompt: '只提取这张科研图的跨图型视觉风格，禁止输出面板数量、网格结构、具体图型名称、数据结构、变量名、样本/基因名或面板内容。只返回JSON：{"palette":["主要离散颜色"],"continuousScales":["连续色阶"],"fontFamily":"字体","fontHierarchy":"字号字重层级","panelLabelStyle":"面板字母风格","axisAndTickStyle":"轴与刻度风格","lineAndPointStyle":"线点粗细风格","gridStyle":"网格风格","borderAndBackground":"边框背景","spacingAndWhitespace":"留白间距节奏","legendAndColorbarStyle":"图例色条组织","emphasisStyle":"强调方式","informationDensity":"信息密度"}。',
    }), referencePath)
    const styleCapsule = parseJson(styleCapsuleResult.observation)

    const ai = await page.evaluate(({ styleCapsule }) => window.vib.chatAI({
      provider: 'deepseek',
      jsonMode: true,
      thinking: 'disabled',
      temperature: 0,
      maxTokens: 5200,
      messages: [
        {
          role: 'system',
          content: '你是生物信息学科研绘图执行器。只返回合法JSON：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"python","filename":"complex_biology_reference_transfer.svg","title":"complex biology transfer","code":"完整Python代码"}]}。使用 numpy + matplotlib，禁止下载外部数据，全部使用固定随机种子生成合成数据。最终SVG必须写到 os.environ["VIB_OUTPUT_PATH"]。本次参考方式是“只参考风格”，这是硬约束：绝对禁止复制参考图的面板数量、面板类型、面板顺序、标签文字、坐标轴语义和数据结构。目标面板结构必须严格固定为6个且只允许A-F：A=UMAP-like多簇散点；B=多样本细胞类型堆叠比例；C=marker gene dot plot（点大小+颜色双编码）；D=合成三通道免疫荧光显微图；E=marker expression heatmap；F=小型组间统计/violin或box风格面板。不得新增第二个UMAP或第7个面板。只能从参考图迁移专业的多面板层级、紧凑留白、字体层级、颜色控制、图例组织、对齐和面板字母系统。不要整图标题。SVG文字要尽量保留为text。',
        },
        {
          role: 'user',
          content: `参考图风格胶囊（不存在任何参考图结构信息）：\n${JSON.stringify(styleCapsule)}\n\n请按上述要求用不同的合成生物数据生成一张新的6面板科研图。目标结构固定为：A UMAP-like散点；B 堆叠比例；C marker dot plot；D 单幅合成三通道免疫荧光图；E expression heatmap；F box/violin组间统计。不得增加、删除、替换或重排这6种面板内容。只迁移风格胶囊里的审美规则。`,
        },
      ],
    }), { styleCapsule })
    const parsed = parseJson(ai.content)
    const generation = (parsed.actions || []).find((item) => item.type === 'generate-figure')
    if (!generation?.code) throw new Error('DeepSeek did not return Python generation code')
    const run = await page.evaluate((action) => window.vib.runGeneratedFigure(action), generation)
    if (run.code !== 0) throw new Error(run.stderr || run.stdout || 'Python failed')

    const targetObservation = await observeTarget(page, run.content)
    const comparison = await compareObservations(page, JSON.stringify(styleCapsule), targetObservation.observation)
    const score = Number(comparison.parsed.score)
    let repaired = null
    if (Number.isFinite(score) && score < 9) {
      const repairAi = await page.evaluate(({ referenceObservation, review, code }) => window.vib.chatAI({
        provider: 'deepseek',
        jsonMode: true,
        thinking: 'disabled',
        temperature: 0,
        maxTokens: 5200,
        messages: [
          {
            role: 'system',
            content: '你负责修正一张Python生物科研多面板图的视觉实现。只返回JSON：{"reply":"说明","actions":[{"type":"generate-figure","backend":"python","filename":"complex_biology_reference_transfer_repaired.svg","code":"完整代码"}]}。本次参考方式仍然是“只参考风格”：必须保持6个面板且A=UMAP、B=堆叠比例、C=dot plot、D=三通道显微图、E=heatmap、F=violin/box，不得新增、删除、交换或替换面板类型。禁止改变随机种子、合成数据生成逻辑、变量含义和文字语义；只可修改布局、字体、字号、颜色、图例、色条、留白、对齐、线宽、面板字母和显微图显示方式。最终SVG写到 os.environ["VIB_OUTPUT_PATH"]。',
          },
          { role: 'user', content: `参考图风格胶囊（无结构信息）：\n${referenceObservation}\n\n视觉质检：\n${JSON.stringify(review)}\n\n当前实际执行代码：\n${code}` },
        ],
      }), { referenceObservation: JSON.stringify(styleCapsule), review: comparison.parsed, code: run.executedCode || generation.code })
      const repairParsed = parseJson(repairAi.content)
      const repairAction = (repairParsed.actions || []).find((item) => item.type === 'generate-figure')
      if (repairAction?.code) {
        const repairRun = await runPythonWithOneRepair(page, repairAction)
        if (repairRun.code !== 0) throw new Error(repairRun.stderr || repairRun.stdout || 'Python repair failed')
        const repairedObservation = await observeTarget(page, repairRun.content)
        const repairedComparison = await compareObservations(page, JSON.stringify(styleCapsule), repairedObservation.observation)
        repaired = {
          outputPath: repairRun.outputPath,
          scriptPath: repairRun.scriptPath,
          editableText: /<text[\s>]/i.test(repairRun.content),
          targetObservation: repairedObservation.observation,
          review: repairedComparison.parsed,
        }
      }
    }
    const result = {
      referenceModel: reference.model,
      referenceElapsedMs: reference.elapsedMs,
      referenceObservation: reference.observation,
      styleCapsule,
      aiModel: ai.model,
      outputPath: run.outputPath,
      scriptPath: run.scriptPath,
      svgBytes: Buffer.byteLength(run.content, 'utf8'),
      editableText: /<text[\s>]/i.test(run.content),
      targetObservationModel: targetObservation.model,
      targetObservationElapsedMs: targetObservation.elapsedMs,
      targetObservation: targetObservation.observation,
      reviewModel: comparison.response.model,
      review: comparison.parsed,
      score,
      repaired,
      passed: run.code === 0 && /<svg[\s>]/i.test(run.content) && /<text[\s>]/i.test(run.content) && targetObservation.observation.length > 80 && Number.isFinite(score),
    }
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
