const { chromium } = require('playwright')
const fs = require('node:fs')

const palette = ['#4477AA','#CC6677','#228833','#AA3377','#66CCEE','#EE7733','#BBBBBB','#332288']

function svg(body, title = 'Stress figure', width = 800, height = 480) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#fff"/><text x="24" y="28" font-family="Arial" font-size="16" fill="#222">${title}</text>${body}</svg>`
}

function axes() {
  return '<line x1="60" y1="420" x2="760" y2="420" stroke="#333"/><line x1="60" y1="60" x2="60" y2="420" stroke="#333"/>'
}

function lineFixture({ series = 2, points = 12, step = false, area = false } = {}, title) {
  let body = axes()
  for (let s = 0; s < series; s += 1) {
    const pts = []
    for (let i = 0; i < points; i += 1) {
      const x = 70 + i * (660 / Math.max(1, points - 1))
      const y = 330 - s * 45 - Math.sin(i * .65 + s) * 55 - i * 4
      if (step && i > 0) pts.push(`${x.toFixed(1)},${pts.length ? pts[pts.length - 1].split(',')[1] : y.toFixed(1)}`)
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
    }
    const color = palette[s % palette.length]
    if (area) {
      body += `<polygon points="70,420 ${pts.join(' ')} 730,420" fill="${color}" fill-opacity="0.25" stroke="${color}" stroke-width="2"/>`
    } else {
      body += `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>`
      pts.forEach((p) => { const [x,y] = p.split(','); body += `<circle cx="${x}" cy="${y}" r="3" fill="${color}"/>` })
    }
  }
  return svg(body, title)
}

function barFixture({ groups = 8, series = 1, stacked = false } = {}, title) {
  let body = axes()
  const span = 650 / groups
  for (let g = 0; g < groups; g += 1) {
    let base = 420
    for (let s = 0; s < series; s += 1) {
      const h = 40 + ((g * 37 + s * 53) % 190)
      const w = stacked ? span * .55 : span * .55 / series
      const x = 75 + g * span + (stacked ? span * .2 : span * .18 + s * w)
      const y = stacked ? base - h * .45 : 420 - h
      const hh = stacked ? h * .45 : h
      body += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(3,w - 3).toFixed(1)}" height="${hh.toFixed(1)}" fill="${palette[s % palette.length]}"/>`
      if (stacked) base = y
    }
  }
  return svg(body, title)
}

