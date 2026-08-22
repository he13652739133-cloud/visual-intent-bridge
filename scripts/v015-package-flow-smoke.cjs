const { chromium } = require('playwright')
const fs = require('node:fs')

const GENERATED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><path d="M30 160 L100 90 L180 120 L270 45" fill="none" stroke="#4f74d0" stroke-width="3"/></svg>'

async function runScenario(approveInstall) {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1450, height: 900 } })
  await page.addInitScript(({ approveInstall, GENERATED_SVG }) => {
    window.__installCalls = []
    window.__runCalls = []
    window.__chatCalls = []
    window.confirm = (text) => {
      if (String(text).includes('这次出图需要安装')) return approveInstall
      return true
    }
    window.vib = {
      discoverTools: async () => [{ id: 'r', name: 'R', available: true, executable: 'Rscript' }],
      aiStatus: async () => ({ defaultProvider: 'deepseek', providers: [{ provider: 'deepseek', label: 'DeepSeek', baseUrl: 'mock', model: 'mock', configured: true }] }),
      checkPackages: async ({ packages }) => Object.fromEntries(packages.map((name) => [name, false])),
      installPackages: async (payload) => {
        window.__installCalls.push(payload)
        return { code: 0, stdout: 'installed', stderr: '' }
      },
      readPreferences: async () => ({ version: 1, rules: [] }),
      visionStatus: async () => ({ configured: false, baseUrl: '', model: '' }),
      chatAI: async (payload) => {
        window.__chatCalls.push(payload)
        const rewrite = payload.messages?.some((message) => {
          const text = String(message.content)
          return text.includes('不安装缺失包') || text.includes('去掉当前未安装的依赖') || text.includes('用户拒绝安装额外包')
        })
        if (rewrite) {
          return {
            provider: 'deepseek', model: 'mock', thinking: 'disabled',
            content: JSON.stringify({ reply: '已改成不依赖额外包的基础R版本。', actions: [{ type: 'generate-figure', backend: 'r', filename: 'package-test.svg', code: 'out <- Sys.getenv("VIB_OUTPUT_PATH"); svg(out); plot(1:3); dev.off()' }] }),
          }
        }
        return {
          provider: 'deepseek', model: 'mock', thinking: 'disabled',
          content: JSON.stringify({ reply: '建议用 svglite 生成更容易继续编辑的SVG。', actions: [{ type: 'generate-figure', backend: 'r', filename: 'package-test.svg', code: 'library(svglite)\nout <- Sys.getenv("VIB_OUTPUT_PATH")\nsvglite(out)\nplot(1:3)\ndev.off()' }] }),
        }
      },
      testAI: async () => ({ provider: 'deepseek', model: 'mock', content: 'OK' }),
      runGeneratedFigure: async (payload) => {
        window.__runCalls.push(payload)
        return { code: 0, stdout: 'ok', stderr: '', outputPath: 'D:/mock/package-test.svg', scriptPath: 'D:/mock/figure.R', jobDir: 'D:/mock', content: GENERATED_SVG }
      },
    }
  }, { approveInstall, GENERATED_SVG })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.locator('.prompt-box textarea').fill('用R生成一张折线图，保留可编辑文字')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name: '确认生成并加载' }).click()
  await page.waitForFunction(() => window.__runCalls?.length === 1)
  await page.waitForTimeout(100)
  const result = await page.evaluate(() => ({
    installCalls: window.__installCalls || [],
    runCalls: window.__runCalls || [],
    chatCount: window.__chatCalls?.length || 0,
  }))
  result.canvasTitle = await page.locator('.canvas-head strong').textContent()
  await browser.close()
  return result
}

async function main() {
  const approved = await runScenario(true)
  const declined = await runScenario(false)
  const approvedUsesSvglite = approved.runCalls[0]?.code?.includes('svglite')
  const declinedUsesBaseR = !declined.runCalls[0]?.code?.includes('svglite') && declined.runCalls[0]?.code?.includes('svg(')
  const result = {
    approved: { installCalls: approved.installCalls, chatCount: approved.chatCount, approvedUsesSvglite, canvasTitle: approved.canvasTitle },
    declined: { installCalls: declined.installCalls, chatCount: declined.chatCount, declinedUsesBaseR, canvasTitle: declined.canvasTitle },
  }
  result.passed = Boolean(
    approved.installCalls.length === 1 &&
    approved.installCalls[0].backend === 'r' &&
    approved.installCalls[0].packages.includes('svglite') &&
    approvedUsesSvglite &&
    declined.installCalls.length === 0 &&
    declined.chatCount >= 2 &&
    declinedUsesBaseR &&
    approved.canvasTitle === 'package-test.svg' && declined.canvasTitle === 'package-test.svg'
  )
  console.log(JSON.stringify(result, null, 2))
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
