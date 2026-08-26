const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor() {
  const parts = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 420"><rect width="1000" height="420" fill="#fff"/><text x="24" y="28">Template Z</text>']
  const xs = [30,180,330,480,630,780]
  for (let layer=0; layer<6; layer++) {
    for (let i=0;i<800;i++) {
      const x = xs[layer] + (i%40)*2
      const y = 60 + Math.floor(i/40)*5
      parts.push(`<circle cx="${x}" cy="${y}" r="0.75" fill="#4477AA"/>`)
    }
  }
  parts.push('</svg>')
  return parts.join('')
}

async function install(page, savedTemplate = null) {
  await page.addInitScript(({ svg, savedTemplate }) => {
    window.__savedTemplate = savedTemplate
    window.confirm = () => true
    window.vib = {
      openSvg: async () => ({ filePath:'D:/mock/template-source.svg', content:svg }),
      openJson: async () => window.__savedTemplate ? ({ filePath:'D:/mock/layout.vib-template.json', content:window.__savedTemplate.content || window.__savedTemplate }) : null,
      saveJson: async (payload) => { window.__savedTemplate = payload; return 'D:/mock/layout.vib-template.json' },
      discoverTools: async () => [],
      checkPackages: async () => ({ svglite:true, ggplot2:true }),
      aiStatus: async () => ({ defaultProvider:'deepseek', providers:[{provider:'deepseek',label:'DeepSeek',baseUrl:'mock',model:'mock',configured:true}] }),
      readPreferences: async () => ({version:1,rules:[]}),
      writePreferences: async (p)=>p,
      readConversation: async () => ({version:1,messages:[]}),
      writeConversation: async (p)=>({version:1,...p}),
      visionStatus: async () => ({configured:false,baseUrl:'',model:''}),
    }
  }, { svg:svgFor(), savedTemplate })
}

async function ownerOrder(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.svg-stage svg')
    const seen=[]
    for (const child of root?.children || []) {
      const owner=child.getAttribute('data-vib-owner')
      if (owner && !seen.includes(owner)) seen.push(owner)
    }
    return seen
  })
}

async function clickOwner(page, id) {
  const member = page.locator(`[data-vib-owner="${id}"]`).nth(20)
  const b = await member.boundingBox()
  if (!b) throw new Error('missing member')
  await page.mouse.click(b.x+b.width/2,b.y+b.height/2)
}

async function main() {
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser=await chromium.launch({headless:true, executablePath:fs.existsSync(edge)?edge:undefined})
  const page=await browser.newPage({viewport:{width:1600,height:950}})
  page.setDefaultTimeout(20000)
  await install(page)
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'})
  await page.getByRole('button',{name:/打开图/}).click()
  await page.waitForFunction(()=>document.querySelectorAll('[data-vib-object].vib-aggregate-layer').length===6)
  if (!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const owners=await page.locator('[data-vib-object].vib-aggregate-layer').evaluateAll(ns=>ns.map(n=>n.getAttribute('data-vib-object')))
  const target=owners[0]
  const initial=await ownerOrder(page)
  await clickOwner(page,target)
  await page.getByTitle('置顶').click()
  await page.waitForTimeout(100)
  const sourceOrder=await ownerOrder(page)
  const sourceFront=sourceOrder.at(-1)===target
  await page.getByRole('button',{name:/做成模板/}).click()
  await page.waitForFunction(()=>Boolean(window.__savedTemplate))
  const savedContent=await page.evaluate(()=>window.__savedTemplate.content)
  const saved=JSON.parse(savedContent)
  const savedTarget=saved.objects.find(o=>o.id===target)
  const savedHasStack=Number.isFinite(savedTarget?.stackOrder)

  await page.close()
  const page2=await browser.newPage({viewport:{width:1600,height:950}})
  page2.setDefaultTimeout(20000)
  await install(page2,{content:savedContent})
  await page2.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'})
  await page2.getByRole('button',{name:/打开图/}).click()
  await page2.waitForFunction(()=>document.querySelectorAll('[data-vib-object].vib-aggregate-layer').length===6)
  const beforeApply=await ownerOrder(page2)
  await page2.getByRole('button',{name:/套用模板/}).click()
  await page2.waitForTimeout(160)
  const afterApply=await ownerOrder(page2)
  const appliedFront=afterApply.at(-1)===target

  const result={initial,sourceOrder,sourceFront,savedHasStack,beforeApply,afterApply,appliedFront}
  result.passed=sourceFront&&savedHasStack&&beforeApply[0]===target&&appliedFront
  console.log(JSON.stringify(result,null,2))
  await browser.close()
  if(!result.passed) process.exit(1)
}
main().catch(e=>{console.error(e);process.exit(1)})