function sectorPath(cx, cy, r, a0, a1, inner = 0) {
  const p = (rr, a) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]
  const [x0,y0] = p(r,a0); const [x1,y1] = p(r,a1); const large = a1 - a0 > Math.PI ? 1 : 0
  if (!inner) return `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`
  const [ix1,iy1] = p(inner,a1); const [ix0,iy0] = p(inner,a0)
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} L ${ix1} ${iy1} A ${inner} ${inner} 0 ${large} 0 ${ix0} ${iy0} Z`
}

function pieFixture(donut, title) {
  let body = ''
  for (let i = 0; i < 6; i += 1) {
    const a0 = -Math.PI/2 + i * Math.PI * 2 / 6
    const a1 = -Math.PI/2 + (i + 1) * Math.PI * 2 / 6
    body += `<path d="${sectorPath(390,245,150,a0,a1,donut?70:0)}" fill="${palette[i]}" stroke="#fff" stroke-width="2"/>`
  }
  return svg(body, title)
}

function scatterFixture({ n = 50, clusters = 2, bubble = false, regression = false } = {}, title) {
  let body = axes()
  for (let i = 0; i < n; i += 1) {
    const c = i % clusters
    const x = 72 + ((i * 73 + c * 17) % 660)
    const y = 80 + ((i * 97 + c * 41) % 320)
    const r = bubble ? 2 + (i % 8) : 2.4
    body += `<circle cx="${x}" cy="${y}" r="${r}" fill="${palette[c % palette.length]}" fill-opacity="0.72"/>`
  }
  if (regression) body += `<path d="M 70 350 C 260 320 500 210 740 130" fill="none" stroke="#222" stroke-width="2"/>`
  return svg(body, title)
}

function distributionFixture(kind, title) {
  let body = axes()
  if (kind === 'hist') {
    for (let i=0;i<20;i+=1) { const h=30+((i*47)%260); body += `<rect x="${70+i*33}" y="${420-h}" width="28" height="${h}" fill="#4477AA" fill-opacity="0.7"/>` }
  } else if (kind === 'box') {
    for (let i=0;i<8;i+=1) { const x=100+i*82; const q1=220+(i%3)*10; const q3=320-(i%4)*8; body += `<line x1="${x}" y1="150" x2="${x}" y2="370" stroke="#333"/><rect x="${x-22}" y="${q1}" width="44" height="${q3-q1}" fill="#fff" stroke="#4477AA" stroke-width="2"/><line x1="${x-22}" y1="${(q1+q3)/2}" x2="${x+22}" y2="${(q1+q3)/2}" stroke="#CC6677"/>` }
  } else if (kind === 'violin' || kind === 'raincloud' || kind === 'ridge' || kind === 'kde') {
    const rows = kind === 'ridge' ? 7 : kind === 'violin' || kind === 'raincloud' ? 6 : 2
    for (let i=0;i<rows;i+=1) {
      const y = 105 + i * (kind === 'ridge' ? 45 : 48)
      const d = `M 110 ${y} C 220 ${y-35} 300 ${y-55} 390 ${y} C 480 ${y+55} 560 ${y+35} 670 ${y} C 560 ${y+18} 480 ${y+25} 390 ${y} C 300 ${y-25} 220 ${y-18} 110 ${y} Z`
      body += `<path d="${d}" fill="${palette[i%palette.length]}" fill-opacity="0.3" stroke="${palette[i%palette.length]}"/>`
      if (kind === 'raincloud') for(let j=0;j<14;j+=1) body += `<circle cx="${120+j*38}" cy="${y+28+(j%3)*4}" r="2" fill="#333"/>`
    }
  } else if (kind === 'ecdf') {
    const pts=[]; for(let i=0;i<30;i+=1) pts.push(`${80+i*21},${400-i*10}`); body += `<polyline points="${pts.join(' ')}" fill="none" stroke="#4477AA" stroke-width="2"/>`
  }
  return svg(body, title)
}

function heatmapFixture(rows, cols, title) {
  let body = ''
  const cw = 650 / cols, ch = 340 / rows
  for (let r=0;r<rows;r+=1) for(let c=0;c<cols;c+=1) {
    const v=(r*17+c*29)%255; const fill=`rgb(${40+Math.floor(v*.5)},${80+Math.floor((255-v)*.4)},${120+Math.floor(v*.35)})`
    body += `<rect x="${80+c*cw}" y="${70+r*ch}" width="${cw+.2}" height="${ch+.2}" fill="${fill}"/>`
  }
  return svg(body, title)
}

function forestFixture(rows, title) {
  let body = '<line x1="400" y1="55" x2="400" y2="430" stroke="#999" stroke-dasharray="4 4"/>'
  for(let i=0;i<rows;i+=1){ const y=65+i*(350/rows); const x=230+((i*53)%330); body+=`<text x="30" y="${y+4}" font-size="9" fill="#333">Study ${i+1}</text><line x1="${x-55}" y1="${y}" x2="${x+70}" y2="${y}" stroke="#4477AA"/><circle cx="${x}" cy="${y}" r="3" fill="#4477AA"/>` }
  return svg(body,title)
}

function heatDotFixture(rows, cols, title) {
  let body=''
  for(let r=0;r<rows;r+=1){ body+=`<text x="25" y="${80+r*18}" font-size="8" fill="#333">G${r+1}</text>`; for(let c=0;c<cols;c+=1){ const rr=2+((r+c)%5); body+=`<circle cx="${120+c*34}" cy="${76+r*18}" r="${rr}" fill="${palette[(r+c)%5]}" fill-opacity="0.75"/>` }}
  return svg(body,title)
}

function treeFixture(kind, count, title) {
  let body=''
  if(kind==='network'){
    const nodes=[]; for(let i=0;i<count;i+=1){ const a=i*2.399; const rad=60+(i%5)*42; nodes.push([400+Math.cos(a)*rad,240+Math.sin(a)*rad]) }
    for(let i=0;i<count*2;i+=1){ const a=nodes[i%count], b=nodes[(i*7+13)%count]; body+=`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#777" stroke-opacity="0.45"/>` }
    nodes.forEach((p,i)=>{ body+=`<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${palette[i%4]}"/>`; if(i<20) body+=`<text x="${p[0]+5}" y="${p[1]-5}" font-size="8">N${i}</text>` })
  } else {
    for(let i=0;i<count;i+=1){ const y=55+i*(365/count); const x=130+(i%6)*75; body+=`<line x1="${x}" y1="${y}" x2="${x+90}" y2="${y}" stroke="#555"/><line x1="${x}" y1="${y}" x2="${x}" y2="${Math.min(420,y+18)}" stroke="#555"/>`; if(i<50) body+=`<text x="${x+96}" y="${y+3}" font-size="7">Leaf ${i+1}</text>` }
  }
  return svg(body,title)
}

