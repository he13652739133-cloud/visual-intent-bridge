const path=require('node:path')
const fs=require('node:fs')
const { _electron:electron, chromium }=require('playwright')

const CASES=[
['py_circos_like','python',`import os, numpy as np, matplotlib.pyplot as plt
from matplotlib.patches import Wedge, PathPatch
from matplotlib.path import Path
rng=np.random.default_rng(21); fig,ax=plt.subplots(figsize=(7,7)); ax.set_aspect('equal'); ax.axis('off')
N=12
for i in range(N):
 a0=i*360/N+2; a1=(i+1)*360/N-2; ax.add_patch(Wedge((0,0),1.0,a0,a1,width=.13)); th=np.deg2rad((a0+a1)/2); ax.text(1.13*np.cos(th),1.13*np.sin(th),f'C{i+1}',ha='center',va='center',fontsize=8)
for k in range(140):
 i,j=rng.choice(N,2,replace=False); a=(i+.5)*2*np.pi/N; b=(j+.5)*2*np.pi/N; p0=np.array([.87*np.cos(a),.87*np.sin(a)]); p1=np.array([.87*np.cos(b),.87*np.sin(b)]); verts=[p0,[0,0],[0,0],p1]; ax.add_patch(PathPatch(Path(verts,[Path.MOVETO,Path.CURVE4,Path.CURVE4,Path.CURVE4]),fill=False,lw=.35,alpha=.22))
ax.set_xlim(-1.35,1.35); ax.set_ylim(-1.35,1.35); ax.set_title('Circos-like chord structure'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
['py_genome_tracks','python',`import os, numpy as np, matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
rng=np.random.default_rng(22); fig,ax=plt.subplots(figsize=(10,5.5)); L=1000
for track in range(5):
 y=4-track; ax.hlines(y,0,L,lw=.6)
 for _ in range(55):
  x=float(rng.uniform(0,L-30)); w=float(rng.uniform(6,45)); ax.add_patch(Rectangle((x,y-.13),w,.26))
 xs=rng.uniform(0,L,70); vals=rng.uniform(.08,.35,70); ax.vlines(xs,y+.18,y+.18+vals,lw=.5)
 ax.text(-25,y,f'Track {track+1}',ha='right',va='center',fontsize=8)
ax.set_xlim(-150,L+20); ax.set_ylim(-.5,4.8); ax.set_xlabel('Genomic coordinate'); ax.set_yticks([]); ax.set_title('Genome track stress'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
['py_phylogeny','python',`import os, numpy as np, matplotlib.pyplot as plt
fig,ax=plt.subplots(figsize=(9,7)); leaves=64; ys=np.arange(leaves); levels=[[(0,float(y)) for y in ys]]
x=0
current=[float(y) for y in ys]
for depth in range(6):
 nx=depth+1; nxt=[]
 for i in range(0,len(current),2):
  y1,y2=current[i],current[i+1]; ym=(y1+y2)/2; ax.plot([depth,depth+1],[y1,y1],lw=.6); ax.plot([depth,depth+1],[y2,y2],lw=.6); ax.plot([depth+1,depth+1],[y1,y2],lw=.6); nxt.append(ym)
 current=nxt
for i,y in enumerate(ys): ax.text(-.08,y,f'S{i+1}',ha='right',va='center',fontsize=5)
ax.set_xlim(-1,6.3); ax.set_ylim(-1,64); ax.set_yticks([]); ax.set_xlabel('Tree depth'); ax.set_title('Phylogenetic tree stress'); fig.tight_layout(); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
['py_clustered_heatmap','python',`import os, numpy as np, seaborn as sns, matplotlib.pyplot as plt
rng=np.random.default_rng(23); z=rng.normal(size=(52,38)); g=sns.clustermap(z,figsize=(8,7),xticklabels=False,yticklabels=False,cmap='vlag'); g.ax_heatmap.set_xlabel('Samples'); g.ax_heatmap.set_ylabel('Features'); g.fig.suptitle('Seaborn clustered heatmap',y=.995); g.fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
['py_upset_like','python',`import os, numpy as np, matplotlib.pyplot as plt
rng=np.random.default_rng(24); combos=34; sets=6; counts=np.sort(rng.integers(5,180,combos))[::-1]; membership=rng.integers(0,2,(combos,sets)); membership[membership.sum(1)==0,0]=1
fig=plt.figure(figsize=(9,6)); gs=fig.add_gridspec(2,1,height_ratios=[2,1],hspace=.06); a=fig.add_subplot(gs[0]); b=fig.add_subplot(gs[1],sharex=a); a.bar(np.arange(combos),counts); a.set_ylabel('Intersection size'); a.set_title('UpSet-like intersection matrix'); a.tick_params(axis='x',labelbottom=False)
for x,row in enumerate(membership):
 ys=np.where(row)[0]; b.scatter([x]*sets,np.arange(sets),s=10,alpha=.18); b.scatter([x]*len(ys),ys,s=18);
 if len(ys)>1:b.plot([x,x],[ys.min(),ys.max()],lw=.7)
b.set_yticks(range(sets),[f'Set {i+1}' for i in range(sets)]); b.set_xlabel('Intersection'); fig.savefig(os.environ['VIB_OUTPUT_PATH'])`],
['py_plotly_sankey','python',`import os, numpy as np, plotly.graph_objects as go
rng=np.random.default_rng(25); n=28; src=[]; tgt=[]; val=[]
for _ in range(80):
 s=int(rng.integers(0,n-1)); t=int(rng.integers(s+1,n)); src.append(s); tgt.append(t); val.append(float(rng.uniform(.5,8)))
fig=go.Figure(go.Sankey(node=dict(label=[f'N{i}' for i in range(n)],pad=8,thickness=10),link=dict(source=src,target=tgt,value=val))); fig.update_layout(title_text='Plotly Sankey stress',font_size=9,width=850,height=550); fig.write_image(os.environ['VIB_OUTPUT_PATH'],format='svg')`],
['py_plotly_sunburst','python',`import os, plotly.graph_objects as go
labels=['Root']; parents=['']; values=[100]
for i in range(8):
 labels.append(f'G{i}'); parents.append('Root'); values.append(12)
 for j in range(5): labels.append(f'G{i}-{j}'); parents.append(f'G{i}'); values.append(2)
fig=go.Figure(go.Sunburst(labels=labels,parents=parents,values=values,branchvalues='total')); fig.update_layout(title_text='Plotly sunburst stress',width=700,height=650); fig.write_image(os.environ['VIB_OUTPUT_PATH'],format='svg')`],
['r_igraph_network','r',`library(igraph); library(svglite); set.seed(26); g<-sample_pa(150,m=2,directed=FALSE); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,6); plot(g,vertex.size=3,vertex.label=NA,edge.width=.4,main='R igraph network'); dev.off()`],
['r_ggraph_network','r',`library(igraph); library(ggraph); library(ggplot2); library(svglite); set.seed(27); g<-sample_pa(120,m=2,directed=FALSE); p<-ggraph(g,layout='fr')+geom_edge_link(alpha=.25,linewidth=.25)+geom_node_point(size=1.5)+ggtitle('R ggraph network')+theme_void(); svglite(Sys.getenv('VIB_OUTPUT_PATH'),7,6); print(p); dev.off()`],
['r_patchwork_mixed','r',`library(ggplot2); library(patchwork); library(svglite); set.seed(28); a<-ggplot(data.frame(x=1:30,y=cumsum(rnorm(30))),aes(x,y))+geom_line()+geom_point(size=1)+ggtitle('Line'); b<-ggplot(data.frame(x=rnorm(500),y=rnorm(500)),aes(x,y))+geom_point(alpha=.4,size=.6)+ggtitle('Scatter'); d<-expand.grid(x=1:25,y=1:18); d$z<-rnorm(nrow(d)); c<-ggplot(d,aes(x,y,fill=z))+geom_tile()+ggtitle('Heatmap')+theme_void(); e<-ggplot(data.frame(g=rep(LETTERS[1:4],each=100),v=rnorm(400)),aes(g,v,fill=g))+geom_violin()+geom_boxplot(width=.1)+guides(fill='none')+ggtitle('Violin'); p<-(a|b)/(c|e); svglite(Sys.getenv('VIB_OUTPUT_PATH'),9,6); print(p); dev.off()`]
]

async function generate(root){
 const app=await electron.launch({args:['.'],cwd:root}); const out=[]
 try{const page=await app.firstWindow();await page.waitForLoadState('domcontentloaded');for(const [name,backend,code] of CASES){try{const run=await page.evaluate(({name,backend,code})=>window.vib.runGeneratedFigure({backend,filename:`${name}.svg`,title:name,code}),{name,backend,code});out.push({name,backend,path:run.outputPath,content:run.content});console.log('generated',name,run.content.length)}catch(e){out.push({name,backend,generationError:String(e)});console.log('GEN_FAIL',name,String(e))}}}finally{await app.close()}return out
}

async function inspect(fixtures){
 const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'; const browser=await chromium.launch({headless:true,executablePath:fs.existsSync(edge)?edge:undefined}); const page=await browser.newPage({viewport:{width:1600,height:960}});page.setDefaultTimeout(25000)
 await page.addInitScript(()=>{window.__fixture={filePath:'',content:''};window.vib={openSvg:async()=>window.__fixture,discoverTools:async()=>[],checkPackages:async()=>({}),aiStatus:async()=>({defaultProvider:'deepseek',providers:[]}),readPreferences:async()=>({version:1,rules:[]}),readConversation:async()=>({version:1,messages:[]}),writeConversation:async p=>({version:1,...p}),visionStatus:async()=>({configured:false,baseUrl:'',model:''})}})
 await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'}); const results=[]
 for(const f of fixtures){if(f.generationError){results.push({...f,passed:false});continue} await page.evaluate(x=>window.__fixture={filePath:x.path,content:x.content},f);const start=Date.now();await page.getByRole('button',{name:/打开图/}).click();await page.waitForFunction(n=>document.querySelector('.canvas-head strong')?.textContent?.includes(n),f.name+'.svg');await page.waitForTimeout(100);const loadMs=Date.now()-start
 const stats=await page.evaluate(()=>({objects:document.querySelectorAll('.svg-stage [data-vib-object]').length,data:document.querySelectorAll('.svg-stage [data-vib-role="data"]').length,textRole:document.querySelectorAll('.svg-stage [data-vib-role="text"]').length,texts:document.querySelectorAll('.svg-stage text').length,uses:document.querySelectorAll('.svg-stage use').length,paths:document.querySelectorAll('.svg-stage path').length,rects:document.querySelectorAll('.svg-stage rect').length,images:document.querySelectorAll('.svg-stage image').length,hitTargets:document.querySelectorAll('.svg-stage [data-vib-hit-target]').length,layerButtons:document.querySelectorAll('.layer-list button').length,denseNote:Boolean(document.querySelector('.layer-density-note'))}))
 const point=await page.evaluate(()=>{const stage=document.querySelector('.svg-stage-shell')?.getBoundingClientRect();if(!stage)return null;for(const w of document.querySelectorAll('.svg-stage [data-vib-object]')){if(w.dataset.vibRole==='background')continue;for(const n of [w.firstElementChild,w]){if(!n)continue;const r=n.getBoundingClientRect();const pts=[[r.left+r.width/2,r.top+r.height/2],[r.left+2,r.top+2],[r.right-2,r.bottom-2]];for(const [x,y] of pts){if(x<stage.left||x>stage.right||y<stage.top||y>stage.bottom)continue;const e=document.elementFromPoint(x,y);if(e?.closest('[data-vib-object],[data-vib-hit-target]'))return{x,y}}}}return null})
 let selected=0;if(point){await page.mouse.click(point.x,point.y);await page.waitForTimeout(40);selected=await page.locator('.svg-stage [data-vib-object][data-selected="true"]').count()}
 const tr=await page.evaluate(()=>{for(const t of document.querySelectorAll('.svg-stage text')){const r=t.getBoundingClientRect();if(r.width>2&&r.height>2)return{x:r.x,y:r.y,w:r.width,h:r.height}}return null});let textEditable=false;if(tr){await page.mouse.dblclick(tr.x+tr.w/2,tr.y+tr.h/2);textEditable=await page.locator('.inline-text-editor').isVisible().catch(()=>false);if(textEditable)await page.getByLabel('编辑文字内容').press('Escape')}
 const high=stats.objects>=300;const passed=stats.objects>0&&selected>0&&(!stats.texts||textEditable)&&(!high||stats.layerButtons<=120)&&loadMs<12000;results.push({name:f.name,backend:f.backend,loadMs,...stats,selected,textEditable,passed});if(!passed)console.log('FAIL',results.at(-1))}
 await browser.close();return results
}
async function main(){const root=path.resolve(__dirname,'..');const fixtures=await generate(root);const results=await inspect(fixtures);const failed=results.filter(x=>!x.passed);console.log(JSON.stringify({cases:results.length,passed:results.length-failed.length,failed:failed.length,failures:failed},null,2));console.log(JSON.stringify(results,null,2));if(failed.length)process.exitCode=1}
main().catch(e=>{console.error(e);process.exit(1)})
