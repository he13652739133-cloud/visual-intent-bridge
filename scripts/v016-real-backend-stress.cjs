const path = require('node:path')
const fs = require('node:fs')
const { _electron: electron, chromium } = require('playwright')

const PY_CASES = [
  ['py_dense_scatter', `import os, numpy as np, matplotlib.pyplot as plt
rng=np.random.default_rng(3); n=1600
x=rng.normal(size=n); y=.55*x+rng.normal(size=n)*.8; c=rng.integers(0,4,n)
fig,ax=plt.subplots(figsize=(7.2,4.6)); ax.scatter(x,y,c=c,s=12,alpha=.55); ax.set(xlabel='Exposure',ylabel='Outcome',title='Python dense scatter'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_pcolormesh', `import os, numpy as np, matplotlib.pyplot as plt
x=np.linspace(-3,3,48); y=np.linspace(-2,2,36); X,Y=np.meshgrid(x,y); Z=np.sin(X)*np.cos(1.5*Y)
fig,ax=plt.subplots(figsize=(7,4.6)); m=ax.pcolormesh(X,Y,Z,shading='auto'); fig.colorbar(m,ax=ax); ax.set_title('Python pcolormesh'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_heatmap_image', `import os, numpy as np, matplotlib.pyplot as plt
rng=np.random.default_rng(4); z=rng.normal(size=(70,90))
fig,ax=plt.subplots(figsize=(7,4.6)); im=ax.imshow(z,aspect='auto',interpolation='nearest'); fig.colorbar(im,ax=ax); ax.set_title('Python raster heatmap'); ax.set_xlabel('Sample'); ax.set_ylabel('Feature'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_violin_box', `import os, numpy as np, matplotlib.pyplot as plt
rng=np.random.default_rng(5); d=[rng.normal(i*.4,1,180) for i in range(5)]
fig,ax=plt.subplots(figsize=(7,4.6)); ax.violinplot(d,showmeans=False,showmedians=True); ax.boxplot(d,widths=.14,showfliers=False); ax.set_title('Python violin and box'); ax.set_xlabel('Group'); ax.set_ylabel('Value'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_pie_donut', `import os, matplotlib.pyplot as plt
fig,axs=plt.subplots(1,2,figsize=(7.4,3.8)); vals=[34,27,21,18]
axs[0].pie(vals,labels=['A','B','C','D'],autopct='%1.0f%%'); axs[0].set_title('Pie')
axs[1].pie(vals,labels=['A','B','C','D'],wedgeprops={'width':.38}); axs[1].set_title('Donut'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_contour_quiver', `import os, numpy as np, matplotlib.pyplot as plt
x=np.linspace(-3,3,34); y=np.linspace(-2,2,28); X,Y=np.meshgrid(x,y); Z=np.sin(X)*np.cos(Y)
fig,axs=plt.subplots(1,2,figsize=(8,3.8)); axs[0].contourf(X,Y,Z,levels=14); axs[0].contour(X,Y,Z,levels=8,colors='k',linewidths=.4); axs[0].set_title('Contour')
step=3; axs[1].quiver(X[::step,::step],Y[::step,::step],np.cos(X)[::step,::step],np.sin(Y)[::step,::step]); axs[1].set_title('Quiver'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_networkx', `import os, numpy as np, matplotlib.pyplot as plt, networkx as nx
G=nx.barabasi_albert_graph(120,2,seed=4); pos=nx.spring_layout(G,seed=4,iterations=30)
fig,ax=plt.subplots(figsize=(7,5)); nx.draw_networkx_edges(G,pos,ax=ax,width=.5,alpha=.35); nx.draw_networkx_nodes(G,pos,ax=ax,node_size=24); ax.set_title('Python network'); ax.set_axis_off(); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_microscopy', `import os, numpy as np, matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
rng=np.random.default_rng(8); img=np.clip(rng.normal(.25,.09,(180,260,3)),0,1); img[:,:,1]+=np.exp(-((np.indices((180,260))[0]-90)**2+(np.indices((180,260))[1]-130)**2)/1800)[...,None][:,:,0]*.55
fig,ax=plt.subplots(figsize=(7,4.5)); ax.imshow(np.clip(img,0,1)); ax.add_patch(Rectangle((25,25),80,55,fill=False,linewidth=2)); ax.plot([175,235],[155,155],linewidth=4); ax.text(28,20,'ROI',fontsize=11); ax.set_title('Python microscopy annotation'); ax.axis('off'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
  ['py_multipanel', `import os, numpy as np, matplotlib.pyplot as plt
rng=np.random.default_rng(9); fig,axs=plt.subplots(2,3,figsize=(9,5.8))
x=np.arange(20); axs[0,0].plot(x,np.sin(x/3),marker='o',ms=3); axs[0,0].set_title('Line')
axs[0,1].scatter(rng.normal(size=500),rng.normal(size=500),s=7,alpha=.5); axs[0,1].set_title('Scatter')
axs[0,2].hist(rng.normal(size=600),bins=24); axs[0,2].set_title('Histogram')
axs[1,0].imshow(rng.normal(size=(25,30)),aspect='auto'); axs[1,0].set_title('Heatmap')
m=rng.normal(size=15); e=rng.uniform(.1,.35,15); axs[1,1].errorbar(np.arange(15),m,yerr=e,fmt='o'); axs[1,1].set_title('Error bars')
axs[1,2].bar(['A','B','C','D'],[4,7,5,8]); axs[1,2].set_title('Bars'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
]

const R_CASES = [
  ['r_dense_scatter', `library(ggplot2); library(svglite); set.seed(11); d<-data.frame(x=rnorm(1600),y=rnorm(1600),g=factor(sample(1:4,1600,TRUE))); p<-ggplot(d,aes(x,y,color=g))+geom_point(alpha=.55,size=1.2)+labs(title='R dense scatter',x='Exposure',y='Outcome')+theme_minimal(); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7.2,4.6); print(p); dev.off()`],
  ['r_heatmap', `library(ggplot2); library(svglite); set.seed(12); d<-expand.grid(x=1:42,y=1:30); d$z<-rnorm(nrow(d)); p<-ggplot(d,aes(x,y,fill=z))+geom_tile()+labs(title='R geom tile',x='Sample',y='Feature')+theme_minimal(); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,4.6); print(p); dev.off()`],
  ['r_violin_box', `library(ggplot2); library(svglite); set.seed(13); d<-data.frame(g=factor(rep(LETTERS[1:5],each=180)),v=rnorm(900,rep(seq(0,1.6,length.out=5),each=180))); p<-ggplot(d,aes(g,v,fill=g))+geom_violin(trim=FALSE,alpha=.55)+geom_boxplot(width=.12,outlier.shape=NA)+labs(title='R violin box')+theme_classic()+guides(fill='none'); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,4.6); print(p); dev.off()`],
  ['r_forest', `library(ggplot2); library(svglite); set.seed(14); d<-data.frame(term=paste0('Term ',1:36),est=rnorm(36),se=runif(36,.08,.3)); d$lo<-d$est-1.96*d$se; d$hi<-d$est+1.96*d$se; p<-ggplot(d,aes(est,reorder(term,est)))+geom_errorbarh(aes(xmin=lo,xmax=hi),height=.2)+geom_point()+geom_vline(xintercept=0,lty=2)+labs(title='R forest plot',x='Estimate',y=NULL)+theme_minimal(base_size=8); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,7); print(p); dev.off()`],
  ['r_facet', `library(ggplot2); library(svglite); set.seed(15); d<-data.frame(x=rnorm(1000),y=rnorm(1000),g=factor(sample(LETTERS[1:4],1000,TRUE))); p<-ggplot(d,aes(x,y))+geom_point(alpha=.45,size=.8)+facet_wrap(~g,ncol=2)+labs(title='R faceted scatter')+theme_bw(); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,5.4); print(p); dev.off()`],
  ['r_survival', `library(survival); library(svglite); set.seed(16); n<-220; time<-rexp(n,.08); status<-rbinom(n,1,.72); grp<-factor(sample(c('A','B'),n,TRUE)); fit<-survfit(Surv(time,status)~grp); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,4.8); plot(fit,col=c('#3366aa','#aa5533'),lwd=1.5,xlab='Time',ylab='Survival',main='R Kaplan Meier'); legend('topright',legend=levels(grp),col=c('#3366aa','#aa5533'),lty=1,bty='n'); dev.off()`],
  ['r_sf_grid', `library(sf); library(ggplot2); library(svglite); bb<-st_bbox(c(xmin=0,ymin=0,xmax=10,ymax=7),crs=st_crs(4326)); g<-st_make_grid(st_as_sfc(bb),n=c(16,12)); s<-st_sf(value=seq_along(g),geometry=g); p<-ggplot(s)+geom_sf(aes(fill=value),color='white',linewidth=.08)+labs(title='R sf grid map')+theme_void(); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,4.8); print(p); dev.off()`],
  ['r_polar', `library(ggplot2); library(svglite); d<-data.frame(g=LETTERS[1:8],v=c(7,4,9,6,3,8,5,7)); p<-ggplot(d,aes(g,v,fill=g))+geom_col()+coord_polar()+labs(title='R polar bars')+theme_minimal()+guides(fill='none'); svglite(Sys.getenv('VIB_OUTPUT_PATH'),6,5.5); print(p); dev.off()`],
]

async function generate(root) {
  const app = await electron.launch({ args:['.'], cwd:root })
  const out=[]
  try {
    const page=await app.firstWindow(); await page.waitForLoadState('domcontentloaded')
    for (const [name,code] of [...PY_CASES.map(x=>[...x,'python']),...R_CASES.map(x=>[...x,'r'])]) {
      const backend=arguments // no-op to keep lintless CJS simple
      const kind = PY_CASES.some(c=>c[0]===name) ? 'python' : 'r'
      const run=await page.evaluate(({name,code,kind})=>window.vib.runGeneratedFigure({backend:kind,filename:`${name}.svg`,title:name,code}),{name,code,kind})
      out.push({name,backend:kind,path:run.outputPath,content:run.content,scriptPath:run.scriptPath})
      console.log('generated',name,run.content.length)
    }
  } finally { await app.close() }
  return out
}

async function inspect(root, fixtures) {
  const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined})
  const page=await browser.newPage({viewport:{width:1600,height:960}}); page.setDefaultTimeout(25000)
  await page.addInitScript(()=>{
    window.__fixture={filePath:'',content:''}
    window.vib={
      openSvg:async()=>window.__fixture,
      discoverTools:async()=>[], checkPackages:async()=>({svglite:true,ggplot2:true}),
      aiStatus:async()=>({defaultProvider:'deepseek',providers:[]}),
      readPreferences:async()=>({version:1,rules:[]}), readConversation:async()=>({version:1,messages:[]}), writeConversation:async p=>({version:1,...p}),
      visionStatus:async()=>({configured:false,baseUrl:'',model:''}),
    }
  })
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'})
  const results=[]
  for (const fixture of fixtures) {
    await page.evaluate(f=>{window.__fixture={filePath:f.path,content:f.content}},fixture)
    const start=Date.now(); await page.getByRole('button',{name:/打开图/}).click();
    await page.waitForFunction(name=>document.querySelector('.canvas-head strong')?.textContent?.includes(name),fixture.name+'.svg')
    await page.waitForTimeout(120)
    const loadMs=Date.now()-start
    const stats=await page.evaluate(()=>({
      objects:document.querySelectorAll('.svg-stage [data-vib-object]').length,
      data:document.querySelectorAll('.svg-stage [data-vib-role="data"]').length,
      textRole:document.querySelectorAll('.svg-stage [data-vib-role="text"]').length,
      texts:document.querySelectorAll('.svg-stage text').length,
      uses:document.querySelectorAll('.svg-stage use').length,
      images:document.querySelectorAll('.svg-stage image').length,
      hitTargets:document.querySelectorAll('.svg-stage [data-vib-hit-target]').length,
      layerButtons:document.querySelectorAll('.layer-list button').length,
      denseNote:Boolean(document.querySelector('.layer-density-note')),
    }))
    // Find one actual clickable visual point using browser hit testing.
    const click=await page.evaluate(()=>{
      const stage=document.querySelector('.svg-stage-shell')?.getBoundingClientRect(); if(!stage)return null
      const nodes=Array.from(document.querySelectorAll('.svg-stage [data-vib-object]')).filter(n=>n.dataset.vibRole!=='background'&&n.dataset.hidden!=='true')
      for(const w of nodes){ const candidates=[w.firstElementChild,w].filter(Boolean); for(const n of candidates){const r=n.getBoundingClientRect(); if(!r.width&&!r.height)continue; const pts=[[r.left+r.width/2,r.top+r.height/2],[r.left+Math.min(3,r.width/3),r.top+Math.min(3,r.height/3)],[r.right-Math.min(3,r.width/3),r.bottom-Math.min(3,r.height/3)]]; for(const [x,y] of pts){if(x<stage.left||x>stage.right||y<stage.top||y>stage.bottom)continue; const e=document.elementFromPoint(x,y); if(e?.closest('[data-vib-object],[data-vib-hit-target]'))return{x,y}} }} return null
    })
    let selected=0
    if(click){await page.mouse.click(click.x,click.y); await page.waitForTimeout(40); selected=await page.locator('.svg-stage [data-vib-object][data-selected="true"]').count()}
    // Edit first visible live text.
    const textRect=await page.evaluate(()=>{for(const t of document.querySelectorAll('.svg-stage text')){const r=t.getBoundingClientRect(); if(r.width>2&&r.height>2)return{x:r.x,y:r.y,w:r.width,h:r.height}} return null})
    let textEditable=false
    if(textRect){await page.mouse.dblclick(textRect.x+textRect.w/2,textRect.y+textRect.h/2); textEditable=await page.locator('.inline-text-editor').isVisible().catch(()=>false); if(textEditable)await page.getByLabel('编辑文字内容').press('Escape')}
    const highDensity=stats.objects>=300
    const suspiciousUseAsText = stats.uses>250 && stats.data===0 && stats.textRole>0
    const minDataByCase={py_dense_scatter:1200,py_pcolormesh:1200,py_pie_donut:8,py_networkx:100,py_multipanel:450,r_dense_scatter:1200,r_heatmap:1000,r_facet:800,r_sf_grid:150,r_polar:8}
    const semanticDataOk=stats.data>=(minDataByCase[fixture.name]||0)
    const passed=stats.objects>0 && selected>0 && (!stats.texts||textEditable) && (!highDensity||stats.layerButtons<=120) && !suspiciousUseAsText && semanticDataOk && loadMs<10000
    const row={name:fixture.name,backend:fixture.backend,loadMs,...stats,selected,textEditable,suspiciousUseAsText,semanticDataOk,passed}
    results.push(row); if(!passed)console.log('FAIL',row)
  }
  await browser.close(); return results
}

async function main(){
  const root=path.resolve(__dirname,'..')
  const fixtures=await generate(root)
  const results=await inspect(root,fixtures)
  const failed=results.filter(x=>!x.passed)
  const summary={cases:results.length,passed:results.length-failed.length,failed:failed.length,maxObjects:Math.max(...results.map(x=>x.objects)),maxLoadMs:Math.max(...results.map(x=>x.loadMs)),failures:failed}
  console.log(JSON.stringify(summary,null,2)); console.log(JSON.stringify(results,null,2)); if(failed.length)process.exitCode=1
}
main().catch(e=>{console.error(e);process.exit(1)})
