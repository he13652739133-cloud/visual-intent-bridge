const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron, chromium } = require('playwright')

function parseJsonObject(text) {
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

async function renderSvgToPng(svgPath, pngPath) {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 820 }, deviceScaleFactor: 1.5 })
    const svg = fs.readFileSync(svgPath, 'utf8')
    await page.setContent(`<html><body style="margin:0;background:white;display:grid;place-items:center;min-height:100vh">${svg}</body></html>`)
    const figure = page.locator('svg').first()
    await figure.screenshot({ path: pngPath })
  } finally {
    await browser.close()
  }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const sourceSvg = path.join(root, 'demo', 'assets', 'fig3a.svg')
  const testDir = path.join(root, 'demo', 'output', 'v016-qwen-deepseek-r-live')
  fs.mkdirSync(testDir, { recursive: true })
  const sourcePng = path.join(testDir, 'fig3a-reference.png')
  await renderSvgToPng(sourceSvg, sourcePng)

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')

    const status = await page.evaluate(async () => ({
      vision: await window.vib.visionStatus(),
      ai: await window.vib.aiStatus(),
    }))
    const deepseek = status.ai.providers.find((item) => item.provider === 'deepseek')
    if (!status.vision.qwenConfigured) throw new Error('Qwen Vision is not configured')
    if (!deepseek?.configured) throw new Error('DeepSeek is not configured')

    const referenceObservation = await page.evaluate(async (filePath) => {
      return window.vib.inspectReferenceImage({
        filePath,
        prompt: '请把这张科研图当作“视觉参考”，只描述你实际看见的设计与图表结构，不要猜数据来源。重点给出：1）整体布局与面板结构；2）主图类型与坐标轴；3）颜色体系；4）文字层级；5）图例/标注/留白；6）最值得迁移到另一张科研图的5条视觉规则。请用简洁中文。',
      })
    }, sourcePng)

    const generation = await page.evaluate(async ({ observation }) => {
      return window.vib.chatAI({
        provider: 'deepseek',
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 2600,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你是科研绘图执行器。根据“视觉参考观察”迁移视觉语言，但不要复制参考图的数据或文本内容。只返回一个合法JSON对象：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"r","filename":"reference_transfer.svg","code":"完整R代码"}]}。R代码必须写入 Sys.getenv("VIB_OUTPUT_PATH")；优先使用 svglite + ggplot2；禁止网络访问；使用代码内自带的合成数据；不要放 Figure 编号或整图总标题；输出必须是可编辑 SVG。',
          },
          {
            role: 'user',
            content: `视觉参考观察：\n${observation}\n\n任务：生成一张数据内容完全不同的科研图，用合成数据做“政策冲击前后动态效应”系数图（时期 -5 到 6，点估计 + 95%置信区间 + 0线），尽量迁移参考图的布局密度、配色克制度、字号层级、留白与标注风格。`,
          },
        ],
      })
    }, { observation: referenceObservation.observation })

    const parsed = parseJsonObject(generation.content)
    const action = (parsed.actions || []).find((item) => item.type === 'generate-figure')
    if (!action?.code) throw new Error(`DeepSeek did not return executable generation action: ${generation.content}`)

    const run = await page.evaluate(async (action) => window.vib.runGeneratedFigure(action), action)
    if (run.code !== 0 || !run.outputPath || !fs.existsSync(run.outputPath)) {
      throw new Error(run.stderr || run.stdout || 'R generation failed')
    }

    const generatedPng = path.join(testDir, 'reference-transfer.png')
    await renderSvgToPng(run.outputPath, generatedPng)
    const critique = await page.evaluate(async ({ filePath, reference }) => {
      return window.vib.inspectReferenceImage({
        filePath,
        prompt: `这是根据另一张科研参考图生成的新图。参考图的视觉观察如下：\n${reference}\n\n请只根据你实际看到的新图，评估：哪些视觉规则迁移成功、哪些没有成功；重点看布局密度、配色、字号层级、留白、坐标轴/标注。最后给一个0-10的“风格迁移完成度”评分。`,
      })
    }, { filePath: generatedPng, reference: referenceObservation.observation })

    const svgText = fs.readFileSync(run.outputPath, 'utf8')
    const result = {
      qwen: {
        provider: referenceObservation.provider,
        model: referenceObservation.model,
        elapsedMs: referenceObservation.elapsedMs,
        observation: referenceObservation.observation,
      },
      deepseek: {
        model: generation.model,
        reply: parsed.reply || '',
        generated: Boolean(action?.code),
      },
      r: {
        code: run.code,
        outputPath: run.outputPath,
        scriptPath: run.scriptPath,
        hasSvg: /<svg[\s>]/i.test(svgText),
        hasEditableText: /<text[\s>]/i.test(svgText),
      },
      qwenReview: {
        elapsedMs: critique.elapsedMs,
        observation: critique.observation,
      },
    }
    result.passed = Boolean(
      result.qwen.observation && result.deepseek.generated && result.r.code === 0 && result.r.hasSvg && result.r.hasEditableText && result.qwenReview.observation
    )
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
