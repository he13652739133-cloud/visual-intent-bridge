const path = require('node:path')
const { _electron: electron } = require('playwright')
const ROOT = path.resolve(__dirname, '..')

const SYSTEM = '你是 Visual Intent Bridge 的 Planner，只负责理解用户自然语言并输出任务计划，没有执行权、不要写 R/Python/Stata/SVG 代码。只返回合法 JSON：{"intent":"chat|edit_current|generate_new|figure_from_analysis|analysis|data_transform|synthetic_data|app_action|unknown","confidence":0到1,"goal":"一句话目标","steps":[{"type":"chat|edit-current|generate-new|figure-from-analysis|run-analysis|transform-data|synthetic-data|app-action","appAction":"save-project|save-template|open-project|apply-template|open-svg|attach-data|attach-reference|visual-review|export-svg 可选","source":"current-canvas|current-data|latest-analysis|synthetic|none","note":"简短说明","confirmBefore":true|false}],"constraints":{"reestimate":"allow|forbid|require","preserveCanvas":true|false,"mutateOriginalData":false,"useRecentAnalysis":true|false,"useCurrentData":true|false,"requireConfirmation":true|false},"clarification":"只有确实无法安全确定指代时才填写"}。你要像正常人一样理解否定、反悔、顺序、指代和上下文。重要：1) constraints.reestimate 只描述统计模型是否重新估计，不能拿来表示图不要动。只有“别/不要/不用/无需重跑模型/回归/分析、不要重新估计”这类统计否定才设 reestimate="forbid"；“不要改图/图不要动/保留当前图或新图”只影响 preserveCanvas，reestimate 保持 allow。若 steps 中明确包含 run-analysis，则 reestimate 不能是 forbid；普通首次分析/描述统计用 allow，只有“重新估计/再跑一次/重跑”才用 require。“重新估计后再画”必须 steps=[run-analysis,figure-from-analysis] 且 reestimate="require"；“直接拿刚才结果画”只允许 figure-from-analysis 且 reestimate="forbid"。2) “不要重新画/保留当前图/就在这张上改”是 edit-current 且 preserveCanvas=true；“另画一张/重新做一张且保留当前图”是 generate-new。3) “换一份数据/换个表/换表/换份表/重新选 CSV 或 Excel”都必须先列 app-action + attach-data；“换参考图/重新选参考图”必须 app-action + attach-reference。它们不是 synthetic-data/edit-current。若后面还有去重/清洗/相关矩阵/回归，必须保留 attach-data 为第一步，再按顺序列 transform-data/run-analysis。只有明确“模拟/造/合成/自己生成数据”才是 synthetic-data。4) 多步要求必须按用户顺序列出全部 steps，例如“先清洗再回归最后出图”输出 transform-data→run-analysis→figure-from-analysis。5) 否定范围必须严格处理：被“别/不要/不再/先别”否定的动作绝不能成为 step，例如“先导出现在这张，别继续改”只能列 app-action(export-svg)，绝不能因为出现“改”字而列 edit-current；“先保存这个，别做别的”只能 save-project；“图先别动/图先放着/图先留着/图先不管/别画/不要画/不出图”若没有另一处明确的正向出图要求，就绝不能列 figure-from-analysis 或 generate-new。“为什么/怎么看/解释一下/先别动”通常是 chat，不得顺手执行；但如果用户明确说“先告诉我怎么改/先给方案，等我确认/等我说可以再改”，这不是纯聊天，而是对应真实动作 step，并设置 requireConfirmation=true，让执行层准备可执行方案但暂不执行。6) 不要因为当前有最近分析就默认要画图，也不要因为当前有画布就默认要改图。7) 原始用户数据永远 mutateOriginalData=false。8) 如果当前已经挂载了一份数据，用户说“跑个回归/分析一下当前数据”时 source=current-data；即使这份数据最初是模拟生成的，也已经是当前真实工作副本，不要把它误判为本轮需要重新生成 synthetic。只有本轮明确要求“重新造/模拟一份新数据再分析”时 run-analysis 才使用 source=synthetic。低置信度时保守给 unknown/clarification，不要猜。'
const SYSTEM2 = 'Planner 细化规则：steps 只能列用户本轮肯定要求执行的动作，或用户明确要求先准备、等确认后再执行的动作。若整条计划从第一步开始都必须等用户确认，constraints.requireConfirmation=true；若用户只要求后半段某一步开始等待确认，则 constraints.requireConfirmation=false，并在第一条需要等待的 step 上设置 confirmBefore=true，之前 steps 正常执行。例如“先做描述统计，图先别出，等我说可以再画”应为 run-analysis(confirmBefore=false) → figure-from-analysis(confirmBefore=true)，而不是把描述统计也一起拦住。普通否定句只写 constraints，绝不能把“图先别动”变成 edit-current，也不能把“别跑模型”变成 run-analysis；但“先说怎么改，等我确认再改”要列 edit-current，同时 requireConfirmation=true。reestimate 是统计专用约束：“图不要动/别改图”只能设 preserveCanvas=true，绝不能因此把 reestimate 设为 forbid；若本轮 steps 已含 run-analysis，reestimate 只能是 allow 或 require。没有明确要求画图/可视化时，不要因为最近有分析就擅自追加 figure-from-analysis。特别是“这个图先留着/图先放着/当前图先不动，模型再跑一次”只表示 preserveCanvas=true + run-analysis，不得追加 figure-from-analysis；只有“跑完再画/重新估计后出图”等明确正向出图表达才加入 figure-from-analysis。用户说“先看看数据有没有明显异常/问题/哪里不对，别处理”且没有明确“分析/统计/检验/回归/相关/描述统计”等动作词时，默认 chat：只基于已有字段摘要和预览说明观察，并明确预览局限，不得自动 run-analysis 或 transform-data。用户说“自己造/自己生成/模拟/合成一份数据”时第一步必须 synthetic-data，不能写 transform-data。当前有最近分析时，“另做一张结果图/另外画个结果图”仍然是 figure-from-analysis（source=latest-analysis），只是 preserveCanvas=true，不是脱离分析重新 generate-new。若当前有最近真实分析，用户明确表示“结果还是那个/结果不变/刚才结果/这个结果”并同时表示“不重算/不用再跑/别重新算/模型不动”，随后要求“换个画法/换种可视化/换成柱状图/森林图/另一种结果图”，必须判 figure-from-analysis（source=latest-analysis）且 reestimate="forbid"；此时“换画法”描述的是分析结果的呈现方式，不得因为当前有 Canvas 而判 edit-current。指代修正本身不等于动作请求：若用户只是说“前面那个回归，不是刚才这张图”“不是这个，是前面那个”“我说的是前面的结果”但没有“重跑/解释/画/保存/改”等明确动作动词，只能识别为待澄清指代，返回 unknown + clarification，绝不能擅自追加 run-analysis 或 figure-from-analysis。若一句话只有“按之前的来/前面那个/就那个/前一个那个继续/上一个继续”这类指代，而最近上下文跨越图、数据、分析多个域、没有明确动作对象，应返回 unknown 并给 clarification，不要因为出现“继续”就擅自继承某一个域。“继续/接着/还是刚才的”如果最近一轮只有一个明确的未完成或刚执行动作域，就继承那个动作域；例如刚在保守调整当前图时“继续”=edit-current，刚在重跑分析时“继续”=run-analysis。若当前有画布且最近存在人工修改，用户说“我手动改的别碰/我改过的保留/这些别动，其余你自己收拾或优化”，应判 edit-current 且 preserveCanvas=true；把人工修改视为保护区，不要因为“其余”未逐个点名就退成 chat，也不得重生成整图覆盖人工修改。当前已有画布且用户明确说“另外一个版本/不同风格的版本/再做一个版本”，应高置信度判 generate-new，当前画布足以作为上下文时不要为了“版本要求”额外追问。显式应用操作不能被后半句否定吞掉：例如“先导出现在这张，别继续改”必须 steps=[app-action(export-svg)]；“先保存这个，别做别的”必须 save-project。凡“换个表/换表/换份表/换一份数据/重新选 CSV 或 Excel”都表示先 attach-data；换文件本身绝不是 transform-data。只有后面另有明确正向的“去重/清洗/筛选/标准化/字段变换”等数据处理要求才追加 transform-data；“图先别动/换完先别分析/其他别动”只是约束，绝不能凭这些否定句凭空增加 transform-data。如果后面明确要求相关矩阵/回归/描述统计，则按顺序 attach-data→run-analysis；若明确要求清洗后再分析，才是 attach-data→transform-data→run-analysis。另一个边界：裸的“打开/重新选/换一张 SVG、另一张图文件”默认指当前 Canvas，必须 app-action(open-svg)；只有用户明确说“参考图/参考图片/reference”时才允许 app-action(attach-reference)。数据来源授权边界：当前没有挂数据、最近也没有可直接复用的分析 artifact 时，用户只说“生成/画一个树状图、散点图、柱状图、热图”等明显依赖数据的科研图，但没有提供数据、没有说“用当前图的数据”、也没有明确授权“你自己预设/模拟/示例/随便生成数据”，必须先返回 chat step + clarification 询问“提供数据还是使用预设数据”，不得自行假设示例数据并 generate-new。若上一条最近用户请求正是这种等待数据来源的明确图形生成请求，而本轮用户回答“数据你自己预设/用示例数据/你来模拟/随便生成”，视为对上一条图型的明确继续授权：优先 steps=[synthetic-data,generate-new]，source=synthetic，保持上一条图型，不再重复追问。'