function sankeyFixture(title) {
  let body=''
  for(let i=0;i<6;i+=1){ body+=`<rect x="70" y="${80+i*52}" width="24" height="34" fill="${palette[i]}"/><rect x="680" y="${90+i*50}" width="24" height="34" fill="${palette[(i+2)%8]}"/>`; for(let j=0;j<3;j+=1){ const y0=97+i*52, y1=107+((i+j*2)%6)*50; body+=`<path d="M 94 ${y0} C 260 ${y0} 510 ${y1} 680 ${y1}" fill="none" stroke="${palette[(i+j)%8]}" stroke-width="${5+j*2}" stroke-opacity="0.35"/>` }}
  return svg(body,title)
}

function mapFixture({ cells=300, points=0, contour=false }={},title){
  let body=''
  const cols=Math.ceil(Math.sqrt(cells*1.5)), rows=Math.ceil(cells/cols), cw=660/cols, ch=330/rows
  for(let i=0;i<cells;i+=1){ const c=i%cols,r=Math.floor(i/cols),x=70+c*cw,y=70+r*ch; body+=`<polygon points="${x},${y} ${x+cw-1},${y+2} ${x+cw-3},${y+ch-1} ${x+2},${y+ch-2}" fill="${palette[i%7]}" fill-opacity="0.55" stroke="#fff" stroke-width=".5"/>` }
  if(points) for(let i=0;i<points;i+=1){ const x=80+((i*83)%640), y=80+((i*127)%310); body+=`<circle cx="${x}" cy="${y}" r="2" fill="#AA3377"/>` }
  if(contour) for(let i=0;i<18;i+=1){ const y=80+i*17; body+=`<path d="M 80 ${y} C 220 ${y-35} 450 ${y+30} 720 ${y-5}" fill="none" stroke="#333" stroke-width="1"/>` }
  return svg(body,title)
}

function fieldFixture(kind,title){
  let body=''
  if(kind==='quiver') for(let r=0;r<14;r+=1) for(let c=0;c<24;c+=1){ const x=70+c*28,y=70+r*24,dx=((r+c)%5)-2,dy=((c*2-r)%5)-2; body+=`<line x1="${x}" y1="${y}" x2="${x+8+dx*4}" y2="${y+dy*3}" stroke="#4477AA"/>` }
  else for(let i=0;i<90;i+=1){ const y=65+(i%30)*12, off=Math.floor(i/30)*7; body+=`<path d="M 60 ${y} C 220 ${y-25-off} 420 ${y+30+off} 740 ${y-5}" fill="none" stroke="${palette[i%5]}" stroke-width="1"/>` }
  return svg(body,title)
}

