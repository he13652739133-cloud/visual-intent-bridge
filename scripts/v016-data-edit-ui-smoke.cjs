const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG1 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><text x="30" y="50">V=1.2</text><circle cx="120" cy="140" r="8" fill="#4477AA"/></svg>`
const SVG2 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><text x="30" y="50">V=9.9</text><circle cx="180" cy="140" r="8" fill="#4477AA"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ SVG1, SVG2 }) => {
    const original = { filePath: 'D:/private/original.csv', name: 'original.csv', format: 'csv', columns: ['year','value'], stats: [{name:'year',type:'number',missing:0,distinct:2},{name:'value',type:'number',missing:0,distinct:2}], rowCount:2, sampled:false, rows:[[2020,1.2],[2021,2.5]] }
    const linked = { ...original, filePath: 'D:/mock/job1/source-data.csv', name: 'source-data.csv' }
    const updated = { ...linked, rows:[[2020,'9.9'],[2021,2.5]] }
    const linked2 = { ...updated, filePath: 'D:/mock/job2/source-data.csv' }
    window.__runs = []
    window.__updates = []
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
      chatAI: async () => ({ provider:'deepseek', model:'mock', content: JSON.stringify({ reply:'生成数据图。', actions:[{ type:'generate-figure', backend:'python', filename:'data_ui.svg', code:'import os\npath=os.environ["VIB_DATA_PATH"]\n# use linked data\n' }] }) }),
      runGeneratedFigure: async (payload) => {
        window.__runs.push(payload)
        const second = window.__runs.length > 1
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:second?'D:/mock/job2/data_ui.svg':'D:/mock/job1/data_ui.svg', scriptPath:second?'D:/mock/job2/figure.py':'D:/mock/job1/figure.py', jobDir:second?'D:/mock/job2':'D:/mock/job1', content:second?SVG2:SVG1, executedCode:payload.code, dataPath:second?'D:/mock/job2/source-data.csv':'D:/mock/job1/source-data.csv', metaPath:second?'D:/mock/job2/figure-meta.json':'D:/mock/job1/figure-meta.json' }
      },
    }
  }, { SVG1, SVG2 })

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name:'数据' }).click()
  await page.locator('.prompt-box textarea').fill('用这份数据生成图')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => window.__runs.length === 1 || Boolean(document.querySelector('.ai-proposal-card')))
  if (await page.locator('.ai-proposal-card').count()) await page.getByRole('button', { name:'确认生成并加载' }).click()
  await page.waitForFunction(() => window.__runs.length === 1)
  await page.waitForFunction(() => document.body.innerText.includes('source-data.csv'))

  const editButton = page.getByRole('button', { name:'编辑数据' })
  const editEnabled = !(await editButton.isDisabled())
  const linkedStateBeforeEdit = await page.locator('.data-link-state').textContent()
  await editButton.click()
  const cell = page.getByLabel('数据 1-2')
  await cell.fill('9.9')
  await page.getByRole('button', { name:'保存并重新生成' }).click()
  await page.waitForFunction(() => window.__runs.length === 2 && window.__updates.length === 1)
  await page.waitForFunction(() => document.querySelector('.svg-stage')?.textContent?.includes('V=9.9'))

  const canvasUpdatedBeforeManualChange = Boolean((await page.locator('.svg-stage').textContent())?.includes('V=9.9'))
  const textBox = await page.locator('.svg-stage text').boundingBox()
  if (!textBox) throw new Error('generated text not found')
  await page.mouse.dblclick(textBox.x + textBox.width / 2, textBox.y + textBox.height / 2)
  const inline = page.getByLabel('编辑文字内容')
  await inline.fill('Manual text')
  await inline.press('Enter')
  await page.waitForFunction(() => document.querySelector('.svg-stage')?.textContent?.includes('Manual text'))
  const editDisabledAfterManualChange = await page.getByRole('button', { name:'编辑数据' }).isDisabled()
  const linkedStateAfterManualChange = await page.locator('.data-link-state').textContent()

  const calls = await page.evaluate(() => ({ runs: window.__runs, updates: window.__updates }))
  const result = {
    editEnabled,
    editDisabledAfterManualChange,
    linkedStateReady: linkedStateBeforeEdit?.includes('已关联') && linkedStateBeforeEdit?.includes('可回源'),
    linkedStateProtected: linkedStateAfterManualChange?.includes('人工编辑保护'),
    updateTargetsWorkingCopy: calls.updates[0]?.filePath === 'D:/mock/job1/source-data.csv',
    originalNeverWritten: !calls.updates.some((call) => call.filePath === 'D:/private/original.csv'),
    editCoordinatesCorrect: calls.updates[0]?.edits?.[0]?.rowIndex === 0 && calls.updates[0]?.edits?.[0]?.columnIndex === 1 && String(calls.updates[0]?.edits?.[0]?.value) === '9.9',
    rerunUsesWorkingCopy: calls.runs[1]?.dataPath === 'D:/mock/job1/source-data.csv',
    canvasUpdated: canvasUpdatedBeforeManualChange,
    linkedToNewBundle: Boolean((await page.locator('.data-preview-summary').textContent())?.includes('source-data.csv')),
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
