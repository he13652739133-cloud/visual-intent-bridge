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

function sanitizeCapsule(parsed) {
  const clean = (value) => {
    const source = value && typeof value === 'object' ? JSON.stringify(value) : String(value || '')
    return source
    .replace(/\b\d+\s*[x×]\s*\d+\b/gi, '')
    .replace(/(?:UMAP|heatmap|violin|box\s*plot|scatter|stacked\s*bar|dot\s*plot|choropleth|microscopy|map|地图|热图|小提琴图?|箱线图?|散点图?|堆叠柱状图?|点图|显微图)/gi, '')
    .replace(/(?:panel|面板)\s*[A-Z0-9]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 500)
  }
  const list = (value) => Array.isArray(value) ? value.map(clean).filter(Boolean).slice(0, 12) : []
  return {
    palette: list(parsed.palette),
    continuousScales: list(parsed.continuousScales),
    fontFamily: clean(parsed.fontFamily),
    fontHierarchy: clean(parsed.fontHierarchy),
    panelLabelStyle: clean(parsed.panelLabelStyle),
    axisAndTickStyle: clean(parsed.axisAndTickStyle),
    lineAndPointStyle: clean(parsed.lineAndPointStyle),
    gridStyle: clean(parsed.gridStyle),
    borderAndBackground: clean(parsed.borderAndBackground),
    spacingAndWhitespace: clean(parsed.spacingAndWhitespace),
    legendAndColorbarStyle: clean(parsed.legendAndColorbarStyle),
    emphasisStyle: clean(parsed.emphasisStyle),
    informationDensity: clean(parsed.informationDensity),
  }
}

async function observeTarget(page, svgContent) {
  return page.evaluate((content) => window.vib.reviewSvgVision({
    svgContent: content,
    prompt: '只观察这张当前地理/空间科研图，不知道任何参考图。准确描述：面板数量、每个面板实际图型、地图/空间图的经纬或空间表达、配色、字体层级、面板字母、色条/图例、轴线与网格、留白、对齐、信息密度和裁切。不要推断研究结论，不要补充不存在的元素。',
  }), svgContent)
}

async function compareStyle(page, styleCapsule, targetObservation) {
  const response = await page.evaluate(({ styleCapsule, targetObservation }) => window.vib.chatAI({
    provider: 'deepseek',
    jsonMode: true,
    thinking: 'disabled',
    temperature: 0,
    maxTokens: 2200,
    messages: [
      {
        role: 'system',
        content: '你是科研图视觉风格质检器。参考信息只有风格胶囊，绝不存在参考图结构信息。禁止评价或要求目标复制参考图的面板数量、网格拓扑、图型类型、数据结构、地区标签或坐标轴语义；只比较配色、字体、字号层级、线宽、点大小、网格、边框、留白、面板字母、图例/色条组织、强调方式和信息密度。返回JSON：{"score":0到10,"summary":"一句话","strengths":["..."],"issues":[{"severity":"high|medium|low","area":"...","problem":"...","fix":"..."}],"repairBrief":"只改视觉实现的指令"}。',
      },
      { role: 'user', content: `参考图风格胶囊：\n${JSON.stringify(styleCapsule)}\n\n当前图独立观察：\n${targetObservation}` },
    ],
  }), { styleCapsule, targetObservation })
  return { response, review: parseJson(response.content) }
}

