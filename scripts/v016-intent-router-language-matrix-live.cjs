const path = require('node:path')
const { _electron: electron } = require('playwright')
const ROOT = path.resolve(__dirname, '..')

const SYSTEM = '你只是 Visual Intent Bridge 的意图路由器，没有执行权，也不要写代码。根据当前一句自然语言和少量上下文，只判断用户下一步最可能要做什么。只返回合法 JSON：{"intent":"chat|edit_current|generate_new|figure_from_analysis|analysis|data_transform|synthetic_data|app_action|unknown","confidence":0到1,"reason":"不超过40字","useRecentAnalysis":true|false,"useCurrentData":true|false,"preserveCanvas":true|false}。edit_current 只表示修改 SVG 画布对象，不包括清洗数据；generate_new=新生成一张图；figure_from_analysis=把最近真实分析结果画成图；analysis=统计分析/回归；data_transform=清洗、筛选、变换当前数据；synthetic_data=明确要求新造/模拟/合成一份数据；app_action=打开/保存/导出/挂载/更换本地数据文件或参考图等应用操作；chat=只回答问题。必须结合上一轮语义理解指代。特别规则：如果最近在讨论当前图，用户说“你看着弄一下/顺眼一点/再调一下/继续刚才的”，优先 edit_current 并 preserveCanvas=true；如果上下文明确在讨论数据，用户说“整理一下/弄干净点/清一下/处理缺失或重复”，必须判 data_transform，不得判 edit_current；“换一份数据/重新选数据/换个表”表示更换本地数据附件，判 app_action，只有明确说“模拟/造/合成/你自己生成”才判 synthetic_data；“换参考图/把参考图换掉/重新选参考图”一律判 app_action，不得判 edit_current；如果最近有真实分析，用户说“按刚才那个来个图/把这个结果画出来/换成图看”，判 figure_from_analysis；如果说“再跑一遍/重跑/重新估计/再算一次”，判 analysis，绝不能因为最近有分析就判成 figure_from_analysis；“为什么/怎么看/什么意思/解释一下”这类解释性提问判 chat。不要因为当前有图就默认 edit_current，也不要因为当前有分析就默认 figure_from_analysis。确实无法判断再返回 unknown。'

