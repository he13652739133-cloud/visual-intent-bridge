const { chromium } = require('playwright')
const fs = require('node:fs')

function largeSvg(label, shift = 0) {
  const cols = 100, gap = 6, count = 5000, w = 680, h = 400
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="18">${label}</text>`]
  for (let i = 0; i < count; i++) {
    const x = 35 + (i % cols) * gap + (i === 0 ? shift : 0)
    const y = 55 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 } })
  page.setDefaultTimeout(30000)
  const SVG1 = largeSvg('V=1.2')
  const SVG2 = largeSvg('V=9.9', 12)

  await page.addInitScript(({ SVG1, SVG2 }) => {
    const original = { filePath: 'D:/private/original.csv', name: 'original.csv', format: 'csv', columns: ['year','value'], stats: [{name:'year',type:'number',missing:0,distinct:2},{name:'value',type:'number',missing:0,distinct:2}], rowCount:2, sampled:false, rows:[[2020,1.2],[2021,2.5]] }
    const linked = { ...original, filePath: 'D:/mock/job1/source-data.csv', name: 'source-data.csv' }
    const updated = { ...linked, rows:[[2020,'9.9'],[2021,2.5]] }
    const linked2 = { ...updated, filePath: 'D:/mock/job2/source-data.csv' }
    window.__runs = []
    window.__updates = []
    window.__chatCalls = []
    window.vib = {
      discoverTools: async () => [{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({}),
      installPackages: async () => ({ code:0, stdout:'', stderr:'' }),
      readPreferences: async () => ({ version:1, rules:[] }),
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (payload) => ({ version:1, ...payload }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
      openDataTable: async () => original,
      readDataTablePath: async (p) => p.includes('job2') ? linked2 : linked,
      updateDataCells: async (payload) => { window.__updates.push(payload); return updated },
      chatAI: async (payload) => {
        window.__chatCalls.push(JSON.parse(JSON.stringify(payload)))
        const system = (payload.messages || []).filter((m) => m.role === 'system').map((m) => String(m.content || '')).join('\n')
        if (system.includes('只负责理解用户自然语言并输出任务计划')) {
          return { provider:'deepseek', model:'mock', content: JSON.stringify({ intent:'generate_new', confidence:0.98, goal:'用当前数据生成大型散点图', steps:[{ type:'generate-new', source:'current-data' }], constraints:{ reestimate:'allow', preserveCanvas:true, mutateOriginalData:false, useRecentAnalysis:false, useCurrentData:true, requireConfirmation:false }, clarification:'' }) }
        }
        return { provider:'deepseek', model:'mock', content: JSON.stringify({ reply:'生成大型数据图。', actions:[{ type:'generate-figure', backend:'python', filename:'large_data.svg', code:'import os\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf=pd.read_csv(os.environ["VIB_DATA_PATH"])\nfig,ax=plt.subplots()\nax.scatter(df["year"],df["value"])\nfig.savefig(os.environ["VIB_OUTPUT_PATH"],format="svg")\nplt.close(fig)\n' }] }) }
      },
      runGeneratedFigure: async (payload) => {
        window.__runs.push(payload)
        const second = window.__runs.length > 1
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:second?'D:/mock/job2/large_data.svg':'D:/mock/job1/large_data.svg', scriptPath:second?'D:/mock/job2/figure.py':'D:/mock/job1/figure.py', jobDir:second?'D:/mock/job2':'D:/mock/job1', content:second?SVG2:SVG1, executedCode:payload.code, dataPath:second?'D:/mock/job2/source-data.csv':'D:/mock/job1/source-data.csv', metaPath:second?'D:/mock/job2/figure-meta.json':'D:/mock/job1/figure-meta.json' }
      },
    }
  }, { SVG1, SVG2 })

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name:'数据' }).click()
  await page.locator('.prompt-box textarea').fill('用这份数据生成大型散点图')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => window.__runs.length === 1 || Boolean(document.querySelector('.ai-proposal-card')) || document.querySelectorAll('.message.assistant').length > 0)
  if ((await page.evaluate(() => window.__runs.length)) === 0 && !(await page.locator('.ai-proposal-card').count())) {
    const diagnostic = await page.evaluate(() => ({
      assistant: Array.from(document.querySelectorAll('.message.assistant')).map((node) => node.textContent || '').slice(-2),
      calls: window.__chatCalls.map((call) => ({ jsonSchemaName: call.jsonSchemaName, system: (call.messages || []).find((m) => m.role === 'system')?.content?.slice(0, 180) || '' })),
    }))
    throw new Error(`generation did not start: ${JSON.stringify(diagnostic)}`)
  }
  if (await page.locator('.ai-proposal-card').count()) await page.getByRole('button', { name:'确认生成并加载' }).click()
  await page.waitForFunction(() => window.__runs.length === 1)
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000)

  const firstLargeMode = (await page.locator('.large-figure-note').count()) === 1
  const firstLayers = await page.locator('[data-vib-object].vib-aggregate-layer').count()
  const editButton = page.getByRole('button', { name:'编辑数据' })
  const firstEditEnabled = !(await editButton.isDisabled())

  // Round-trip data edit and regenerate another 5k-primitive figure.
  await editButton.click()
  await page.getByLabel('数据 1-2').fill('9.9')
  await page.getByRole('button', { name:'保存并重新生成' }).click()
  await page.waitForFunction(() => window.__runs.length === 2 && window.__updates.length === 1)
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-owner]').length === 5000 && document.querySelector('.svg-stage')?.textContent?.includes('V=9.9'))
  const secondLargeMode = (await page.locator('.large-figure-note').count()) === 1
  const secondLayers = await page.locator('[data-vib-object].vib-aggregate-layer').count()
  const editEnabledAfterRegenerate = !(await page.getByRole('button', { name:'编辑数据' }).isDisabled())

  // Manual Large Figure drilldown must trigger data-regeneration protection.
  const member = page.locator('[data-vib-owner]').nth(50)
  const box = await member.boundingBox()
  if (!box) throw new Error('missing large figure member')
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2, { button:'right' })
  await page.getByRole('button', { name:/单独编辑这个点/ }).click()
  const solo = page.locator('[data-vib-object][data-vib-aggregate-count]').count()
  const detached = page.locator('[data-vib-object]').filter({ has: page.locator('circle') })
  const selected = page.locator('.svg-stage [data-selected="true"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-object]').length > 9)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)

  const editDisabledAfterManualLargeEdit = await page.getByRole('button', { name:'编辑数据' }).isDisabled()
  const linkState = await page.locator('.data-link-state').textContent()
  const calls = await page.evaluate(() => ({ runs: window.__runs, updates: window.__updates }))
  const detachedCount = await page.locator('[data-vib-object]').evaluateAll((nodes) => nodes.filter((n) => (n.getAttribute('data-vib-label') || '').startsWith('单点')).length)

  const result = {
    firstLargeMode,
    firstLayers,
    firstEditEnabled,
    secondLargeMode,
    secondLayers,
    editEnabledAfterRegenerate,
    detachedCount,
    editDisabledAfterManualLargeEdit,
    protectedState: Boolean(linkState?.includes('人工编辑保护')),
    updateTargetsWorkingCopy: calls.updates[0]?.filePath === 'D:/mock/job1/source-data.csv',
    rerunUsesWorkingCopy: calls.runs[1]?.dataPath === 'D:/mock/job1/source-data.csv',
    regeneratedLargeSvg: calls.runs.length === 2,
  }
  result.passed = firstLargeMode && firstLayers === 7 && firstEditEnabled && secondLargeMode && secondLayers === 7 && editEnabledAfterRegenerate && detachedCount === 1 && editDisabledAfterManualLargeEdit && result.protectedState && result.updateTargetsWorkingCopy && result.rerunUsesWorkingCopy && result.regeneratedLargeSvg
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
