const fs = require('node:fs')
const path = require('node:path')
const { _electron: electron } = require('playwright')
const ROOT = path.resolve(__dirname, '..')
const EVENT_SVG = path.join(ROOT, 'outcome', '2026-08-22_07-09-46-814_event_study_coef_v2', 'event_study_coef_v2.svg')

async function nextOpenFile(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [target] }
    }
  }, filePath)
}

async function main() {
  if (!fs.existsSync(EVENT_SVG)) throw new Error('missing fixture')
  const app = await electron.launch({ args:['.'], cwd:ROOT })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    if (!(await page.getByLabel('新建对话').isVisible())) await page.getByLabel('切换 AI 面板').click()
    await nextOpenFile(app, EVENT_SVG)
    await page.getByRole('button', { name:/打开图/ }).click()
    await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('event_study_coef_v2.svg'))
    const objects = await page.locator('[data-vib-object]').evaluateAll((nodes) => nodes.map((node) => ({
      id: node.getAttribute('data-vib-object'),
      label: node.getAttribute('data-vib-label'),
      role: node.getAttribute('data-vib-role') || node.dataset.vibRole || '',
      tag: node.firstElementChild?.tagName?.toLowerCase() || '',
    })).filter((x) => x.id))
    const result = await page.evaluate(async ({ objects }) => window.vib.chatAI({
      provider:'deepseek', jsonMode:true, thinking:'disabled', maxTokens:2800, temperature:0,
      messages:[
        { role:'system', content:'你只负责 Planner 计划中的“修改当前画布”步骤。必须返回 1–4 个真实可执行 canvas actions，禁止 generate-figure、run-analysis、transform-data、app action。允许 move/resize/style/shape/group/ungroup/split-series/hide/show/lock/unlock/undo/redo/duplicate/align/distribute/z-order/add-text/set-text/add-shape。每条动作可带 targetIds，只能使用用户提供的当前画布对象概览里真实存在的 ID。重要：同一个修改作用于多个对象时，必须合并成“一条 action + 多个 targetIds”，禁止为每个对象复制一条相同 action。用户要求改数据点颜色时，应对真实 point/circle 数据对象做一条 style action，并把所有目标点 ID 放进 targetIds；不要移动它们或修改网格。返回 action 只是准备待确认方案，不等于执行；如果上下文写着 requireConfirmation=true，或用户说“先别动/等我确认/等我说可以”，仍然必须返回真实 actions，VIB 会保证确认前不执行。保持当前画布与人工修改，不整图重生成。只返回合法 JSON：{"reply":"简短说明","actions":[...]}。' },
        { role:'user', content:`用户原话：先告诉我你准备怎么把当前图的数据点改成红色，先别动，等我说可以再改\nPlanner 编辑步骤：[{"type":"edit-current","source":"current-canvas"}]\n是否需要确认后再执行：true\n当前画布对象概览：${JSON.stringify(objects)}` },
      ],
    }), { objects })
    console.log(JSON.stringify({ model:result.model, content:result.content, objectCount:objects.length, pointLike:objects.filter((x)=>x.role==='data' || x.tag==='circle').slice(0,20) }, null, 2))
  } finally { await app.close() }
}
main().catch((e)=>{ console.error(e); process.exit(1) })