function imageFixture(title){
  const tiny='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22400%22 height=%22250%22%3E%3Crect width=%22400%22 height=%22250%22 fill=%22%23252a34%22/%3E%3Ccircle cx=%22200%22 cy=%22125%22 r=%2280%22 fill=%22%2322aa88%22/%3E%3C/svg%3E'
  return svg(`<image x="70" y="75" width="500" height="300" href="${tiny}"/><rect x="245" y="150" width="90" height="70" fill="none" stroke="#EE7733" stroke-width="3"/><text x="250" y="145" fill="#222">ROI</text><line x1="335" y1="185" x2="620" y2="120" stroke="#EE7733" stroke-width="2"/>`,title)
}

function polarFixture(title){ let body=''; for(let r=1;r<=4;r+=1) body+=`<circle cx="400" cy="250" r="${r*45}" fill="none" stroke="#ddd"/>`; for(let i=0;i<16;i+=1){ const a=i*Math.PI*2/16,v=45+((i*37)%130),x=400+Math.cos(a)*v,y=250+Math.sin(a)*v; body+=`<polygon points="400,250 ${400+Math.cos(a-.12)*v},${250+Math.sin(a-.12)*v} ${400+Math.cos(a+.12)*v},${250+Math.sin(a+.12)*v}" fill="${palette[i%6]}" fill-opacity=".65"/><line x1="400" y1="250" x2="${x}" y2="${y}" stroke="#555"/>` } return svg(body,title) }

function ternaryFixture(title){ let body='<polygon points="400,65 100,410 700,410" fill="none" stroke="#333" stroke-width="2"/>'; for(let i=0;i<120;i+=1){ const a=(i%11)/12,b=((i*7)%11)/12,c=Math.max(.02,1-a-b); const sum=a+b+c,x=(a*400+b*100+c*700)/sum,y=(a*65+b*410+c*410)/sum; body+=`<circle cx="${x}" cy="${y}" r="2.5" fill="${palette[i%4]}"/>` } return svg(body,title) }

function surfaceFixture(title){ let body=''; for(let r=0;r<28;r+=1){ const pts=[]; for(let c=0;c<35;c+=1){ const x=80+c*18+r*4, y=360-r*8-Math.sin(c*.35+r*.25)*35; pts.push(`${x},${y}`) } body+=`<polyline points="${pts.join(' ')}" fill="none" stroke="${palette[r%5]}" stroke-width=".8"/>` } return svg(body,title) }