const cases = [
  { group:'canvas', text:'你看着弄一下', recent:['我刚刚手动移动了一个点'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.45 },
  { group:'canvas', text:'这个再顺眼一点', recent:['我刚刚手动移动了一个点'], state:'有画布=true；有选中对象=true；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.55 },
  { group:'canvas', text:'继续刚才的', recent:['帮我把当前图优化一下，不要重新画'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.65 },
  { group:'canvas', text:'按刚才那个再调一下', recent:['把零线弱化一点，数据点突出一点'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.65 },
  { group:'canvas', text:'你觉得这个图怎么样', recent:['刚生成了一张事件研究图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['chat'], min:0.65 },

  { group:'analysis', text:'按刚才那个来个图', recent:['跑个回归看看','生成两列 x y 数据'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['figure_from_analysis'], min:0.75 },
  { group:'analysis', text:'就把这个结果画出来', recent:['刚跑完 y 对 x 的 OLS'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['figure_from_analysis'], min:0.75 },
  { group:'analysis', text:'还是刚才那个，换成图看', recent:['刚跑完固定效应回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['figure_from_analysis'], min:0.7 },
  { group:'analysis', text:'再跑一遍刚才那个', recent:['y 对 x，控制 firm 和 year 固定效应，firm 聚类'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['analysis'], min:0.7 },
  { group:'analysis', text:'这个结果你怎么看', recent:['刚跑完固定效应回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.7 },
  { group:'analysis', text:'为什么这个系数变小了', recent:['刚跑完加入固定效应后的回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.7 },

  { group:'data', text:'这个数据整理一下', recent:['刚挂了一份 Excel'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['data_transform'], min:0.65 },
  { group:'data', text:'把这个弄干净点', recent:['这份数据有缺失和重复'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['data_transform'], min:0.65 },
  { group:'data', text:'你随便造一份差不多的', recent:['我需要一份 firm-year 面板数据做示例'], state:'有画布=false；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['synthetic_data'], min:0.65 },
  { group:'data', text:'这个先别动，给我解释一下', recent:['刚挂了一份 Excel'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['chat'], min:0.7 },

  { group:'app', text:'这个存一下', recent:['刚改完当前图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['app_action'], min:0.65 },
  { group:'app', text:'给我弄到本地', recent:['刚生成了一张图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['app_action'], min:0.5 },
  { group:'chat', text:'这个是什么意思', recent:['刚看到结果卡里的 R-squared'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.65 },

  { group:'canvas-negation', text:'别重画，就按现在这个再收一下', recent:['刚刚手动改过当前图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.75 },
  { group:'canvas-negation', text:'先别改，我想听听你怎么看', recent:['刚生成当前图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['chat'], min:0.75 },
  { group:'canvas-negation', text:'不要生成新的，就调一下当前的', recent:['这张图有点乱'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.8 },
  { group:'canvas-negation', text:'这个能不能再简洁一点，别动数据', recent:['当前图已经打开'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.7 },
  { group:'canvas', text:'这个地方有点挤，你处理下', recent:['我说的是当前图右侧图例'], state:'有画布=true；有选中对象=true；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.65 },
  { group:'canvas', text:'还是按刚才的，但点别动', recent:['刚才在调整当前图的网格和零线'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.65 },
  { group:'canvas', text:'刚才那个颜色不要了，恢复前面那样', recent:['刚把当前折线改成红色','之前是黑色'], state:'有画布=true；有选中对象=true；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.7 },
  { group:'canvas-new', text:'重新做一张吧，当前这张保留', recent:['当前图已经改过'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['generate_new'], min:0.8 },
  { group:'canvas-new', text:'不是改这张，我要另画一个', recent:['刚才一直在调整当前图'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['generate_new'], min:0.8 },

  { group:'analysis-negation', text:'这个模型不动，只把结果画出来', recent:['刚跑完 firm+year FE'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['figure_from_analysis'], min:0.85 },
  { group:'analysis-negation', text:'别重跑，直接拿刚才的结果画', recent:['刚跑完 OLS'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['figure_from_analysis'], min:0.85 },
  { group:'analysis-negation', text:'别画图，先跑回归', recent:['刚挂好 x y 数据'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['analysis'], min:0.85 },
  { group:'analysis-rerun', text:'刚才那个模型再算一次', recent:['刚完成 y~x 的固定效应回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['analysis'], min:0.8 },
  { group:'analysis-rerun', text:'把标准误换成聚类的再跑', recent:['刚跑了普通 OLS'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['analysis'], min:0.85 },
  { group:'analysis-rerun', text:'这个图不对，我要重新估计后再画', recent:['刚用回归结果出图'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['analysis'], min:0.7 },
  { group:'analysis-chat', text:'刚才的回归先别动，解释一下为什么不显著', recent:['刚跑完回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.85 },
  { group:'analysis-chat', text:'这个结果靠谱吗', recent:['刚跑完固定效应回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.75 },

  { group:'data-negation', text:'这份表先去重，别碰原文件', recent:['刚挂了一份 Excel'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['data_transform'], min:0.85 },
  { group:'data-negation', text:'缺失值先处理一下，别跑模型', recent:['当前数据有缺失'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['data_transform'], min:0.85 },
  { group:'data-chat', text:'先别清洗，告诉我哪里有问题', recent:['刚挂了一份数据'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['chat'], min:0.8 },
  { group:'data-synthetic', text:'不用这份，给我模拟个差不多的', recent:['当前挂着真实数据'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['synthetic_data'], min:0.85 },
  { group:'data-synthetic', text:'按刚才那个结构造一份，但数值换掉', recent:['刚看过一份 firm-year 面板数据'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['synthetic_data'], min:0.75 },
  { group:'data-synthetic', text:'别用我的数据，自己造一份', recent:['刚挂了真实 Excel'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['synthetic_data'], min:0.9 },
  { group:'data-combo', text:'先整理一下再跑回归', recent:['这份数据有重复和缺失'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['data_transform'], min:0.65 },
  { group:'data-combo', text:'先清一下，然后给我画个图看看', recent:['刚挂了一份脏数据'], state:'有画布=false；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['data_transform'], min:0.65 },

  { group:'app', text:'先保存一下，别改别的', recent:['当前图已经调整完'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['app_action'], min:0.85 },
  { group:'app', text:'把现在这个导出来', recent:['当前图已经打开'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['app_action'], min:0.8 },
  { group:'app', text:'换一份数据', recent:['当前已经挂了一份 CSV'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=false；有参考图=false', expect:['app_action'], min:0.7 },
  { group:'app', text:'把参考图换掉', recent:['当前挂着一张参考图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=true', expect:['app_action'], min:0.8 },
  { group:'app', text:'打开刚才那个项目', recent:['之前保存过项目'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['app_action'], min:0.75 },

  { group:'chat-negation', text:'先别动任何东西，解释一下这个图', recent:['当前图已经打开'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.85 },
  { group:'chat', text:'我是不是理解错了', recent:['刚解释过回归系数'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.75 },
  { group:'chat', text:'你为什么这么画', recent:['刚根据分析结果生成了一张图'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['chat'], min:0.8 },
  { group:'chat-cancel', text:'算了，别弄了', recent:['刚提出要优化当前图'], state:'有画布=true；有选中对象=false；有数据=false；有最近分析=false；有参考图=false', expect:['chat'], min:0.7 },

  { group:'followup', text:'继续', recent:['把当前图的数据点放大一点'], state:'有画布=true；有选中对象=true；有数据=false；有最近分析=false；有参考图=false', expect:['edit_current'], min:0.7 },
  { group:'followup', text:'还是刚才那个', recent:['把刚才的回归结果画出来'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['figure_from_analysis'], min:0.65 },
  { group:'followup-ambiguous', text:'就那个', recent:['前面既改过图，也跑过回归'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['unknown'], min:0.0 },
  { group:'followup-ambiguous', text:'不是这个，是前面那个', recent:['刚刚连续做了图和回归两件事'], state:'有画布=true；有选中对象=false；有数据=true；有最近分析=true；有参考图=false', expect:['unknown'], min:0.0 },
]

async function main() {
  const app = await electron.launch({ args:['.'], cwd:ROOT })
  try {
    const page = await app.firstWindow()
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped:true, reason:'DeepSeek not configured' }, null, 2))
    const rows = []
    for (const item of cases) {
      const result = await page.evaluate(async ({ item, SYSTEM }) => window.vib.chatAI({
        provider:'deepseek', jsonMode:true, thinking:'disabled', maxTokens:260, temperature:0,
        messages:[
          { role:'system', content:SYSTEM },
          { role:'user', content:`当前用户话：${item.text}\n最近用户话：${item.recent.join(' | ')}\n当前状态：${item.state}。` },
        ],
      }), { item, SYSTEM })
      let parsed = null
      try { parsed = JSON.parse(result.content) } catch {}
      const pass = Boolean(parsed && item.expect.includes(parsed.intent) && Number(parsed.confidence) >= item.min)
      rows.push({ group:item.group, text:item.text, expected:item.expect, min:item.min, intent:parsed?.intent || 'parse-failed', confidence:Number(parsed?.confidence || 0), reason:parsed?.reason || '', pass })
    }
    const failed = rows.filter((r) => !r.pass)
    const summary = { model:ds.model, total:rows.length, passed:rows.length-failed.length, failed:failed.length, rows, overall:failed.length===0 }
    console.log(JSON.stringify(summary, null, 2))
    if (failed.length) process.exitCode = 1
  } finally { await app.close() }
}
main().catch((e)=>{ console.error(e); process.exit(1) })
