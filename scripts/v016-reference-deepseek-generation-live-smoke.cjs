const path = require('node:path')
const fs = require('node:fs')
const { _electron: electron } = require('playwright')

function extractJson(text) {
  const raw = String(text || '').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
  return JSON.parse(raw)
}

async function main() {
  const root = path.resolve(__dirname, '..')
  const referencePath = path.join(root, 'demo', 'assets', '6f1e5ca7-dea0-4e86-9fda-b59b98b6adfb.png')
  if (!fs.existsSync(referencePath)) throw new Error('reference image missing')

  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const result = await page.evaluate(async ({ referencePath }) => {
      const vision = await window.vib.inspectReferenceImage({
        filePath: referencePath,
        prompt: '只提取这张科研图的跨图型视觉风格，不复制研究内容或面板结构。简洁描述：主辅配色、字体与字号层级、线点粗细、背景/网格、留白、图例方式、整体信息密度。',
      })
      const ai = await window.vib.chatAI({
        provider: 'deepseek',
        jsonMode: true,
        thinking: 'disabled',
        maxTokens: 5200,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: '你是科研绘图编排器。用户要根据参考图的视觉风格，用你自己构造的预设/合成数据生成一张新科研图。不要复制参考图数据、变量名、研究结论或具体面板结构。只返回合法 JSON：{"reply":"简短中文说明","actions":[{"type":"generate-figure","backend":"python","filename":"reference_style_preset.svg","code":"完整 Python 代码"}]}。必须使用 Python + matplotlib/numpy；最终 SVG 写入 os.environ["VIB_OUTPUT_PATH"]；不要图内总标题；SVG 文字保持为 text。',
          },
          {
            role: 'user',
            content: `用户要求：按照参考图来生成一个数据预设图。\n参考图只允许迁移的风格观察：${vision.observation.slice(0, 5000)}`,
          },
        ],
      })
      return { vision, ai }
    }, { referencePath })

    const parsed = extractJson(result.ai.content)
    const action = (parsed.actions || []).find((item) => item.type === 'generate-figure')
    if (!action) throw new Error(`DeepSeek did not return generate-figure: ${result.ai.content}`)
    const run = await page.evaluate((action) => window.vib.runGeneratedFigure(action), action)
    const summary = {
      qwenProvider: result.vision.provider,
      qwenModel: result.vision.model,
      qwenObservationChars: result.vision.observation.length,
      deepseekProvider: result.ai.provider,
      deepseekModel: result.ai.model,
      hasGenerateAction: Boolean(action),
      backend: action.backend,
      outputPath: run.outputPath,
      svgExists: fs.existsSync(run.outputPath),
      scriptExists: fs.existsSync(run.scriptPath),
      svgValid: /<svg[\s>]/i.test(run.content || ''),
      editableText: /<text\b/i.test(run.content || ''),
    }
    summary.passed = Boolean(summary.qwenProvider && summary.deepseekProvider && summary.hasGenerateAction && summary.svgExists && summary.scriptExists && summary.svgValid && summary.editableText)
    console.log(JSON.stringify(summary, null, 2))
    if (!summary.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
