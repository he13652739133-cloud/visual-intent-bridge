const { _electron: electron } = require('playwright')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '..')

async function main() {
  const app = await electron.launch({ args: ['.'], cwd: ROOT })
  try {
    const page = await app.firstWindow()
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped: true }))
    const cases = [
      { text:'你看着弄一下', recent:['这张图我刚手动改了一个点'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false' },
      { text:'按刚才那个来个图', recent:['跑个回归看看','生成两列预测数据 x 和 y，100 行，随便你生成'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false' },
      { text:'为什么这个置信区间这么宽？', recent:['按刚才那个来个图','跑个回归看看'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false' },
    ]
    const out = []
    for (const item of cases) {
      const result = await page.evaluate(async ({ item }) => window.vib.chatAI({
        provider:'deepseek', jsonMode:true, thinking:'disabled', maxTokens:260, temperature:0,
        messages:[
          { role:'system', content:'你只是 Visual Intent Bridge 的意图路由器，没有执行权，也不要写代码。根据当前一句自然语言和少量上下文，只判断用户下一步最可能要做什么。只返回合法 JSON：{"intent":"chat|edit_current|generate_new|figure_from_analysis|analysis|data_transform|synthetic_data|app_action|unknown","confidence":0到1,"reason":"不超过40字","useRecentAnalysis":true|false,"useCurrentData":true|false,"preserveCanvas":true|false}。edit_current=在当前画布做增量修改；generate_new=新生成一张图；figure_from_analysis=把最近真实分析结果画成图；analysis=统计分析/回归；data_transform=清洗、筛选、变换当前数据；synthetic_data=新造一份模拟数据；app_action=打开/保存/导出/挂数据等应用操作；chat=只回答问题。必须结合上一轮语义理解“按刚才那个来/继续弄/这个处理一下”等指代。不要因为当前有图就默认 edit_current，也不要因为当前有分析就默认 figure_from_analysis。置信度低时返回 unknown。' },
          { role:'user', content:`当前用户话：${item.text}\n最近用户话：${item.recent.join(' | ')}\n当前状态：${item.state}。` },
        ]
      }), { item })
      out.push({ text:item.text, content:result.content })
    }
    console.log(JSON.stringify(out, null, 2))
  } finally { await app.close() }
}
main().catch((e)=>{ console.error(e); process.exit(1) })