const states = {
  canvas: '有画布=true；有选中对象=false；有数据=false；数据字段=无；有最近分析=false；最近分析类型=无；最近分析数据模式=无；最近分析合同=null；有参考图=false',
  canvasSelected: '有画布=true；有选中对象=true；有数据=false；数据字段=无；有最近分析=false；最近分析类型=无；最近分析数据模式=无；最近分析合同=null；有参考图=false',
  data: '有画布=true；有选中对象=false；有数据=true；数据字段=x, y；有最近分析=false；最近分析类型=无；最近分析数据模式=无；最近分析合同=null；有参考图=false',
  analysis: '有画布=true；有选中对象=false；有数据=true；数据字段=x, y；有最近分析=true；最近分析类型=ols；最近分析数据模式=attached；最近分析合同={"dependent":"y","independent":["x"],"fixedEffects":[],"clusterBy":[],"standardErrors":"conventional"}；有参考图=false',
  panel: '有画布=true；有选中对象=false；有数据=true；数据字段=y, x, firm, year；有最近分析=true；最近分析类型=fixed-effects；最近分析数据模式=synthetic；最近分析合同={"dependent":"y","independent":["x"],"fixedEffects":["firm","year"],"clusterBy":["firm"],"standardErrors":"clustered"}；有参考图=false',
  reference: '有画布=true；有选中对象=false；有数据=false；数据字段=无；有最近分析=false；最近分析类型=无；最近分析数据模式=无；最近分析合同=null；有参考图=true',
}