const cases = [
  ['single_line','line',{}],['multi_line','line',{series:3}],['step_plot','line',{step:true}],['area_plot','line',{area:true}],['stacked_area','line',{area:true,series:3}],
  ['bar','bar',{}],['horizontal_bar','bar',{groups:10}],['grouped_bar','bar',{groups:9,series:3}],['stacked_bar','bar',{groups:9,series:3,stacked:true}],['lollipop','line',{series:1,points:10}],
  ['pie','pie',{}],['donut','donut',{}],['sparse_scatter','scatter',{n:60,clusters:3}],['dense_scatter','scatter',{n:800,clusters:1,dense:true}],['bubble','scatter',{n:90,clusters:4,bubble:true}],['regression_scatter','scatter',{n:100,clusters:2,regression:true}],
  ['histogram','hist',{}],['kde_density','kde',{}],['ecdf','ecdf',{}],['boxplot','box',{}],['violin','violin',{}],['strip_swarm','scatter',{n:420,clusters:5,dense:true}],['raincloud','raincloud',{}],['ridgeline','ridge',{}],
  ['heatmap','heatmap',{rows:25,cols:25,denseLayers:true}],['correlation_matrix','heatmap',{rows:20,cols:20}],['pairplot_matrix','facet',{}],['faceted_small_multiples','facet',{}],['errorbar','forest',{rows:18}],
  ['forest_plot','forest',{rows:42}],['coefficient_plot','forest',{rows:28}],['event_study','line',{series:1,points:20}],['marginal_effects','line',{series:3,points:16}],['bland_altman','scatter',{n:110,clusters:1}],['roc_pr_curve','line',{series:2,points:18}],['calibration_curve','line',{series:2,points:10}],['kaplan_meier','line',{series:3,points:18,step:true}],['cumulative_incidence','line',{series:2,points:18,step:true}],['funnel_plot','scatter',{n:120,clusters:1}],['caterpillar','forest',{rows:36}],
  ['volcano','scatter',{n:1200,clusters:3,dense:true}],['ma_plot','scatter',{n:900,clusters:2,dense:true}],['manhattan','scatter',{n:1800,clusters:6,dense:true}],['pca_scores','scatter',{n:500,clusters:4,dense:true}],['umap','scatter',{n:800,clusters:4,dense:true}],['tsne','scatter',{n:800,clusters:5,dense:true}],['marker_gene_dotplot','dot',{rows:18,cols:16}],['clustered_heatmap','heatmap',{rows:30,cols:24,denseLayers:true}],['heatmap_dendrogram','heatmap',{rows:28,cols:22,denseLayers:true}],['phylogenetic_tree','tree',{kind:'tree',count:80}],['dendrogram','tree',{kind:'tree',count:100}],['sankey_alluvial','sankey',{}],['ppi_network','tree',{kind:'network',count:90}],['microscopy_annotated','image',{}],['western_blot_panel','image',{}],['biology_composite','facet',{}],
  ['choropleth_map','map',{cells:600,denseLayers:true}],['proportional_symbol_map','map',{cells:120,points:140}],['dense_point_map','map',{cells:120,points:700,dense:true}],['contour_map','map',{cells:80,contour:true}],['raster_field_map','heatmap',{rows:24,cols:30,denseLayers:true}],['quiver_vector_field','field',{kind:'quiver'}],['streamplot','field',{kind:'stream'}],['faceted_maps','facet',{}],['inset_map','map',{cells:180}],['transect_profile','line',{series:1,points:32}],['map_stat_composite','facet',{}],
  ['spectrum','line',{series:1,points:60}],['spectrogram','heatmap',{rows:20,cols:32,denseLayers:true}],['phase_diagram','field',{kind:'stream'}],['polar_rose','polar',{}],['ternary','ternary',{}],['projected_3d_surface','surface',{}],['response_surface_contour','field',{kind:'stream'}],
  ['network_graph','tree',{kind:'network',count:100}],['causal_dag','tree',{kind:'network',count:28}],['flowchart','sankey',{}],['multi_panel_mixed','facet',{}],
]

function fixture(name, family, opts){
  const title = name.replaceAll('_',' ')
  if(family==='line') return lineFixture(opts,title)
  if(family==='bar') return barFixture(opts,title)
  if(family==='pie') return pieFixture(false,title)
  if(family==='donut') return pieFixture(true,title)
  if(family==='scatter') return scatterFixture(opts,title)
  if(['hist','kde','ecdf','box','violin','raincloud','ridge'].includes(family)) return distributionFixture(family,title)
  if(family==='heatmap') return heatmapFixture(opts.rows,opts.cols,title)
  if(family==='forest') return forestFixture(opts.rows,title)
  if(family==='dot') return heatDotFixture(opts.rows,opts.cols,title)
  if(family==='tree') return treeFixture(opts.kind,opts.count,title)
  if(family==='sankey') return sankeyFixture(title)
  if(family==='map') return mapFixture(opts,title)
  if(family==='field') return fieldFixture(opts.kind,title)
  if(family==='image') return imageFixture(title)
  if(family==='polar') return polarFixture(title)
  if(family==='ternary') return ternaryFixture(title)
  if(family==='surface') return surfaceFixture(title)
  if(family==='facet') return svg(`<g clip-path="url(#p)"><rect x="60" y="60" width="330" height="160" fill="#f7f7f7"/><polyline points="80,190 150,150 220,170 300,100 370,130" fill="none" stroke="#4477AA"/><circle cx="150" cy="150" r="4" fill="#4477AA"/><text x="70" y="82">A</text></g><g><rect x="410" y="60" width="330" height="160" fill="#f7f7f7"/><path d="M430 185 C 510 110 620 210 720 95" fill="none" stroke="#CC6677"/><text x="420" y="82">B</text></g><g><rect x="60" y="245" width="680" height="170" fill="#fafafa"/><text x="70" y="270">C</text>${Array.from({length:50},(_,i)=>`<circle cx="${90+(i*43)%620}" cy="${285+(i*37)%110}" r="3" fill="${palette[i%4]}"/>`).join('')}</g><defs><clipPath id="p"><rect x="60" y="60" width="330" height="160"/></clipPath></defs>`,title)
  throw new Error(`unknown family ${family}`)
}

