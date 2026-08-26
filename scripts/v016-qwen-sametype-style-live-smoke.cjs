const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron, chromium } = require('playwright')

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

async function renderSvg(svgPath, pngPath) {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 820 }, deviceScaleFactor: 1.5 })
    const svg = fs.readFileSync(svgPath, 'utf8')
    await page.setContent(`<html><body style="margin:0;background:white;display:grid;place-items:center;min-height:100vh">${svg}</body></html>`)
    await page.locator('svg').first().screenshot({ path: pngPath })
  } finally {
    await browser.close()
  }
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const referenceSvg = path.join(root, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')
  const testDir = path.join(root, 'demo', 'output', 'v016-qwen-sametype-style-live')
  fs.mkdirSync(testDir, { recursive: true })
  const referencePng = path.join(testDir, 'reference.png')
  await renderSvg(referenceSvg, referencePng)

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const observation = await page.evaluate((filePath) => window.vib.inspectReferenceImage({
      filePath,
      prompt: '请分析这张科研图作为视觉参考。严格分成四部分：A. 图型与数据结构（仅同图型可迁移）；B. 跨图型也可迁移的视觉风格（配色、字体、字号层级、线宽、网格、留白、边框、强调方式）；C. 仅当前图型适用、不要跨图型照搬的结构规则；D. 如果生成另一张“同类型科研图”，给出8条可直接执行的视觉参数规则。只描述实际看到的内容，不猜研究结论。',
    }), referencePng)

    const ai = await page.evaluate(({ observation }) => window.vib.chatAI({
      provider: 'deepseek',
      jsonMode: true,
      thinking: 'disabled',
      temperature: 0,
      maxTokens: 2600,
      messages: [
        {
          role: 'system',
          content: '你是科研绘图执行器。参考图与目标图是同一种事件研究/动态效应系数图，因此可以迁移结构与风格，但绝不能复制参考图的数据或文字。只返回JSON：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"r","filename":"sametype_transfer.svg","code":"完整R代码"}]}。R代码必须写入 Sys.getenv("VIB_OUTPUT_PATH")；优先 svglite + ggplot2；使用不同的合成数据；保留真正的SVG文本；不要添加整图标题。',
        },
        {
          role: 'user',
          content: `参考图视觉分析：\n${observation}\n\n请生成另一张事件研究系数图：时期 -6 到 7，参考期 -1；点估计+95%CI；数据走势与参考图不同。尽量严格执行参考图的字体、颜色、字号层级、点线关系、零线、网格、留白、坐标轴与强调方式。`,
        },
      ],
    }), { observation: observation.observation })
    const parsed = parseJson(ai.content)
    const action = (parsed.actions || []).find((item) => item.type === 'generate-figure')
    if (!action?.code) throw new Error('DeepSeek did not return R generation action')
    const run = await page.evaluate((action) => window.vib.runGeneratedFigure(action), action)
    if (run.code !== 0) throw new Error(run.stderr || run.stdout || 'R failed')

    const generatedPng = path.join(testDir, 'generated.png')
    await renderSvg(run.outputPath, generatedPng)
    const review = await page.evaluate(({ filePath, reference }) => window.vib.inspectReferenceImage({
      filePath,
      prompt: `你现在看到的是“新生成的同类型事件研究图”。参考图视觉分析如下：\n${reference}\n\n请比较视觉迁移，不比较数据值。逐项评价：图型结构、字体/字号、颜色、点和置信区间、零线/参考期强调、网格、边框、留白、坐标轴。最后给0-10分“同图型风格迁移完成度”，并指出最明显的3个差距。`,
    }), { filePath: generatedPng, reference: observation.observation })

    const scoreMatch = review.observation.match(/(?:完成度|评分|得分)[^0-9]{0,20}(\d+(?:\.\d+)?)\s*(?:\/|分)/i)
      || review.observation.match(/(\d+(?:\.\d+)?)\s*\/\s*10/)
    const score = scoreMatch ? Number(scoreMatch[1]) : null
    let repaired = null
    if (score === null || score < 9.5) {
      const repairAi = await page.evaluate(({ code, critique }) => window.vib.chatAI({
        provider: 'deepseek',
        jsonMode: true,
        thinking: 'disabled',
        temperature: 0,
        maxTokens: 2600,
        messages: [
          {
            role: 'system',
            content: '你负责根据视觉审查意见修复现有科研绘图代码。用户任务语义优先级高于参考图风格：参考期必须严格按用户指定为 -1。只返回JSON：{"reply":"简短说明","actions":[{"type":"generate-figure","backend":"r","filename":"sametype_transfer_repaired.svg","code":"修复后的完整R代码"}]}。保留不同合成数据，不复制参考图数据。',
          },
          {
            role: 'user',
            content: `原R代码：\n${code}\n\nQwen视觉审查：\n${critique}\n\n请修复审查指出的视觉差距，尤其是：垂直参考线必须位于 x=-1；参考线虚线节奏更接近 dash=3pt/gap=2pt；误差棒端帽更统一。不要改变用户要求的时期范围 -6 到 7。`,
          },
        ],
      }), { code: action.code, critique: review.observation })
      const repairedParsed = parseJson(repairAi.content)
      const repairedAction = (repairedParsed.actions || []).find((item) => item.type === 'generate-figure')
      if (repairedAction?.code) {
        const repairedRun = await page.evaluate((nextAction) => window.vib.runGeneratedFigure(nextAction), repairedAction)
        if (repairedRun.code === 0) {
          const repairedPng = path.join(testDir, 'generated-repaired.png')
          await renderSvg(repairedRun.outputPath, repairedPng)
          const repairedReview = await page.evaluate(({ filePath, reference }) => window.vib.inspectReferenceImage({
            filePath,
            prompt: `这是根据上一轮视觉审查修复后的同类型事件研究图。参考图视觉分析如下：\n${reference}\n\n只比较视觉迁移和任务语义是否执行正确，不比较数据值。重点检查：垂直参考线是否在 x=-1、误差棒端帽、虚线节奏、字体颜色网格留白。最后给0-10分“修复后风格迁移完成度”。`,
          }), { filePath: repairedPng, reference: observation.observation })
          const repairedScoreMatch = repairedReview.observation.match(/(?:完成度|评分|得分)[^0-9]{0,20}(\d+(?:\.\d+)?)\s*(?:\/|分)/i)
            || repairedReview.observation.match(/(\d+(?:\.\d+)?)\s*\/\s*10/)
          repaired = {
            outputPath: repairedRun.outputPath,
            score: repairedScoreMatch ? Number(repairedScoreMatch[1]) : null,
            review: repairedReview.observation,
          }
        }
      }
    }
    const svg = fs.readFileSync(run.outputPath, 'utf8')
    const result = {
      qwenModel: observation.model,
      referenceObservation: observation.observation,
      deepseekModel: ai.model,
      generatedPath: run.outputPath,
      editableText: /<text[\s>]/i.test(svg),
      review: review.observation,
      score,
      repaired,
      passed: Boolean(run.code === 0 && /<svg[\s>]/i.test(svg) && /<text[\s>]/i.test(svg) && review.observation),
    }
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
