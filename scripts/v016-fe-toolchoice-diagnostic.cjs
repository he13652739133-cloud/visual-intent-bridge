const path = require('node:path')
const { _electron: electron } = require('playwright')

async function main() {
  const root = path.resolve(__dirname, '..')
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const result = await page.evaluate(() => window.vib.chatAI({
      provider: 'deepseek',
      jsonMode: true,
      thinking: 'disabled',
      maxTokens: 5200,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: '只返回一个合法 JSON 对象，不要 Markdown。用户要求真实统计分析并授权使用模拟数据。必须返回 exactly one run-analysis action，dataMode="synthetic"。格式必须是：{"reply":"简短说明","actions":[{"type":"run-analysis","backend":"python","analysisKind":"fixed-effects","dataMode":"synthetic","title":"Synthetic two-way FE","modelSpec":{"dependent":"y","independent":["x"],"fixedEffects":["firm","year"],"clusterBy":["firm"],"standardErrors":"clustered"},"code":"完整可执行 Python 代码"}]}。代码必须用固定随机种子生成 firm/year/x/y 面板数据，完整数据写到 os.environ["VIB_SYNTHETIC_DATA_PATH"]；使用 pandas + statsmodels 估计 y ~ x + C(firm) + C(year)，标准误按 firm 聚类；至少把结果写到 VIB_OUTPUT_CSV 和 VIB_OUTPUT_TEXT。禁止解释为什么不能做，禁止返回 actions=[]。'
        },
        { role: 'user', content: '你自己预设一个 x，然后以 y 为因变量，x 为自变量，控制 firm 和 year 固定效应，标准误按 firm 聚类。' }
      ]
    }))
    console.log(result.content)
  } finally {
    await app.close()
  }
}
main().catch((error) => { console.error(error); process.exit(1) })