async function main(){
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined})
  const page=await browser.newPage({viewport:{width:1600,height:960}})
  page.setDefaultTimeout(15000)
  await page.addInitScript(()=>{
    window.__fixture={name:'initial.svg',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><text x="10" y="20">initial</text></svg>'}
    window.vib={
      openSvg:async()=>({filePath:`D:/stress/${window.__fixture.name}`,content:window.__fixture.svg}),
      discoverTools:async()=>[],checkPackages:async()=>({}),readPreferences:async()=>({version:1,rules:[]}),readConversation:async()=>({version:1,messages:[]}),writeConversation:async(p)=>({version:1,...p}),visionStatus:async()=>({configured:false,baseUrl:'',model:''}),aiStatus:async()=>({defaultProvider:'deepseek',providers:[]}),
    }
  })
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'})
  if(!(await page.locator('.inspector-panel').isVisible())) await page.getByLabel('切换属性面板').click()
  const requested=process.argv[2] || process.env.STRESS_CASE || ''
  const runCases=requested ? cases.filter(([name])=>name===requested) : cases
  if(requested && !runCases.length) throw new Error(`unknown STRESS_CASE ${requested}`)
  const results=[]
  for(const [name,family,opts] of runCases){
    const markup=fixture(name,family,opts)
    await page.evaluate((f)=>{window.__fixture=f},{name:`${name}.svg`,svg:markup})
    const start=Date.now()
    await page.getByRole('button',{name:/打开图/}).click()
    await page.waitForFunction((n)=>document.querySelector('.canvas-head strong')?.textContent===n,`${name}.svg`)
    await page.waitForFunction(()=>document.querySelectorAll('[data-vib-object]').length>1)
    // VisualCanvas measures SVG objects and centers the stage in a scheduled
    // animation frame. Do not measure click coordinates in that one-frame
    // transition window.
    await page.waitForTimeout(90)
    const loadMs=Date.now()-start
    const stats=await page.evaluate(()=>({
      objects:document.querySelectorAll('[data-vib-object]').length,
      hitTargets:document.querySelectorAll('[data-vib-hit-target]').length,
      hitCircles:document.querySelectorAll('[data-vib-hit-layer] circle').length,
      denseNote:Boolean(document.querySelector('.layer-density-note')),
      layerButtons:document.querySelectorAll('.layer-list button').length,
    }))
    let selected=0
    const densePoint=Boolean(opts.dense)
    if(densePoint){
      const target=page.locator('.svg-stage [data-vib-object] circle').first(); const b=await target.boundingBox(); if(b){ await page.mouse.click(b.x+b.width/2,b.y+b.height/2); selected=await page.locator('[data-vib-object][data-selected="true"]').count() }
    }else{
      const proxyCircle=page.locator('[data-vib-hit-target] circle,[data-vib-hit-target] ellipse').first()
      const proxy=page.locator('[data-vib-hit-target]').first()
      if(await proxyCircle.count()) await proxyCircle.click({force:true}).catch(()=>{})
      else if(await proxy.count()) await proxy.locator('path,polyline,line,polygon').first().click({force:true}).catch(()=>{})
      else {
        const target=page.locator('.svg-stage [data-vib-object]:not([data-vib-role="background"])').locator('path,rect,circle,ellipse,polyline,line,polygon,image').first()
        if(await target.count()) await target.click({force:true}).catch(()=>{})
      }
      selected=await page.locator('[data-vib-object][data-selected="true"]').count()
    }
    const title=page.locator('.svg-stage text').filter({hasText:name.replaceAll('_',' ')}).first()
    let titleEditable=false
    let titleBlocker=''
    await title.scrollIntoViewIfNeeded().catch(()=>{})
    const tb=await title.evaluate((node)=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}}).catch(()=>null)
    const titlePre=tb ? await page.evaluate(()=>{const stage=document.querySelector('.svg-stage-shell')?.getBoundingClientRect();return{stage:stage?{x:stage.x,y:stage.y,w:stage.width,h:stage.height}:null,aiVisible:Boolean(document.querySelector('.ai-panel') && getComputedStyle(document.querySelector('.ai-panel')).display!=='none'),inspectorVisible:Boolean(document.querySelector('.inspector-panel') && getComputedStyle(document.querySelector('.inspector-panel')).display!=='none')}}) : null
    if(tb){ await page.mouse.dblclick(tb.x+tb.width/2,tb.y+tb.height/2); titleEditable=await page.locator('.inline-text-editor').isVisible().catch(()=>false); if(titleEditable) await page.getByLabel('编辑文字内容').press('Escape'); else titleBlocker=await page.evaluate(({x,y,label,pre,tb})=>{const e=document.elementFromPoint(x,y);const stage=document.querySelector('.svg-stage-shell')?.getBoundingClientRect();const scroll=document.querySelector('.canvas-scroll');const texts=Array.from(document.querySelectorAll('.svg-stage text')).filter(t=>(t.textContent||'').includes(label)).map(t=>({html:t.outerHTML,parent:t.parentElement?.outerHTML?.slice(0,400),box:(()=>{const r=t.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()}));return JSON.stringify({pre,tb,element:e?`${e.tagName}.${e.className||''}`:'none',point:{x,y},stage:stage?{x:stage.x,y:stage.y,w:stage.width,h:stage.height}:null,aiVisible:Boolean(document.querySelector('.ai-panel') && getComputedStyle(document.querySelector('.ai-panel')).display!=='none'),inspectorVisible:Boolean(document.querySelector('.inspector-panel') && getComputedStyle(document.querySelector('.inspector-panel')).display!=='none'),scroll:scroll?{left:scroll.scrollLeft,top:scroll.scrollTop}:null,stageCount:document.querySelectorAll('.svg-stage').length,texts})},{x:tb.x+tb.width/2,y:tb.y+tb.height/2,label:name.replaceAll('_',' '),pre:titlePre,tb}) }
    const highDensity=stats.objects>=300
    const passed=stats.objects>1 && selected>=1 && titleEditable && (!densePoint || selected===1) && (!highDensity || stats.layerButtons<=120) && (!densePoint || stats.hitCircles===0) && loadMs<8000
    results.push({name,family,objects:stats.objects,loadMs,selected,hitTargets:stats.hitTargets,hitCircles:stats.hitCircles,layerButtons:stats.layerButtons,denseNote:stats.denseNote,titleEditable,titleBlocker,passed})
    if(!passed) console.log('FAIL',results[results.length-1])
  }
  const failed=results.filter(r=>!r.passed)
  const summary={cases:results.length,passed:results.length-failed.length,failed:failed.length,maxLoadMs:Math.max(...results.map(r=>r.loadMs)),maxObjects:Math.max(...results.map(r=>r.objects)),failures:failed,allPassed:failed.length===0}
  console.log(JSON.stringify(summary,null,2))
  console.log(JSON.stringify(results,null,2))
  await browser.close()
  if(failed.length) process.exit(1)
}

main().catch((error)=>{console.error(error);process.exit(1)})
