const fs = require('node:fs')
const { chromium } = require('playwright')

async function main() {
  const fig3a = fs.readFileSync('demo/assets/fig3a.svg', 'utf8')
  const fig3b = fs.readFileSync('demo/assets/fig3b.svg', 'utf8')
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' })

  const result = await page.evaluate(async ({ fig3a, fig3b }) => {
    const identity = await import('/src/lib/svgIdentity.ts')
    const visualIntent = await import('/src/lib/visualIntent.ts')

    function base(svg) {
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      return Array.from(doc.documentElement.children)
        .filter((node) => !['defs', 'title', 'desc', 'metadata'].includes(node.tagName.toLowerCase()))
        .map((node, index) => ({
          id: `obj-${index}`,
          sourceIndex: index,
          sourceId: node.getAttribute('id') || undefined,
          label: `${node.tagName} ${index + 1}`,
          tag: node.tagName.toLowerCase(),
          matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
          hidden: [0, 1, 365].includes(index),
          locked: false,
          groupId: index >= 366 && index <= 401 ? 'legacy-hainan-group' : undefined,
          bounds: { x: 0, y: 0, width: 1, height: 1 },
        }))
    }

    const source = identity.enrichObjectsWithSvgIdentity(fig3b, base(fig3b))
    const targetRaw = base(fig3a).map((object) => ({ ...object, hidden: false, groupId: undefined }))
    const target = identity.enrichObjectsWithSvgIdentity(fig3a, targetRaw)
    const applied = visualIntent.applyIntentSnapshot(target, source, { copyStyle: true })
    const grouped = applied.objects.filter((object) => object.groupId).map((object) => object.sourceIndex)
    const hidden = applied.objects.filter((object) => object.hidden).map((object) => object.sourceIndex)
    return {
      report: applied.report,
      grouped,
      hidden,
      passed:
        applied.report.matched === 403 &&
        applied.report.groupsRebuilt === 1 &&
        grouped.length === 36 &&
        grouped[0] === 367 &&
        grouped[grouped.length - 1] === 402 &&
        hidden.includes(366),
    }
  }, { fig3a, fig3b })

  console.log(JSON.stringify(result, null, 2))
  await browser.close()
  if (!result.passed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

