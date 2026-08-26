const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron, chromium } = require('playwright')

function loadEnv(root) {
  const env = { ...process.env }
  const envPath = path.join(root, '.env.local')
  if (!fs.existsSync(envPath)) return env
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    env[key] = value
  }
  return env
}

function endpoint(baseUrl) {
  const clean = String(baseUrl || '').replace(/\/+$/, '')
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

function imageBlock(filePath, detail) {
  const bytes = fs.readFileSync(filePath)
  return {
    type: 'image_url',
    image_url: {
      url: `data:image/png;base64,${bytes.toString('base64')}`,
      ...(detail ? { detail } : {}),
    },
  }
}

async function callChat({ label, apiKey, baseUrl, model, content, maxTokens = 2600, jsonMode = false, deepseekThinking = false }) {
  if (!apiKey) throw new Error(`${label} API key 未配置`)
  const started = Date.now()
  const body = {
    model,
    messages: [{ role: 'user', content }],
    max_tokens: maxTokens,
    stream: false,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    ...(deepseekThinking ? { thinking: { type: 'disabled' } } : {}),
  }
  const response = await fetch(endpoint(baseUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${label} HTTP ${response.status}: ${text.slice(0, 800)}`)
  const json = JSON.parse(text)
  return {
    label,
    model,
    content: json.choices?.[0]?.message?.content || '',
    usage: json.usage || null,
    elapsedMs: Date.now() - started,
    finishReason: json.choices?.[0]?.finish_reason,
  }
}

function parseJson(text) {
  const raw = String(text || '').trim()
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let candidate = fenced?.[1]?.trim() || raw
  const first = candidate.indexOf('{')
  const last = candidate.lastIndexOf('}')
  if (first >= 0 && last > first) candidate = candidate.slice(first, last + 1)
  return JSON.parse(candidate)
}

function scoreObservation(data) {
  const text = JSON.stringify(data).toLowerCase()
  const checks = {
    eventStudy: /事件研究|动态效应|event.?study|coefficient/.test(text),
    noTitle: data.has_title === false || /无标题|没有标题|no title/.test(text),
    xMinusOne: Number(data.x_reference_line) === -1 || /x[^0-9-]*-1|参考期[^0-9-]*-1/.test(text),
    yZero: Number(data.y_zero_line) === 0 || data.y_zero_line === true || /y[^0-9]*0|零线/.test(text),
    redSeries: /红|red|maroon|8b0000/.test(String(data.point_color || '').toLowerCase()) && /红|red|maroon|8b0000/.test(String(data.line_color || '').toLowerCase()),
    blueTicks: /蓝|blue|3b64a5/.test(String(data.axis_tick_color || '').toLowerCase()),
    ciBars: /whisker|t-shaped|置信区间|误差棒|error.?bar|confidence|cap/.test(String(data.ci_style || '').toLowerCase()),
    lightGrid: /浅灰|light.?gray|eeeeee/.test(String(data.grid || '').toLowerCase()),
    border: /边框|border|panel.*frame/.test(text),
    xRange: /-5[^0-9]{0,20}5|x.*-5.*5/.test(text),
  }
  return { checks, score: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length }
}

function extractScore(text) {
  const raw = String(text || '')
  const direct = Array.from(raw.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*10/gi))
  if (direct.length) return Number(direct.at(-1)[1])
  const labeled = Array.from(raw.matchAll(/(?:完成度|评分|得分|score)[^0-9]{0,24}(\d+(?:\.\d+)?)/gi))
  return labeled.length ? Number(labeled.at(-1)[1]) : null
}

async function renderSvg(svgPath, pngPath) {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 })
    const svg = fs.readFileSync(svgPath, 'utf8')
    await page.setContent(`<html><body style="margin:0;background:white;display:grid;place-items:center;min-height:100vh">${svg}</body></html>`)
    await page.locator('svg').first().screenshot({ path: pngPath })
  } finally {
    await browser.close()
  }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const env = loadEnv(root)
  const qwen = {
    label: 'Qwen3-VL-Plus',
    apiKey: env.DASHSCOPE_API_KEY,
    baseUrl: env.VISION_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: env.VISION_MODEL && /^qwen/i.test(env.VISION_MODEL) ? env.VISION_MODEL : 'qwen3-vl-plus',
  }
  const deepseekVision = {
    label: 'DeepSeek-V4-Flash-Vision-Exp',
    apiKey: env.DEEPSEEK_API_KEY,
    baseUrl: env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    model: 'deepseek-v4-flash-vision-exp',
  }
  const deepseekText = {
    label: 'DeepSeek-V4-Flash',
    apiKey: env.DEEPSEEK_API_KEY,
    baseUrl: env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
    model: env.DEEPSEEK_MODEL || 'deepseek-v4-flash',
  }
  const referenceSvg = path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
  if (!fs.existsSync(referenceSvg)) throw new Error(`reference SVG missing: ${referenceSvg}`)
  const testDir = path.join(root, 'demo', 'output', 'v016-deepseek-vision-onechain-live')
  fs.mkdirSync(testDir, { recursive: true })
  const referencePng = path.join(testDir, 'reference.png')
  await renderSvg(referenceSvg, referencePng)

  const observePrompt = `你看到的是一张科研事件研究/动态效应系数图。请只依据图片提取可见事实，并只返回 JSON：
{"chart_type":"","has_title":false,"x_range":"","y_range":"","x_reference_line":null,"y_zero_line":null,"point_color":"","line_color":"","ci_style":"","axis_tick_color":"","grid":"","panel_border":"","font_and_spacing":"","uncertain":[]}
重点识别：是否有整图标题、x轴范围、垂直参考线具体位于哪一期、水平零线、点/连线颜色、95%CI形式、坐标刻度文字颜色、主网格、边框。看不清就写 uncertain，不要猜研究结论。`

  const [qwenObsRaw, dsObsRaw] = await Promise.all([
    callChat({ ...qwen, content: [{ type: 'text', text: observePrompt }, imageBlock(referencePng)], maxTokens: 1400, jsonMode: true }),
    callChat({ ...deepseekVision, content: [{ type: 'text', text: observePrompt }, imageBlock(referencePng, 'original')], maxTokens: 1400, jsonMode: true, deepseekThinking: true }),
  ])
  const qwenObs = parseJson(qwenObsRaw.content)
  const dsObs = parseJson(dsObsRaw.content)
  const qwenFactScore = scoreObservation(qwenObs)
  const dsFactScore = scoreObservation(dsObs)

  const generationContract = `目标：生成另一张同类型事件研究系数图，时期 -6 到 7，参考期 -1，点估计 + 95%CI，数据走势必须与参考图不同。视觉上尽量迁移参考图，但不能复制数据或文字。必须保留真正 SVG <text>；不要整图标题。只返回合法 JSON：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"r","filename":"NAME.svg","code":"完整R代码"}]}。R代码必须使用 ggplot2 + svglite，并写入 Sys.getenv("VIB_OUTPUT_PATH")。`

  const qwenDsGeneration = await callChat({
    ...deepseekText,
    content: [{ type: 'text', text: `${generationContract}\n\nQwen 对参考图的视觉观察：\n${JSON.stringify(qwenObs, null, 2)}\n\n请输出 filename=qwen_ds_transfer.svg。` }],
    maxTokens: 4200,
    jsonMode: true,
    deepseekThinking: true,
  })
  const dsObsThenDsGeneration = await callChat({
    ...deepseekText,
    content: [{ type: 'text', text: `${generationContract}\n\nDeepSeek Vision 对参考图的结构化视觉观察：\n${JSON.stringify(dsObs, null, 2)}\n\n你不能再看到原图，只能依据以上结构化观察生成。请输出 filename=ds_capsule_transfer.svg。` }],
    maxTokens: 4200,
    jsonMode: true,
    deepseekThinking: true,
  })
  const dsOnechainGeneration = await callChat({
    ...deepseekVision,
    content: [
      { type: 'text', text: `${generationContract}\n\n你现在直接看参考图，不经过另一个视觉模型。请同时完成视觉理解和绘图代码规划，输出 filename=ds_vision_onechain.svg。` },
      imageBlock(referencePng, 'original'),
    ],
    maxTokens: 4200,
    jsonMode: true,
    deepseekThinking: true,
  })
  const qwenDsAction = (parseJson(qwenDsGeneration.content).actions || []).find((item) => item.type === 'generate-figure')
  const dsCapsuleAction = (parseJson(dsObsThenDsGeneration.content).actions || []).find((item) => item.type === 'generate-figure')
  const dsOnechainAction = (parseJson(dsOnechainGeneration.content).actions || []).find((item) => item.type === 'generate-figure')
  if (!qwenDsAction?.code) throw new Error('Qwen→DS did not produce runnable R action')
  if (!dsCapsuleAction?.code) throw new Error('DS Vision→DS capsule did not produce runnable R action')
  if (!dsOnechainAction?.code) throw new Error('DS Vision one-chain did not produce runnable R action')

  const app = await electron.launch({ args: ['.'], cwd: root })
  let qwenDsRun
  let dsCapsuleRun
  let dsOnechainRun
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    qwenDsRun = await page.evaluate((action) => window.vib.runGeneratedFigure(action), qwenDsAction)
    dsCapsuleRun = await page.evaluate((action) => window.vib.runGeneratedFigure(action), dsCapsuleAction)
    dsOnechainRun = await page.evaluate((action) => window.vib.runGeneratedFigure(action), dsOnechainAction)
  } finally {
    await app.close()
  }
  if (qwenDsRun?.code !== 0) throw new Error(`Qwen→DS R failed: ${qwenDsRun?.stderr || qwenDsRun?.stdout}`)
  if (dsCapsuleRun?.code !== 0) throw new Error(`DS capsule R failed: ${dsCapsuleRun?.stderr || dsCapsuleRun?.stdout}`)
  if (dsOnechainRun?.code !== 0) throw new Error(`DS one-chain R failed: ${dsOnechainRun?.stderr || dsOnechainRun?.stdout}`)

  const qwenDsPng = path.join(testDir, 'qwen-ds.png')
  const dsCapsulePng = path.join(testDir, 'ds-capsule.png')
  const dsOnechainPng = path.join(testDir, 'ds-onechain.png')
  await renderSvg(qwenDsRun.outputPath, qwenDsPng)
  await renderSvg(dsCapsuleRun.outputPath, dsCapsulePng)
  await renderSvg(dsOnechainRun.outputPath, dsOnechainPng)

  const reviewPrompt = (name) => `下面第1张图是参考图，第2张图是候选图“${name}”。候选任务明确要求：时期范围改为 -6 到 7、数据走势与参考图不同，因此绝对不能因 x 轴范围、数据点数量、数据走势不同而扣分；文字内容/语言也不要求复制。只比较应该迁移的视觉语言和任务约束：同图型结构、x=-1参考线的位置与样式、y=0零线的位置与样式、点与连线的颜色/粗细、95%CI端帽、字体与字号层级、刻度文字颜色、网格、边框、留白。最后必须给出“完成度 X/10”，并列出最明显的3个真正视觉差距。`
  async function crossReview(candidatePath, name) {
    const content = [{ type: 'text', text: reviewPrompt(name) }, imageBlock(referencePng), imageBlock(candidatePath)]
    const [qwenReview, dsReview] = await Promise.all([
      callChat({ ...qwen, content, maxTokens: 1800 }),
      callChat({ ...deepseekVision, content: [{ type: 'text', text: reviewPrompt(name) }, imageBlock(referencePng, 'original'), imageBlock(candidatePath, 'original')], maxTokens: 1800, deepseekThinking: true }),
    ])
    const qwenScore = extractScore(qwenReview.content)
    const dsScore = extractScore(dsReview.content)
    return {
      qwen: { score: qwenScore, elapsedMs: qwenReview.elapsedMs, usage: qwenReview.usage, text: qwenReview.content },
      deepseekVision: { score: dsScore, elapsedMs: dsReview.elapsedMs, usage: dsReview.usage, text: dsReview.content },
      meanScore: qwenScore !== null && dsScore !== null ? Number(((qwenScore + dsScore) / 2).toFixed(2)) : null,
    }
  }

  const qwenDsReview = await crossReview(qwenDsPng, 'Qwen观察→DeepSeek生成')
  const dsCapsuleReview = await crossReview(dsCapsulePng, 'DeepSeek Vision观察→风格胶囊→DeepSeek生成')
  const dsOnechainReview = await crossReview(dsOnechainPng, 'DeepSeek Vision一条龙')
  const qwenDsSvg = fs.readFileSync(qwenDsRun.outputPath, 'utf8')
  const dsCapsuleSvg = fs.readFileSync(dsCapsuleRun.outputPath, 'utf8')
  const dsOnechainSvg = fs.readFileSync(dsOnechainRun.outputPath, 'utf8')

  const result = {
    reference: {
      path: referenceSvg,
      knownGroundTruth: {
        noTitle: true,
        xRange: '-5..5',
        xReferenceLine: -1,
        yZeroLine: 0,
        pointAndLine: '#8B0000',
        axisTickText: '#3b64a5',
        ci: 'vertical errorbar with caps',
        grid: '#EEEEEE major only',
        border: '#333333',
      },
    },
    observation: {
      qwen: { model: qwenObsRaw.model, elapsedMs: qwenObsRaw.elapsedMs, usage: qwenObsRaw.usage, factScore: qwenFactScore, data: qwenObs },
      deepseekVision: { model: dsObsRaw.model, elapsedMs: dsObsRaw.elapsedMs, usage: dsObsRaw.usage, factScore: dsFactScore, data: dsObs },
    },
    generation: {
      qwenThenDeepseek: {
        visualMs: qwenObsRaw.elapsedMs,
        generationMs: qwenDsGeneration.elapsedMs,
        generationUsage: qwenDsGeneration.usage,
        outputPath: qwenDsRun.outputPath,
        editableText: /<text[\s>]/i.test(qwenDsSvg),
        review: qwenDsReview,
      },
      deepseekVisionCapsuleThenDeepseek: {
        visualMs: dsObsRaw.elapsedMs,
        generationMs: dsObsThenDsGeneration.elapsedMs,
        generationUsage: dsObsThenDsGeneration.usage,
        outputPath: dsCapsuleRun.outputPath,
        editableText: /<text[\s>]/i.test(dsCapsuleSvg),
        review: dsCapsuleReview,
      },
      deepseekVisionOnechain: {
        visualAndGenerationMs: dsOnechainGeneration.elapsedMs,
        generationUsage: dsOnechainGeneration.usage,
        outputPath: dsOnechainRun.outputPath,
        editableText: /<text[\s>]/i.test(dsOnechainSvg),
        review: dsOnechainReview,
      },
    },
  }
  result.passed = qwenFactScore.score >= 6 && dsFactScore.score >= 6
    && result.generation.qwenThenDeepseek.editableText
    && result.generation.deepseekVisionCapsuleThenDeepseek.editableText
    && result.generation.deepseekVisionOnechain.editableText
    && Boolean(qwenDsReview.qwen.text && qwenDsReview.deepseekVision.text && dsCapsuleReview.qwen.text && dsCapsuleReview.deepseekVision.text && dsOnechainReview.qwen.text && dsOnechainReview.deepseekVision.text)
  fs.writeFileSync(path.join(testDir, 'result.json'), JSON.stringify(result, null, 2), 'utf8')
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exitCode = 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
