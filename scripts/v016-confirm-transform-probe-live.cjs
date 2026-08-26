const path = require('node:path')
const { _electron: electron } = require('playwright')
const ROOT = path.resolve(__dirname, '..')

async function main() {
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true }, null, 2))
    const result = await page.evaluate(async () => window.vib.chatAI({
      provider: 'deepseek',
      jsonMode: true,
      thinking: 'disabled',
      maxTokens: 4200,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: '你只负责 Planner 计划中的“数据变换”步骤。必须返回 exactly one transform-data action，禁止 run-analysis、generate-figure、聊天式假执行。dataMode="attached"，代码只读 VIB_DATA_PATH，把新的完整结果写到 VIB_OUTPUT_DATA_PATH，严禁覆盖原始文件。只执行用户要求的数据清洗/去重/缺失处理/字段变换，不要顺手做统计分析或绘图。输入是 CSV/XLSX 时按扩展名正确读取；若有 VIB_DATA_SHEET 要尊重工作表。优先 Python。返回 action 只是准备可执行方案，不等于现在执行；即使用户说等确认/先别执行，也必须返回真实 action，VIB 会用 requireConfirmation gate 阻止确认前执行。只返回合法 JSON。',
        },
        {
          role: 'user',
          content: '用户原话：先给我一个清洗方案：去掉缺失行和重复行，先别执行，等我说可以再做\nPlanner 变换步骤：[{"type":"transform-data","source":"current-data","note":"去掉缺失行和重复行"}]\n是否只准备待确认方案：true\n当前数据格式：csv\n当前工作表：默认/无\n当前字段：x, y',
        },
      ],
    }))
    console.log(JSON.stringify({ model: ds.model, content: result.content }, null, 2))
  } finally { await app.close() }
}
main().catch((error) => { console.error(error); process.exit(1) })
