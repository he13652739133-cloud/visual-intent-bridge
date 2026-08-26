const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"><rect width="500" height="300" fill="#fff"/><text x="30" y="35">Same file</text><circle cx="130" cy="150" r="10" fill="#4477AA"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport:{ width:1400, height:860 } })
  page.setDefaultTimeout(15000)
  await page.addInitScript(({ SVG }) => {
    window.__opens = 0
    window.vib = {
      openSvg: async () => { window.__opens += 1; return { filePath:'D:/mock/same.svg', content:SVG } },
      discoverTools: async () => [], aiStatus: async () => ({ defaultProvider:'deepseek', providers:[] }), checkPackages: async () => ({}),
      readPreferences: async () => ({ version:1, rules:[] }), readConversation: async () => ({ version:1, messages:[] }), writeConversation: async (p) => p,
      visionStatus: async () => ({ configured:false, baseUrl:'', model:'' }),
    }
  }, { SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByRole('button', { name:/打开图/ }).click()
  const circle = page.locator('[data-vib-object] circle').first()
  const box = await circle.boundingBox()
  if (!box) throw new Error('circle missing')
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(320)
  const moved = await circle.evaluate((node) => node.closest('[data-vib-object]')?.getAttribute('transform'))
  const editedBefore = await page.locator('.canvas-head').textContent()

  await page.getByRole('button', { name:/打开图/ }).click()
  await page.waitForFunction(() => window.__opens === 2)
  await page.waitForTimeout(180)
  const circle2 = page.locator('[data-vib-object] circle').first()
  const resetTransform = await circle2.evaluate((node) => node.closest('[data-vib-object]')?.getAttribute('transform'))
  const selectedAfter = await page.locator('[data-vib-object][data-selected="true"]').count()
  const headAfter = await page.locator('.canvas-head').textContent()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  const afterUndo = await circle2.evaluate((node) => node.closest('[data-vib-object]')?.getAttribute('transform'))
  const isIdentity = (value) => !value || /matrix\(1 0 0 1 0 0\)/.test(value)
  const result = {
    moved: Boolean(moved && moved.includes('matrix')),
    hadEditBefore: Boolean(editedBefore?.includes('1 次结构化修改')),
    resetTransform: resetTransform || null,
    selectedAfter,
    zeroEditsAfter: Boolean(headAfter?.includes('0 次结构化修改')),
    afterUndo: afterUndo || null,
    undoDoesNotResurrectOldMove: isIdentity(afterUndo),
  }
  result.passed = result.moved && result.hadEditBefore && isIdentity(result.resetTransform) && result.selectedAfter === 0 && result.zeroEditsAfter && result.undoDoesNotResurrectOldMove
  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => { console.error(error); process.exit(1) })
