const { chromium } = require('playwright')
const fs = require('node:fs')

function svgFor(count) {
  const cols = Math.ceil(Math.sqrt(count * 1.6))
  const gap = 6
  const rows = Math.ceil(count / cols)
  const width = cols * gap + 80
  const height = rows * gap + 80
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">`,`<rect width="${width}" height="${height}" fill="#fff"/>`,`<text x="30" y="30" font-size="18" font-family="Arial">Scale ${count}</text>`]
  for (let i=0;i<count;i++) {
    const x = 40 + (i % cols) * gap
    const y = 50 + Math.floor(i / cols) * gap
    const fill = ['#4477AA','#66CCEE','#228833','#CCBB44'][i % 4]
    parts.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="${fill}"/>`)
  }
  parts.push('</svg>')
  return parts.join('')
}

async function main(){
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined})
  const page=await browser.newPage({viewport:{width:1600,height:960}})
  page.setDefaultTimeout(45000)
  await page.addInitScript(()=>{
    window.__fixture=null; window.__chat=[]; window.__saved=[]
    window.vib={
      openSvg:async()=>window.__fixture,
      discoverTools:async()=>[], checkPackages:async()=>({svglite:true,ggplot2:true}),
      aiStatus:async()=>({defaultProvider:'deepseek',providers:[{provider:'deepseek',label:'DeepSeek',baseUrl:'mock',model:'mock',configured:true}]}),
      readPreferences:async()=>({version:1,rules:[]}), readConversation:async()=>({version:1,messages:[]}), writeConversation:async p=>({version:1,...p}),
      visionStatus:async()=>({configured:false,baseUrl:'',model:''}),
      chatAI:async p=>{window.__chat.push(p);return{provider:'deepseek',model:'mock',content:JSON.stringify({reply:'ok',actions:[]})}},
      saveJson:async p=>{window.__saved.push(p);return 'D:/mock/scale.vib-project.json'}
    }
  })
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'})
  const results=[]
  for (const count of [1000,2000,5000,10000,20000]) {
    await page.evaluate(({count,content})=>{window.__fixture={filePath:`D:/mock/scale-${count}.svg`,content};window.__chat=[];window.__saved=[]},{count,content:svgFor(count)})
    let t=Date.now(); await page.getByRole('button',{name:/打开图/}).click()
    await page.waitForFunction(expected=>document.querySelector('.canvas-head strong')?.textContent?.includes(`scale-${expected}.svg`),count)
    await page.waitForFunction(()=>document.querySelectorAll('.svg-stage [data-vib-object]').length>0)
    const openMs=Date.now()-t
    const objects=await page.locator('.svg-stage [data-vib-object]').count()
    const aggregateLayers=await page.locator('.svg-stage [data-vib-aggregate-count]').count()
    const aggregateMembers=await page.locator('.svg-stage [data-vib-aggregate-count]').evaluateAll(nodes=>nodes.reduce((sum,node)=>sum+Number(node.getAttribute('data-vib-aggregate-count')||0),0))
    const layerButtons=await page.locator('.layer-list button').count()
    const hitTargets=await page.locator('[data-vib-hit-target]').count()
    const data=aggregateLayers
      ? page.locator('.svg-stage [data-vib-owner]').first()
      : page.locator('.svg-stage [data-vib-role="data"]').first()
    const box=await data.boundingBox(); if(!box)throw new Error('missing data')
    t=Date.now(); await page.mouse.click(box.x+box.width/2,box.y+box.height/2); await page.waitForFunction(()=>document.querySelectorAll('.svg-stage [data-selected="true"]').length===1); const selectMs=Date.now()-t
    const id=await page.locator('.svg-stage [data-selected="true"]').getAttribute('data-vib-object'); const before=await page.locator(`[data-vib-object="${id}"]`).getAttribute('transform')
    t=Date.now(); await page.keyboard.press('ArrowRight'); await page.waitForFunction(({id,before})=>document.querySelector(`[data-vib-object="${id}"]`)?.getAttribute('transform')!==before,{id,before}); const moveMs=Date.now()-t
    t=Date.now(); await page.keyboard.press('Control+a'); const selectAllMs=Date.now()-t; const selectedAll=await page.locator('.svg-stage [data-selected="true"]').count()
    if(!(await page.locator('.ai-panel').isVisible())) await page.getByLabel('切换 AI 面板').click()
    await page.locator('.prompt-box textarea').fill('只总结当前选择，不要生成图。')
    t=Date.now(); await page.locator('.prompt-box button').click(); await page.waitForFunction(()=>window.__chat.length===1); const aiDispatchMs=Date.now()-t
    const aiPayloadChars=await page.evaluate(()=>JSON.stringify(window.__chat[0]).length)
    t=Date.now(); await page.getByRole('button',{name:/保存项目/}).click(); await page.waitForFunction(()=>window.__saved.length===1); const saveMs=Date.now()-t
    const savedChars=await page.evaluate(()=>window.__saved[0].content.length)
    const heap=await page.evaluate(()=>performance.memory?.usedJSHeapSize||null)
    results.push({count,objects,aggregateLayers,aggregateMembers,openMs,selectMs,moveMs,selectAllMs,selectedAll,layerButtons,hitTargets,aiDispatchMs,aiPayloadChars,saveMs,savedChars,heap})
    console.log('SCALE',JSON.stringify(results.at(-1)))
  }
  console.log(JSON.stringify({results},null,2))
  await browser.close()
}
main().catch(e=>{console.error(e);process.exit(1)})
