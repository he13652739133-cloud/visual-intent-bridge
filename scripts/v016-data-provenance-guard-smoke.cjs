const { chromium } = require('playwright')
const fs = require('node:fs')

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240"><rect width="400" height="240" fill="#fff"/><circle cx="140" cy="120" r="10" fill="#4477AA"/></svg>`

async function main() {
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser = await chromium.launch({ headless:true, executablePath:fs.existsSync(edge)?edge:undefined })
  const page = await browser.newPage({ viewport:{ width:1450, height:900 } })
  page.setDefaultTimeout(10000)
  await page.addInitScript(({ SVG }) => {
    window.__runs=[]
    window.vib={
      discoverTools:async()=>[{ id:'python', name:'Python', executable:'python', available:true, version:'3.x' }],
      aiStatus:async()=>({ defaultProvider:'deepseek', providers:[{ provider:'deepseek', label:'DeepSeek', baseUrl:'mock', model:'mock', configured:true }] }),
      checkPackages:async()=>({}), installPackages:async()=>({ code:0, stdout:'', stderr:'' }),
      readPreferences:async()=>({ version:1, rules:[] }), readConversation:async()=>({ version:1, messages:[] }), writeConversation:async(p)=>({ version:1,...p }),
      visionStatus:async()=>({ configured:false, baseUrl:'', model:'' }),
      openDataTable:async()=>({ filePath:'D:/private/data.csv', name:'data.csv', format:'csv', columns:['x','y'], stats:[{name:'x',type:'number',missing:0,distinct:2},{name:'y',type:'number',missing:0,distinct:2}], rowCount:2, sampled:false, rows:[[1,2],[3,4]] }),
      chatAI:async()=>({ provider:'deepseek', model:'mock', content:JSON.stringify({ reply:'生成一个不使用数据的示意圆。', actions:[{ type:'generate-figure', backend:'python', filename:'schematic.svg', code:'import os\nsvg="<svg></svg>"\n# deliberately independent of attached data' }] }) }),
      runGeneratedFigure:async(payload)=>{ window.__runs.push(payload); return { code:0, stdout:'', stderr:'', backend:'python', outputPath:'D:/mock/schematic.svg', scriptPath:'D:/mock/figure.py', jobDir:'D:/mock', content:SVG, executedCode:payload.code } },
    }
  }, { SVG })

  await page.goto('http://127.0.0.1:5173/', { waitUntil:'networkidle' })
  await page.getByLabel('切换 AI 面板').click()
  await page.getByRole('button', { name:'数据' }).click()
  await page.locator('.prompt-box textarea').fill('画一个不使用数据的示意圆')
  await page.locator('.prompt-box button').click()
  await page.waitForSelector('.ai-proposal-card')
  await page.getByRole('button', { name:'确认生成并加载' }).click()
  await page.waitForFunction(()=>window.__runs.length===1)
  const circle=page.locator('.svg-stage [data-vib-object] circle')
  const box=await circle.boundingBox(); if(!box) throw new Error('circle missing')
  await page.mouse.click(box.x+box.width/2, box.y+box.height/2, { button:'right' })
  await page.waitForSelector('.canvas-context-menu')
  const menu=await page.locator('.canvas-context-menu').textContent()
  const disabled=await page.getByRole('button',{name:'无关联数据'}).isDisabled()
  const run=await page.evaluate(()=>window.__runs[0])
  const result={
    dataNotInjected: !run.dataPath,
    menuSaysUnlinked: Boolean(menu?.includes('无关联数据')),
    unlinkedDisabled: disabled,
  }
  result.passed=Object.values(result).every(Boolean)
  console.log(JSON.stringify(result,null,2))
  await browser.close()
  if(!result.passed) process.exit(1)
}
main().catch((e)=>{console.error(e);process.exit(1)})
