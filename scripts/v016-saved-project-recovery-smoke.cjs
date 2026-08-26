const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')

async function main() {
  const root = path.resolve(__dirname, '..')
  const svgPath = path.join(root, 'outcome', '2026-08-22_15-57-08-410_revolution_quota_facet', 'revolution_quota_facet.svg')
  const projectPath = path.join(root, 'demo', 'assets', 'revolution_quota_facet_项目.vib-project.json')
  const svg = fs.readFileSync(svgPath, 'utf8')
  const project = fs.readFileSync(projectPath, 'utf8')
  const originalBytes = Buffer.byteLength(project)
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  page.setDefaultTimeout(25000)
  await page.addInitScript(({ svg, svgPath, project }) => {
    window.__chatPayloads = []
    window.__savedProject = null
    window.vib = {
      openSvg: async () => ({ filePath: svgPath, content: svg }),
      openJson: async () => ({ filePath: 'D:/mock/revolution_quota_facet_项目.vib-project.json', content: project }),
      saveJson: async (payload) => { window.__savedProject = payload; return 'D:/mock/revolution_quota_facet_项目_v016.vib-project.json' },
      discoverTools: async () => [{ id: 'r', name: 'R', executable: 'Rscript', available: true, version: '4.x' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async () => ({ svglite: true, ggplot2: true }),
      readPreferences: async () => ({ version: 1, rules: [] }),
      writePreferences: async (payload) => payload,
      readConversation: async () => ({ version: 1, messages: [] }),
      writeConversation: async (payload) => ({ version: 1, ...payload }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async (payload) => {
        window.__chatPayloads.push(payload)
        return { provider: 'deepseek', model: 'mock', content: JSON.stringify({ reply: '旧项目的大批量修改已按摘要理解。', actions: [] }) }
      },
    }
  }, { svg, svgPath, project })

  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /打开图/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-vib-object]').length > 1800)
  await page.getByRole('button', { name: /打开项目/ }).click()
  await page.waitForFunction(() => document.body.innerText.includes('8 次结构化修改'))

  if (!(await page.locator('.ai-panel').isVisible())) await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('总结一下我这个项目刚才做过哪些修改，不要生成图。')
  await page.locator('.prompt-box button').click()
  await page.waitForFunction(() => (window.__chatPayloads || []).length >= 1)
  const aiPayload = await page.evaluate(() => window.__chatPayloads[0])
  const aiPayloadText = JSON.stringify(aiPayload)

  await page.getByRole('button', { name: /保存项目/ }).click()
  await page.waitForFunction(() => Boolean(window.__savedProject))
  const savedPayload = await page.evaluate(() => window.__savedProject)
  const savedContent = savedPayload.content
  const saved = JSON.parse(savedContent)
  const bulkEdits = (saved.edits || []).filter((edit) => (edit.objectIds || []).length > 240)
  const bulkMatricesOmitted = bulkEdits.every((edit) => !edit.before && !edit.after && !edit.beforeBounds && !edit.afterBounds && edit.meta?.bulkCompressed === true)
  const conversation = saved.conversation?.messages || []

  const result = {
    originalBytes,
    resavedBytes: Buffer.byteLength(savedContent),
    aiPayloadChars: aiPayloadText.length,
    aiContextHasBulkSummary: aiPayloadText.includes('objectCount') && aiPayloadText.includes('1834'),
    aiContextOmitsBulkMatrices: !aiPayloadText.includes('beforeBounds') && !aiPayloadText.includes('afterBounds'),
    bulkEditCount: bulkEdits.length,
    bulkMatricesOmitted,
    conversationSaved: conversation.some((message) => String(message.content || '').includes('总结一下我这个项目')),
    conversationVersion: saved.conversation?.version,
  }
  result.passed = Boolean(
    result.aiPayloadChars < 120000 && result.aiContextHasBulkSummary && result.aiContextOmitsBulkMatrices &&
    result.bulkEditCount >= 1 && result.bulkMatricesOmitted && result.resavedBytes < result.originalBytes * 0.45 &&
    result.conversationSaved && result.conversationVersion === 1
  )
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