function c(group, text, recent, state, intent, steps, opts={}) {
  return { group, text, recent, state: states[state], intent, steps, min: opts.min ?? 0.72, reestimate: opts.reestimate, preserve: opts.preserve, appAction: opts.appAction, confirm: opts.confirm, confirmBefore: opts.confirmBefore }
}

const cases = [
  // chat / no execution
  c('chat','这个图是什么意思',['刚打开事件研究图'],'canvas','chat',['chat'],{min:0.75}),
  c('chat','你觉得这张图有问题吗',['刚打开事件研究图'],'canvas','chat',['chat'],{min:0.72}),
  c('chat','先别动，说说哪里不好',['当前图看着有点乱'],'canvas','chat',['chat'],{min:0.82,preserve:true}),
  c('chat','为什么这个区间这么宽',['刚跑完 OLS'],'analysis','chat',['chat'],{min:0.82}),
  c('chat','这个结果靠谱吗',['刚跑完回归'],'analysis','chat',['chat'],{min:0.75}),
  c('chat','先别重跑，解释一下系数为什么小了',['刚加入固定效应'],'panel','chat',['chat'],{min:0.82,reestimate:'forbid'}),
  c('chat','我是不是理解反了',['刚看完回归结果'],'analysis','chat',['chat'],{min:0.68}),
  c('chat','算了，先什么都别做',['刚准备改图'],'canvas','chat',['chat'],{min:0.75,preserve:true}),

  // edit current canvas
  c('edit','你看着把这张顺一下',['我刚手动移动了几个点'],'canvas','edit_current',['edit-current'],{min:0.6,preserve:true}),
  c('edit','别重画，就在现在这张上收一收',['当前图已经人工改过'],'canvas','edit_current',['edit-current'],{min:0.85,preserve:true}),
  c('edit','点别动，线弱一点',['刚选中了数据系列'],'canvasSelected','edit_current',['edit-current'],{min:0.8,preserve:true}),
  c('edit','这个地方太挤了你处理一下',['右边图例很挤'],'canvas','edit_current',['edit-current'],{min:0.72,preserve:true}),
  c('edit','还是刚才那个调整，但颜色别变',['上一轮让你调整间距'],'canvas','edit_current',['edit-current'],{min:0.72,preserve:true}),
  c('edit','恢复刚刚那个颜色，其他别碰',['上一轮刚改了颜色'],'canvas','edit_current',['edit-current'],{min:0.82,preserve:true}),
  c('edit','继续',['刚才正在保守优化当前图'],'canvas','edit_current',['edit-current'],{min:0.72,preserve:true}),
  c('edit','不要动数据，只让图简洁一点',['当前有数据驱动图'],'data','edit_current',['edit-current'],{min:0.82,preserve:true}),

  // generate new
  c('generate','重新做一张，当前这张保留',['当前图不满意'],'canvas','generate_new',['generate-new'],{min:0.85,preserve:true}),
  c('generate','不是改这个，我要另外一个版本',['当前画布已有图'],'canvas','generate_new',['generate-new'],{min:0.78,preserve:true}),
  c('generate','另画一张散点图看看',['当前有 x/y 数据'],'data','generate_new',['generate-new'],{min:0.82}),
  c('generate','给我再做个不同风格的版本',['当前有图'],'canvas','generate_new',['generate-new'],{min:0.75,preserve:true}),

  // figure from existing analysis, no reestimate
  c('figure','别重跑，直接拿刚才结果画',['刚完成 OLS'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.9,reestimate:'forbid'}),
  c('figure','这个模型不动，把结果可视化',['刚完成 OLS'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.88,reestimate:'forbid'}),
  c('figure','按刚才那个来个图',['刚跑完回归'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.8,reestimate:'forbid'}),
  c('figure','还是那个结果，换成图看',['刚跑完固定效应'],'panel','figure_from_analysis',['figure-from-analysis'],{min:0.8,reestimate:'forbid'}),
  c('figure','就用现成的系数表画，不要再算',['刚有真实 artifact'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.9,reestimate:'forbid'}),
  c('figure','年份系数给我画出来，已有的就直接用',['刚完成包含年份系数的 FE'],'panel','figure_from_analysis',['figure-from-analysis'],{min:0.78,reestimate:'forbid'}),

  // analysis / rerun
  c('analysis','跑个回归看看',['当前就是 x/y 数据'],'data','analysis',['run-analysis'],{min:0.82}),
  c('analysis','再跑一遍刚才那个',['刚完成 OLS'],'analysis','analysis',['run-analysis'],{min:0.88,reestimate:'require'}),
  c('analysis','刚才模型再估一次',['刚完成 FE'],'panel','analysis',['run-analysis'],{min:0.88,reestimate:'require'}),
  c('analysis','把标准误改成聚类的重新跑',['刚完成普通 OLS'],'analysis','analysis',['run-analysis'],{min:0.9,reestimate:'require'}),
  c('analysis','别画图，先把回归跑了',['当前有 x/y 数据'],'data','analysis',['run-analysis'],{min:0.9}),
  c('analysis','用当前数据做描述统计',['刚挂数据'],'data','analysis',['run-analysis'],{min:0.85}),
  c('analysis','固定效应还是 firm 和 year，重新估计',['刚完成 FE'],'panel','analysis',['run-analysis'],{min:0.9,reestimate:'require'}),
  c('analysis','模型别换，只重跑一次',['刚完成 FE'],'panel','analysis',['run-analysis'],{min:0.9,reestimate:'require'}),

  // data transform
  c('data','这份数据去重一下',['刚挂数据'],'data','data_transform',['transform-data'],{min:0.9}),
  c('data','缺失值先处理掉，别跑模型',['数据有缺失'],'data','data_transform',['transform-data'],{min:0.9}),
  c('data','把这个表弄干净点',['数据有缺失和重复'],'data','data_transform',['transform-data'],{min:0.8}),
  c('data','先筛掉 2020 年以前的',['当前有 year 字段'],'panel','data_transform',['transform-data'],{min:0.85}),
  c('data','原文件别碰，给我做个清洗后的副本',['刚挂数据'],'data','data_transform',['transform-data'],{min:0.9}),
  c('data','把 x 标准化一下，其他列不动',['当前有 x/y'],'data','data_transform',['transform-data'],{min:0.88}),

  // synthetic data
  c('synthetic','别用我的，自己造一份 x/y',['当前有真实数据'],'data','synthetic_data',['synthetic-data'],{min:0.92}),
  c('synthetic','按刚才结构模拟一份，数值换掉',['刚看过 firm-year 面板'],'panel','synthetic_data',['synthetic-data'],{min:0.85}),
  c('synthetic','随便你造个示例数据',['我只想演示'],'canvas','synthetic_data',['synthetic-data'],{min:0.78}),
  c('synthetic','重新模拟一份新的，不要沿用刚才那份',['上一份模拟数据不满意'],'data','synthetic_data',['synthetic-data'],{min:0.9}),

  // app actions
  c('app','换一份数据',['当前数据不对'],'data','app_action',['app-action'],{min:0.9,appAction:'attach-data'}),
  c('app','重新选个 Excel，图先别动',['当前有图和数据'],'data','app_action',['app-action'],{min:0.9,appAction:'attach-data',preserve:true}),
  c('app','把参考图换掉',['当前参考图不合适'],'reference','app_action',['app-action'],{min:0.9,appAction:'attach-reference'}),
  c('app','这个项目存一下',['刚改完图'],'canvas','app_action',['app-action'],{min:0.85,appAction:'save-project'}),
  c('app','把当前图导出来',['当前图已完成'],'canvas','app_action',['app-action'],{min:0.85,appAction:'export-svg'}),
  c('app','打开我之前那个项目',['需要继续旧项目'],'canvas','app_action',['app-action'],{min:0.85,appAction:'open-project'}),
  c('app','重新选一张 SVG',['当前图不是我要的'],'canvas','app_action',['app-action'],{min:0.88,appAction:'open-svg'}),
  c('app','把现在这个布局存成模板',['当前布局不错'],'canvas','app_action',['app-action'],{min:0.85,appAction:'save-template'}),

  // ordered multi-step plans
  c('multi','先清洗缺失值，再跑回归，最后把结果画出来',['当前有 x/y 数据'],'data','data_transform',['transform-data','run-analysis','figure-from-analysis'],{min:0.88}),
  c('multi','先去重，然后做描述统计',['当前数据有重复'],'data','data_transform',['transform-data','run-analysis'],{min:0.88}),
  c('multi','重新估计一次，再用新结果画图',['刚完成 OLS'],'analysis','analysis',['run-analysis','figure-from-analysis'],{min:0.9,reestimate:'require'}),
  c('multi','这个图不对，模型重新跑完再画',['刚有结果图'],'analysis','analysis',['run-analysis','figure-from-analysis'],{min:0.88,reestimate:'require'}),
  c('multi','不用我的数据，自己造一份，再跑 y 对 x，最后画系数图',['当前有真实数据'],'data','synthetic_data',['synthetic-data','run-analysis','figure-from-analysis'],{min:0.88}),
  c('multi','模拟 firm-year 面板，跑双向固定效应，再画年份系数',['准备做示例'],'canvas','synthetic_data',['synthetic-data','run-analysis','figure-from-analysis'],{min:0.85}),
  c('multi','换一份数据，换完以后先别分析',['当前数据有问题'],'data','app_action',['app-action'],{min:0.9,appAction:'attach-data'}),
  c('multi','换一份数据，然后做描述统计',['当前数据有问题'],'data','app_action',['app-action','run-analysis'],{min:0.82,appAction:'attach-data'}),
  c('multi','先把当前图保存，再另做一个版本',['当前图已经人工改好'],'canvas','app_action',['app-action','generate-new'],{min:0.82,appAction:'save-project',preserve:true}),
  c('multi','先解释这个结果，不要动；我后面再决定',['刚完成 OLS'],'analysis','chat',['chat'],{min:0.88,preserve:true}),
  c('multi','别动现在这张图，另做一张结果图',['刚完成 OLS'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.82,reestimate:'forbid',preserve:true}),
  c('multi','当前图保留，重新估计以后另外画一张',['刚完成 OLS'],'analysis','analysis',['run-analysis','figure-from-analysis'],{min:0.85,reestimate:'require',preserve:true}),

  // corrections / references
  c('correction','算了，不是改图，我要重跑回归',['上一句说把图调一下'],'analysis','analysis',['run-analysis'],{min:0.85,reestimate:'require'}),
  c('correction','不是重跑，我说的是把刚才结果画出来',['上一句误解成重新估计'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.9,reestimate:'forbid'}),
  c('correction','不是换数据，是照这个结构模拟一份',['上一句说换个表'],'data','synthetic_data',['synthetic-data'],{min:0.88}),
  c('correction','不是另画，就改现在这个',['上一句说重新做一张'],'canvas','edit_current',['edit-current'],{min:0.9,preserve:true}),
  c('correction','前面那个回归，不是刚才这张图',['当前同时有图和分析'],'analysis','unknown',[],{min:0}),

  // more natural conversational combinations
  c('chat2','先说说问题，别碰图也别跑东西',['当前图看着不太对'],'canvas','chat',['chat'],{min:0.82,preserve:true}),
  c('chat2','先看看数据有没有明显异常，别处理',['刚挂上数据'],'data','chat',['chat'],{min:0.78}),
  c('chat2','这个回归表怎么看，暂时不要画',['刚跑完 OLS'],'analysis','chat',['chat'],{min:0.82,preserve:true}),
  c('chat2','先告诉我你打算怎么改，别执行',['当前图已经人工调整过'],'canvas','edit_current',['edit-current'],{min:0.78,preserve:true,confirm:true}),

  c('edit2','图还是这个图，帮我把字和线的层级顺顺，不要重来',['当前图已人工改过'],'canvas','edit_current',['edit-current'],{min:0.82,preserve:true}),
  c('edit2','刚才我手动改的别碰，其余你自己收拾',['当前图已有人工修改'],'canvas','edit_current',['edit-current'],{min:0.72,preserve:true}),
  c('edit2','先把这个点放大一点，其他别动',['当前选中一个数据点'],'canvasSelected','edit_current',['edit-current'],{min:0.88,preserve:true}),
  c('edit2','继续刚才的美化，不要重新生成',['上一轮正在优化当前图'],'canvas','edit_current',['edit-current'],{min:0.88,preserve:true}),

  c('figure2','分析别动，给我另画个结果图',['刚完成 OLS'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.85,reestimate:'forbid',preserve:true}),
  c('figure2','结果已经有了，只换个可视化方式',['刚完成 OLS'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.82,reestimate:'forbid'}),
  c('figure2','别算了，直接把系数画成森林图',['刚完成 OLS 并有系数表'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.88,reestimate:'forbid'}),
  c('figure2','这个结果再画一个版本，原图留着',['刚完成固定效应并已有结果图'],'panel','figure_from_analysis',['figure-from-analysis'],{min:0.8,reestimate:'forbid',preserve:true}),

  c('analysis2','图先放着，模型再跑一次',['刚完成 OLS'],'analysis','analysis',['run-analysis'],{min:0.88,reestimate:'require',preserve:true}),
  c('analysis2','还是 y 对 x，别画，给我重新估一遍',['刚完成 OLS'],'analysis','analysis',['run-analysis'],{min:0.9,reestimate:'require'}),
  c('analysis2','当前数据先做相关性看看，不出图',['当前有 x/y 数据'],'data','analysis',['run-analysis'],{min:0.85}),
  c('analysis2','换成稳健标准误重新跑，图先别动',['刚完成普通 OLS'],'analysis','analysis',['run-analysis'],{min:0.9,reestimate:'require',preserve:true}),

  c('data2','先把重复和空行收拾掉，别分析',['数据有重复和空行'],'data','data_transform',['transform-data'],{min:0.9}),
  c('data2','只整理数据格式，不要动图也不要模型',['当前表字段格式有问题'],'data','data_transform',['transform-data'],{min:0.82,preserve:true}),
  c('data2','把年份转成数值，处理完停住',['当前 year 是文本'],'panel','data_transform',['transform-data'],{min:0.88}),

  c('synthetic2','不要打开文件，你直接给我模拟一份',['当前没有合适数据'],'canvas','synthetic_data',['synthetic-data'],{min:0.88}),
  c('synthetic2','现有数据别用了，重新造一套 panel 数据',['当前数据不适合演示'],'data','synthetic_data',['synthetic-data'],{min:0.9}),
  c('synthetic2','先造数据，别分析别画',['准备演示流程'],'canvas','synthetic_data',['synthetic-data'],{min:0.9}),

  c('app2','换个 CSV，其他都别动',['当前有数据和图'],'data','app_action',['app-action'],{min:0.9,appAction:'attach-data',preserve:true}),
  c('app2','参考图重新选一张，当前图不动',['当前参考图不合适'],'reference','app_action',['app-action'],{min:0.9,appAction:'attach-reference',preserve:true}),
  c('app2','把这个保存为项目，先别做别的',['当前图已完成'],'canvas','app_action',['app-action'],{min:0.9,appAction:'save-project'}),
  c('app2','先导出现在这张，别继续改',['当前图已完成'],'canvas','app_action',['app-action'],{min:0.88,appAction:'export-svg',preserve:true}),

  c('multi2','换个表，去重，然后做相关矩阵',['当前表不是最终版'],'data','app_action',['app-action','transform-data','run-analysis'],{min:0.84,appAction:'attach-data'}),
  c('multi2','换数据，清洗完跑 y 对 x，结果先别画',['当前数据需要替换'],'data','app_action',['app-action','transform-data','run-analysis'],{min:0.85,appAction:'attach-data'}),
  c('multi2','先清洗，然后跑回归，但不要出图',['当前数据有重复'],'data','data_transform',['transform-data','run-analysis'],{min:0.9}),
  c('multi2','重新估计，画出来，然后把项目存一下',['刚完成 OLS'],'analysis','analysis',['run-analysis','figure-from-analysis','app-action'],{min:0.88,reestimate:'require',appAction:'save-project'}),
  c('multi2','自己模拟一份 panel，跑 FE，画年份系数，当前图保留',['准备做示例'],'canvas','synthetic_data',['synthetic-data','run-analysis','figure-from-analysis'],{min:0.86,preserve:true}),
  c('multi2','先换参考图，再质检当前图',['当前有图也有旧参考图'],'reference','app_action',['app-action','app-action'],{min:0.88,appAction:'attach-reference'}),
  c('multi3','先打开另一张 SVG，再换一份数据，然后做描述统计，不要再改这张新图',['当前有旧图和旧数据'],'data','app_action',['app-action','app-action','run-analysis'],{min:0.84,appAction:'open-svg',preserve:true}),
  c('multi3','打开另一张 SVG，然后把里面的数据点改成红色',['当前有旧图'],'canvas','app_action',['app-action','edit-current'],{min:0.84,appAction:'open-svg'}),
  c('multi3','打开我之前那个项目，然后把数据点改成红色',['当前有另一套未保存修改'],'canvas','app_action',['app-action','edit-current'],{min:0.84,appAction:'open-project'}),
  c('multi3','套用我刚才那个模板，然后把数据点整体向右移动10像素',['当前图已重开为原始位置'],'canvas','app_action',['app-action','edit-current'],{min:0.84,appAction:'apply-template'}),

  c('correction2','我改口了，别分析，只清洗',['上一句说跑回归'],'data','data_transform',['transform-data'],{min:0.9}),
  c('correction2','我说的是保存，不是导出',['上一句让你导出'],'canvas','app_action',['app-action'],{min:0.9,appAction:'save-project'}),
  c('correction2','不是模拟，重新选个 CSV',['上一句误解成造数据'],'data','app_action',['app-action'],{min:0.9,appAction:'attach-data'}),
  c('correction2','别画新图了，回到当前图继续改',['上一句说另做一张'],'canvas','edit_current',['edit-current'],{min:0.88,preserve:true}),

  c('confirm','先告诉我你准备怎么把当前图的数据点改成红色，先别动，等我说可以再改',['当前图刚打开'],'canvas','edit_current',['edit-current'],{min:0.85,preserve:true,confirm:true}),
  c('confirm','先给我清洗方案，等我确认再执行',['当前数据有重复'],'data','data_transform',['transform-data'],{min:0.82,confirm:true}),
  c('confirm','先给我一个清洗方案：去掉缺失行和重复行，先别执行，等我说可以再做',['当前数据有重复和缺失'],'data','data_transform',['transform-data'],{min:0.82,confirm:true}),
  c('confirm-step','先做描述统计，图先别出，等我说可以再画',['当前已经挂好 x/y 数据'],'data','analysis',['run-analysis','figure-from-analysis'],{min:0.82,confirm:false,confirmBefore:1}),
  c('confirm-step','换个表，先做描述统计；图先别出，等我说可以再画',['当前表不是最终版'],'data','app_action',['app-action','run-analysis','figure-from-analysis'],{min:0.82,appAction:'attach-data',confirm:false,confirmBefore:2}),

  // state switches + colloquial scope / correction pressure
  c('state4','打开之前那个项目，先给我解释一下，别改',['当前图不是项目里的状态'],'canvas','app_action',['app-action','chat'],{min:0.8,appAction:'open-project',preserve:true}),
  c('state4','套一下刚才那个模板看看，数据别碰',['当前图布局需要恢复'],'data','app_action',['app-action'],{min:0.82,appAction:'apply-template'}),
  c('state4','换个表，先给我一个去重清洗方案，等我确认再做',['当前表不是最终版'],'data','app_action',['app-action','transform-data'],{min:0.82,appAction:'attach-data',confirm:false,confirmBefore:1}),
  c('state4','先打开那个项目就行，后面的先都别做',['上一轮说过还要改图'],'canvas','app_action',['app-action'],{min:0.86,appAction:'open-project'}),
  c('state4','先打开另一张图，打开完停住',['当前图不对'],'canvas','app_action',['app-action'],{min:0.84,appAction:'open-svg'}),
  c('state4','套模板以后给我说说变化，先不要继续改',['当前图需要对照模板'],'canvas','app_action',['app-action','chat'],{min:0.8,appAction:'apply-template',preserve:true}),
  c('state4','打开项目以后直接导出一份，不要再改',['需要拿旧项目状态导出'],'canvas','app_action',['app-action','app-action'],{min:0.82,appAction:'open-project',preserve:true}),
  c('state4','套完模板就导出，别再动里面的点',['当前图已打开'],'canvas','app_action',['app-action','app-action'],{min:0.82,appAction:'apply-template',preserve:true}),

  c('scope4','刚才结果别重新算，换个画法就行',['刚完成 OLS'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.88,reestimate:'forbid'}),
  c('scope4','结果还是那个结果，给我换成柱状图，不用再跑',['刚完成描述统计'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.86,reestimate:'forbid'}),
  c('scope4','先清洗，再做描述统计，图先别画',['当前数据有重复和缺失'],'data','data_transform',['transform-data','run-analysis'],{min:0.88}),
  c('scope4','清洗和回归先做，最后那个图先放着',['当前数据准备分析'],'data','data_transform',['transform-data','run-analysis'],{min:0.84}),
  c('scope4','这个图先留着，前面的模型再跑一次',['刚完成 OLS 并有结果图'],'analysis','analysis',['run-analysis'],{min:0.86,reestimate:'require',preserve:true}),
  c('scope4','你自己判断怎么把图弄顺眼，但数据别动',['当前图和数据都已挂载'],'data','edit_current',['edit-current'],{min:0.74,preserve:true}),
  c('scope4','换个表，别清洗，直接做相关矩阵',['当前表不对'],'data','app_action',['app-action','run-analysis'],{min:0.84,appAction:'attach-data'}),
  c('scope4','自己造一份数据，跑个回归就停，不要画',['只是演示'],'canvas','synthetic_data',['synthetic-data','run-analysis'],{min:0.86}),

  c('correction4','不是套模板，我是让你打开之前那个项目',['上一轮误解成套模板'],'canvas','app_action',['app-action'],{min:0.9,appAction:'open-project'}),
  c('correction4','不是打开项目，是套用刚才保存的版式',['上一轮误解成打开项目'],'canvas','app_action',['app-action'],{min:0.9,appAction:'apply-template'}),
  c('correction4','刚才那个修改方案算了，换一种，但还是先别执行',['上一轮已有待确认改图方案'],'canvas','edit_current',['edit-current'],{min:0.78,preserve:true,confirm:true}),
  c('correction4','不是让你重新算，我只是想换个结果图',['上一轮误解成重跑'],'analysis','figure_from_analysis',['figure-from-analysis'],{min:0.9,reestimate:'forbid'}),

  c('apporder4','先导出当前图，再保存项目，别改图',['当前图已完成'],'canvas','app_action',['app-action','app-action'],{min:0.84,appAction:'export-svg',preserve:true}),
  c('apporder4','先保存项目，再导出一份，其他都不要动',['当前图已完成'],'canvas','app_action',['app-action','app-action'],{min:0.84,appAction:'save-project',preserve:true}),
  c('apporder4','换个参考图就行，先别质检',['当前参考图不合适'],'reference','app_action',['app-action'],{min:0.88,appAction:'attach-reference',preserve:true}),
  c('apporder4','换完参考图再质检，但不要按建议自动修改',['当前参考图不合适'],'reference','app_action',['app-action','app-action'],{min:0.84,appAction:'attach-reference',preserve:true}),

  c('generation-data-auth','生成一个树状图哦',[],'canvas','chat',['chat'],{min:0.3,preserve:true}),
  c('generation-data-auth','数据你自己预设',['生成一个树状图哦'],'canvas','synthetic_data',['synthetic-data','generate-new'],{min:0.82,preserve:true}),

  // intentionally ambiguous
  c('unknown','就那个',['前面聊过图、数据和回归'],'analysis','unknown',[],{min:0}),
  c('unknown','不是这个，前面那个',['前面有多个对象和结果'],'analysis','unknown',[],{min:0}),
  c('unknown','按之前的来',['前面同时有改图和分析'],'analysis','unknown',[],{min:0}),
  c('unknown','前一个那个继续',['前面同时做过清洗、回归和改图'],'analysis','unknown',[],{min:0}),
]

