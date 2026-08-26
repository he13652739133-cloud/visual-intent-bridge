const { chromium } = require('playwright')
const fs = require('node:fs')

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(() => {
    const data = { filePath:'D:/mock/book.xlsx', name:'book.xlsx', format:'xlsx', sheetName:'Data', sheetNames:['Data','Notes'], columns:['year','value'], stats:[{name:'year',type:'number',missing:0,distinct:2},{name:'value',type:'number',missing:0,distinct:2}], rowCount:2, sampled:false, rows:[[2020,1.2],[2021,2.5]] }
    const notes = { filePath:'D:/mock/book.xlsx', name:'book.xlsx', format:'xlsx', sheetName:'Notes', sheetNames:['Data','Notes'], columns:['item','value'], stats:[{name:'item',type:'text',missing:0,distinct:1},{name:'value',type:'text',missing:0,distinct:1}], rowCount:1, sampled:false, rows:[['memo','keep me']] }
    window.__sheetCalls = []
    window.__chatCalls = []
    window.vib = {
      discoverTools: async () => [],
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }),
      readConversation: async () => ({ version:1, messages:[] }),
      writeConversation: async (payload) => ({ version:1, ...payload }),
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
      openDataTable: async () => data,
      readDataTableSheet: async (payload) => { window.__sheetCalls.push(payload); return payload.sheetName === 'Notes' ? notes : data },
      chatAI: async (payload) => { window.__chatCalls.push(payload); return { provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'已读取当前工作表。', actions:[] }) } },
    }
  })

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name:'数据' }).click()
  const selector = page.locator('.data-sheet-control select')
  const options = await selector.locator('option').allTextContents()
  await selector.selectOption('Notes')
  await page.waitForFunction(() => document.querySelector('.data-preview-summary')?.textContent?.includes('keep me'))
  const preview = await page.locator('.data-preview-summary').textContent()

  await page.locator('.prompt-box textarea').fill('这份当前工作表适合怎么分析？')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => window.__chatCalls.length === 1)
  const payload = await page.evaluate(() => window.__chatCalls[0])
  const context = (payload.messages || []).map((m) => String(m.content || '')).join('\n')
  const calls = await page.evaluate(() => window.__sheetCalls)

  const result = {
    optionsCorrect: options.join('|') === 'Data|Notes',
    switchedToNotes: calls[0]?.sheetName === 'Notes',
    previewShowsNotes: Boolean(preview?.includes('Notes') && preview?.includes('memo') && preview?.includes('keep me')),
    aiContextUsesSelectedSheet: context.includes('book.xlsx/Notes') && context.includes('keep me') && !context.includes('D:/mock/book.xlsx'),
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
