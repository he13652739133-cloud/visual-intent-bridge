const { _electron: electron } = require('playwright')

async function main() {
  const app = await electron.launch({ args: ['.'] })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const result = await page.evaluate(async () => {
      const status = await window.vib?.visionStatus?.()
      const capabilities = {
        configureQwenVision: typeof window.vib?.configureQwenVision === 'function',
        testVision: typeof window.vib?.testVision === 'function',
        inspectReferenceImage: typeof window.vib?.inspectReferenceImage === 'function',
        configureAIProvider: typeof window.vib?.configureAIProvider === 'function',
      }
      const ai = await window.vib?.aiStatus?.()
      let live = null
      if (status?.qwenConfigured && capabilities.testVision) live = await window.vib.testVision()
      return { status, ai, capabilities, live }
    })
    result.passed = Boolean(
      result.capabilities.configureQwenVision &&
      result.capabilities.testVision &&
      result.capabilities.inspectReferenceImage &&
      result.capabilities.configureAIProvider &&
      result.status?.qwenConfigured &&
      result.live?.provider === 'qwen' &&
      result.live?.observation
    )
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
