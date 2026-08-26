const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count) {
  const cols = Math.ceil(Math.sqrt(count * 1.6))
  const gap = 4
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 80
  const height = rows * gap + 80
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="30" y="30">DOM ${count}</text>`]
  for (let i = 0; i < count; i++) {
    const x = 40 + (i % cols) * gap
    const y = 50 + Math.floor(i / cols) * gap
    parts.push(`<circle cx="${x}" cy="${y}" r="1.2" fill="#4477AA"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless: true, executablePath: fs.existsSync(edge) ? edge : undefined })
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } })
  await page.setContent('<div id="host" style="width:1200px;height:800px"></div>')
  const results = []
  for (const count of [20000, 50000, 100000]) {
    const svg = svgFor(count)
    const result = await page.evaluate(({ svg, count }) => {
      const host = document.getElementById('host')
      const now = () => performance.now()
      let t = now()
      host.innerHTML = svg
      const rawInnerHtmlMs = now() - t
      t = now()
      const rawCount = host.querySelectorAll('circle').length
      const rawQueryMs = now() - t
      t = now()
      host.querySelector('svg').getBoundingClientRect()
      const rawLayoutMs = now() - t
      host.innerHTML = ''

      t = now()
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      const parseMs = now() - t
      const circles = Array.from(doc.querySelectorAll('circle'))
      t = now()
      circles.forEach((node, i) => {
        node.setAttribute('data-vib-owner', `obj-${Math.floor(i / 800) * 800 + 2}`)
        node.setAttribute('data-vib-source-index', String(i + 2))
      })
      const attrsMs = now() - t
      t = now()
      const serialized = new XMLSerializer().serializeToString(doc.documentElement)
      const serializeMs = now() - t
      t = now()
      host.innerHTML = serialized
      const vibInnerHtmlMs = now() - t
      t = now()
      const vibCount = host.querySelectorAll('[data-vib-owner]').length
      const vibQueryMs = now() - t
      t = now()
      host.querySelector('svg').getBoundingClientRect()
      const vibLayoutMs = now() - t
      host.innerHTML = ''
      return { count, svgChars: svg.length, rawInnerHtmlMs, rawQueryMs, rawLayoutMs, rawCount, parseMs, attrsMs, serializeMs, vibInnerHtmlMs, vibQueryMs, vibLayoutMs, vibCount, serializedChars: serialized.length }
    }, { svg, count })
    results.push(result)
    console.log('PROFILE', JSON.stringify(result))
  }
  console.log(JSON.stringify({ results }, null, 2))
  await browser.close()
}
main().catch((error) => { console.error(error); process.exit(1) })