async function runWithRepair(page, action) {
  try {
    return await page.evaluate((payload) => window.vib.runGeneratedFigure(payload), action)
  } catch (error) {
    const message = String(error)
    const repaired = await page.evaluate(({ action, message }) => window.vib.chatAI({
      provider: 'deepseek', jsonMode: true, thinking: 'disabled', temperature: 0, maxTokens: 5000,
      messages: [
        { role: 'system', content: '根据真实Python报错修复绘图代码。只返回JSON：{"reply":"说明","actions":[{"type":"generate-figure","backend":"python","filename":"geography_style_repaired.svg","code":"完整代码"}]}。不得改变6个面板的类型、顺序、标题、随机种子或数据逻辑；只修运行错误。最终SVG写到 os.environ["VIB_OUTPUT_PATH"]。' },
        { role: 'user', content: `真实错误：${message}\n\n失败代码：\n${action.code}` },
      ],
    }), { action, message })
    const fixed = (parseJson(repaired.content).actions || []).find((item) => item.type === 'generate-figure')
    if (!fixed?.code) throw error
    return page.evaluate((payload) => window.vib.runGeneratedFigure(payload), fixed)
  }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const testDir = path.join(root, 'demo', 'output', 'v016-geography-style-capsule-live')
  fs.mkdirSync(testDir, { recursive: true })
  const referencePath = path.join(testDir, 'amazon-spatial-reference.jpg')
  const referenceUrl = 'https://cdn.ncbi.nlm.nih.gov/pmc/blobs/e39e/10089587/0eb3e7a05d0a/nwad026fig3.jpg'
  const response = await fetch(referenceUrl)
  if (!response.ok) throw new Error(`reference download failed: ${response.status}`)
  fs.writeFileSync(referencePath, Buffer.from(await response.arrayBuffer()))

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')

    const styleRaw = await page.evaluate((filePath) => window.vib.inspectReferenceImage({
      filePath,
      prompt: '只提取这张科研图的跨图型视觉风格，禁止输出面板数量、行列网格、具体图型名称、地区名、变量名、坐标轴语义或数据结构。只返回JSON：{"palette":["主要离散颜色"],"continuousScales":["连续色阶"],"fontFamily":"字体","fontHierarchy":"字号字重层级","panelLabelStyle":"面板字母风格","axisAndTickStyle":"轴刻度风格","lineAndPointStyle":"线点风格","gridStyle":"网格风格","borderAndBackground":"边框背景","spacingAndWhitespace":"留白间距","legendAndColorbarStyle":"图例色条组织","emphasisStyle":"强调方式","informationDensity":"信息密度"}。',
    }), referencePath)
    const styleCapsule = sanitizeCapsule(parseJson(styleRaw.observation))

    const ai = await page.evaluate((styleCapsule) => window.vib.chatAI({
      provider: 'deepseek', jsonMode: true, thinking: 'disabled', temperature: 0, maxTokens: 5200,
      messages: [
        {
          role: 'system',
          content: '你是空间生态/地理科研绘图执行器。只返回JSON：{"reply":"说明","actions":[{"type":"generate-figure","backend":"python","filename":"geography_style_transfer.svg","title":"geography style transfer","code":"完整Python代码"}]}。只用numpy+matplotlib，固定随机种子20260822，不下载任何外部地理数据。最终SVG写到os.environ["VIB_OUTPUT_PATH"]。必须严格保留以下6个目标面板与2行3列顺序：A Synthetic spatial anomaly（连续栅格空间场）；B Region classes（离散区域分类空间图）；C Station trends（经纬散点，颜色+大小双编码）；D Annual index distributions（年度箱线图）；E Climate–vegetation relationship（散点+拟合线）；F Regional trajectories（三地区年度折线）。不得增加删除替换重排面板。不要整图标题。所有文字必须可编辑。参考信息只含风格，不含结构。',
        },
        { role: 'user', content: `参考图风格胶囊：\n${JSON.stringify(styleCapsule)}\n\n请用完全合成的空间/时间数据生成上述6面板图。只学习风格胶囊中的视觉语言，不猜参考图结构。` },
      ],
    }), styleCapsule)
    const generation = (parseJson(ai.content).actions || []).find((item) => item.type === 'generate-figure')
    if (!generation?.code) throw new Error('DeepSeek did not return geography Python code')
    const run = await runWithRepair(page, generation)
    if (run.code !== 0) throw new Error(run.stderr || run.stdout || 'Python geography generation failed')

    const target = await observeTarget(page, run.content)
    const compared = await compareStyle(page, styleCapsule, target.observation)
    let repaired = null
    if (Number(compared.review.score) < 8.5) {
      const repairAi = await page.evaluate(({ styleCapsule, review, code }) => window.vib.chatAI({
        provider: 'deepseek', jsonMode: true, thinking: 'disabled', temperature: 0, maxTokens: 5200,
        messages: [
          { role: 'system', content: '你负责按视觉质检修正Python地理科研图。只返回JSON：{"reply":"说明","actions":[{"type":"generate-figure","backend":"python","filename":"geography_style_transfer_repaired.svg","code":"完整代码"}]}。禁止改变6个面板的类型、顺序、标题、2行3列拓扑、随机种子、数据逻辑、变量语义；只允许修改颜色、字体、字号、线宽、点大小范围、图例/色条外观、网格、留白、边框和面板字母。最终SVG写到os.environ["VIB_OUTPUT_PATH"]。' },
          { role: 'user', content: `风格胶囊：\n${JSON.stringify(styleCapsule)}\n\n视觉质检：\n${JSON.stringify(review)}\n\n当前代码：\n${code}` },
        ],
      }), { styleCapsule, review: compared.review, code: run.executedCode || generation.code })
      const repairAction = (parseJson(repairAi.content).actions || []).find((item) => item.type === 'generate-figure')
      if (repairAction?.code) {
        const repairRun = await runWithRepair(page, repairAction)
        const repairedTarget = await observeTarget(page, repairRun.content)
        const repairedReview = await compareStyle(page, styleCapsule, repairedTarget.observation)
        repaired = {
          outputPath: repairRun.outputPath,
          editableText: /<text[\s>]/i.test(repairRun.content),
          executedCode: repairRun.executedCode || repairAction.code,
          review: repairedReview.review,
          targetObservation: repairedTarget.observation,
        }
      }
    }

    const requiredTitles = ['Synthetic spatial anomaly', 'Region classes', 'Station trends', 'Annual index distributions', 'Climate–vegetation relationship', 'Regional trajectories']
    const sourceStructurePreserved = requiredTitles.every((title) => String(run.executedCode || generation.code).includes(title))
    const repairedStructurePreserved = !repaired || requiredTitles.every((title) => String(repaired.executedCode || '').includes(title))
    const result = {
      source: 'PMC10089587 Figure 3',
      referenceModel: styleRaw.model,
      styleReferenceElapsedMs: styleRaw.elapsedMs,
      styleCapsule,
      outputPath: run.outputPath,
      editableText: /<text[\s>]/i.test(run.content),
      sourceStructurePreserved,
      targetObservation: target.observation,
      review: compared.review,
      repaired,
      repairedStructurePreserved,
      candidateAccepted: repaired ? Number(repaired.review.score) > Number(compared.review.score) + 0.05 : null,
      passed: run.code === 0 && /<text[\s>]/i.test(run.content) && sourceStructurePreserved && repairedStructurePreserved && Number.isFinite(Number(compared.review.score)),
    }
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
