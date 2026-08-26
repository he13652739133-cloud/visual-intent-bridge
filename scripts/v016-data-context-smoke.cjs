const { chromium } = require('playwright')
const fs = require('node:fs')

const OUTPUT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><text x="30" y="40">Data figure</text><circle cx="120" cy="140" r="8" fill="#4477AA"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ OUTPUT }) => {
    window.__chatPayloads = []
    window.__runPayloads = []
    window.vib = {
      discoverTools: async () => [{ id: 'python', name: 'Python', executable: 'python', available: true, version: '3.x' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({}),
      installPackages: async () => ({ code: 0, stdout: '', stderr: '' }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      openDataTable: async () => ({
        filePath: 'D:/private/research/data.csv', name: 'data.csv', format: 'csv', columns: ['year','region','value'],
        stats: [{ name:'year', type:'number', missing:0, distinct:3 }, { name:'region', type:'text', missing:0, distinct:2 }, { name:'value', type:'number', missing:1, distinct:2 }],
        rowCount: 3, sampled: false, rows: [[2020,'East',1.2],[2021,'West',2.5],[2022,'East','']],
      }),
      chatAI: async (payload) => {
        window.__chatPayloads.push(payload)
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '用原始数据生成测试图。', actions: [{ type: 'generate-figure', backend: 'python', filename: 'data_test.svg', code: 'import os\npath=os.environ["VIB_DATA_PATH"]\n# read full data here\n' }] }) }
      },
      readDataTablePath: async (filePath) => ({
        filePath, name: filePath.split('/').pop(), format: 'csv', columns: ['year','region','value'],
        stats: [{ name:'year', type:'number', missing:0, distinct:3 }, { name:'region', type:'text', missing:0, distinct:2 }, { name:'value', type:'number', missing:1, distinct:2 }],
        rowCount: 3, sampled: false, rows: [[2020,'East',1.2],[2021,'West',2.5],[2022,'East','']],
      }),
      runGeneratedFigure: async (payload) => {
        window.__runPayloads.push(payload)
        return { code:0, stdout:'', stderr:'', backend:'python', outputPath:'D:/mock/data_test.svg', scriptPath:'D:/mock/figure.py', jobDir:'D:/mock', content:OUTPUT, executedCode:payload.code, dataPath:'D:/mock/source-data.csv', metaPath:'D:/mock/figure-meta.json' }
      },
    }
  }, { OUTPUT })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name: '数据' }).click()
  await page.waitForSelector('.data-preview-summary')
  const previewText = await page.locator('.data-preview-summary').textContent()
  const initialLinkState = await page.locator('.data-link-state').textContent()
  const devVersionVisible = Boolean((await page.locator('.brand').textContent())?.includes('v0.1.6-dev'))
  const beforeHitBox = await page.locator('[data-vib-hit-target] circle').first().boundingBox()
  if (!beforeHitBox) throw new Error('missing pre-generation hit box')
  await page.mouse.click(beforeHitBox.x + beforeHitBox.width / 2, beforeHitBox.y + beforeHitBox.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  const unlinkedDisabled = await page.getByRole('button', { name: '无关联数据' }).isDisabled()
  await page.locator('.canvas-scroll').click({ position: { x: 8, y: 8 } })
  await page.locator('.prompt-box textarea').fill('用这份数据生成测试图')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  const chat = await page.evaluate(() => window.__chatPayloads[0])
  const chatText = (chat.messages || []).map((m) => String(m.content || '')).join('\n')
  await page.getByRole('button', { name: '确认生成并加载' }).click()
  await page.waitForFunction(() => (window.__runPayloads || []).length === 1)
  await page.waitForFunction(() => document.querySelector('.canvas-head strong')?.textContent?.includes('data_test.svg'))
  const run = await page.evaluate(() => window.__runPayloads[0])
  const linkedState = await page.locator('.data-link-state').textContent()
  if (await page.getByRole('button', { name: '收起数据' }).count()) await page.getByRole('button', { name: '收起数据' }).click()
  const afterHitBox = await page.locator('.svg-stage circle').last().boundingBox()
  if (!afterHitBox) throw new Error('missing linked-data hit box')
  await page.mouse.click(afterHitBox.x + afterHitBox.width / 2, afterHitBox.y + afterHitBox.height / 2, { button: 'right' })
  await page.waitForSelector('.canvas-context-menu')
  const linkedDataButton = page.getByRole('button', { name: '查看关联数据' })
  const linkedEnabled = !(await linkedDataButton.isDisabled())
  await linkedDataButton.click()
  const reopenedFromContextMenu = await page.getByRole('button', { name: '收起数据' }).isVisible()

  const result = {
    previewVisible: Boolean(previewText?.includes('data.csv') && previewText?.includes('3 行预览') && previewText?.includes('3 列')),
    contextHasSummary: chatText.includes('字段摘要') && chatText.includes('year') && chatText.includes('East'),
    contextHidesPath: !chatText.includes('D:/private/research/data.csv') && !chatText.includes('D:\\private\\research\\data.csv'),
    executionGetsPath: run.dataPath === 'D:/private/research/data.csv',
    codeUsesEnv: String(run.code).includes('VIB_DATA_PATH'),
    unlinkedDisabled,
    linkedEnabled,
    reopenedFromContextMenu,
    initialStateExplainsContextOnly: initialLinkState?.includes('仅数据上下文'),
    linkedStateExplainsRoundTrip: linkedState?.includes('已关联') && linkedState?.includes('可回源'),
    devVersionVisible,
  }
  result.passed = Object.values(result).every(Boolean)
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
