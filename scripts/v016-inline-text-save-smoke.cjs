const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 300"><rect width="520" height="300" fill="#fff"/><text x="80" y="100" font-size="24">Old title</text><circle cx="220" cy="190" r="12" fill="#4477AA"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport:{ width:1400, height:860 } })
  page.setDefaultTimeout(15000)
  await page.addInitScript(({ SVG }) => {
    window.__saved = null
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/text.svg', content:SVG }),
      saveJson: async (payload) => { window.__saved = payload.content; return 'D:/mock/text.vib-project.json' },
      discoverTools: async () => [], aiStatus: async () => ({ defaultProvider:'deepseek', providers:[] }), checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }), readConversation: async () => ({ version:1, messages:[] }), writeConversation: async (p) => p,
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
    }
  }, { SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  const text = page.locator('[data-vib-object] text').first()
  await text.dblclick()
  const editor = page.getByLabel('编辑文字内容')
  await editor.waitFor()
  await editor.fill('New title from Ctrl+S')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => Boolean(window.__saved))
  const saved = JSON.parse(await page.evaluate(() => window.__saved))
  const savedText = saved.objects.find((o) => o.textMode === 'text')?.textContent
  const hasTextEdit = saved.edits.some((edit) => edit.action === 'text')
  const liveText = await text.textContent()
  const editorStillOpen = await editor.count()
  const result = { savedText, hasTextEdit, liveText, editorStillOpen }
  result.passed = savedText === 'New title from Ctrl+S' && hasTextEdit && liveText === 'New title from Ctrl+S' && editorStillOpen === 0
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