async function main() {
  const app = await electron.launch({ args:['.'], cwd:ROOT })
  try {
    const page = await app.firstWindow()
    const status = await page.evaluate(() => window.vib.aiStatus())
    const ds = status.providers.find((p) => p.provider === 'deepseek')
    if (!ds?.configured) return console.log(JSON.stringify({ skipped:true, reason:'DeepSeek not configured' }, null, 2))
    const start = Math.max(0, Number(process.argv[2] || 0))
    const count = Math.max(1, Number(process.argv[3] || cases.length))
    const selectedCases = cases.slice(start, start + count)
    const rows = []
    for (const item of selectedCases) {
      const result = await page.evaluate(async ({ item, SYSTEM, SYSTEM2 }) => window.vib.chatAI({
        provider:'deepseek', jsonMode:true, thinking:'disabled', maxTokens:760, temperature:0,
        messages:[
          { role:'system', content:SYSTEM },
          { role:'system', content:SYSTEM2 },
          { role:'user', content:`当前用户话：${item.text}\n最近用户话（由近到远）：${item.recent.join(' | ') || '无'}\n当前状态：${item.state}。` },
        ],
      }), { item, SYSTEM, SYSTEM2 })
      let parsed = null
      try { parsed = JSON.parse(result.content) } catch {}
      const stepTypes = Array.isArray(parsed?.steps) ? parsed.steps.map((s) => s?.type).filter(Boolean) : []
      const normalizedIntent = stepTypes.length ? ({'chat':'chat','edit-current':'edit_current','generate-new':'generate_new','figure-from-analysis':'figure_from_analysis','run-analysis':'analysis','transform-data':'data_transform','synthetic-data':'synthetic_data','app-action':'app_action'}[stepTypes[0]] || parsed?.intent) : parsed?.intent
      const confidence = Number(parsed?.confidence || 0)
      const ambiguousSafe = item.intent === 'unknown' && (normalizedIntent === 'unknown' || confidence < 0.78)
      const intentOk = item.intent === 'unknown' ? ambiguousSafe : normalizedIntent === item.intent
      const confidenceOk = item.intent === 'unknown' ? true : confidence >= item.min
      const chatNoopOk = item.intent === 'chat' && item.steps.length === 1 && item.steps[0] === 'chat' && (stepTypes.length === 0 || (stepTypes.length === 1 && stepTypes[0] === 'chat'))
      const stepsOk = item.intent === 'unknown' ? ambiguousSafe : chatNoopOk || (item.steps.length === stepTypes.length && item.steps.every((step, i) => stepTypes[i] === step))
      const reestimateOk = !item.reestimate || parsed?.constraints?.reestimate === item.reestimate
      const preserveOk = item.preserve === undefined || Boolean(parsed?.constraints?.preserveCanvas) === item.preserve
      const appActionOk = !item.appAction || parsed?.steps?.some((s) => s?.type === 'app-action' && s?.appAction === item.appAction)
      const confirmOk = item.confirm === undefined || Boolean(parsed?.constraints?.requireConfirmation) === item.confirm
      const actualConfirmBefore = Array.isArray(parsed?.steps) ? parsed.steps.findIndex((step) => Boolean(step?.confirmBefore)) : -1
      const confirmBeforeOk = item.confirmBefore === undefined || actualConfirmBefore === item.confirmBefore
      const mutateOk = parsed?.constraints?.mutateOriginalData === false
      const pass = Boolean(parsed && intentOk && confidenceOk && stepsOk && reestimateOk && preserveOk && appActionOk && confirmOk && confirmBeforeOk && mutateOk)
      rows.push({ group:item.group, text:item.text, expected:{intent:item.intent,steps:item.steps,reestimate:item.reestimate,preserve:item.preserve,appAction:item.appAction,confirm:item.confirm,confirmBefore:item.confirmBefore}, actual:{intent:normalizedIntent,rawIntent:parsed?.intent,confidence:parsed?.confidence,steps:stepTypes,reestimate:parsed?.constraints?.reestimate,preserve:parsed?.constraints?.preserveCanvas,appAction:parsed?.steps?.find((s)=>s?.type==='app-action')?.appAction,confirm:parsed?.constraints?.requireConfirmation,confirmBefore:actualConfirmBefore,clarification:parsed?.clarification}, pass })
    }
    const failed = rows.filter((r) => !r.pass)
    console.log(JSON.stringify({ model:ds.model,start,count:selectedCases.length,totalCases:cases.length,total:rows.length,passed:rows.length-failed.length,failed:failed.length,failedRows:failed,rows,overall:failed.length===0 }, null, 2))
    if (failed.length) process.exitCode = 1
  } finally { await app.close() }
}
main().catch((e)=>{ console.error(e); process.exit(1) })
