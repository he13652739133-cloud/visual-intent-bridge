const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { _electron: electron } = require('playwright')

function buildPanelCsv(filePath) {
  const rows = ['firm,year,x,y']
  for (let firm = 1; firm <= 18; firm += 1) {
    const firmEffect = firm * 0.31
    const clusterShock = ((firm % 5) - 2) * 0.17
    for (let t = 0; t < 8; t += 1) {
      const year = 2017 + t
      const x = ((firm * 7 + t * 3) % 19) / 4 + firm * 0.043 + t * 0.137
      const yearEffect = (t - 3.5) * 0.23
      const noise = (((firm * (t + 2)) % 9) - 4) * 0.041
      const y = 1.8 * x + firmEffect + yearEffect + clusterShock + noise
      rows.push(`${firm},${year},${x.toFixed(8)},${y.toFixed(8)}`)
    }
  }
  fs.writeFileSync(filePath, `${rows.join('\n')}\n`, 'utf8')
}

function parseRows(preview) {
  const lines = String(preview || '').trim().split(/\r?\n/).filter(Boolean)
  if (lines.length < 2) return []
  const header = lines[0].split(',')
  return lines.slice(1).map((line) => {
    const parts = line.split(',')
    return Object.fromEntries(header.map((key, index) => [key, parts[index]]))
  })
}

function resultMap(run) {
  const table = run.artifacts.find((artifact) => artifact.name === 'analysis-table.csv')
  const rows = parseRows(table?.preview)
  return Object.fromEntries(rows.map((row) => [row.model, {
    coef: Number(row.coef),
    se: Number(row.se),
    cluster: row.cluster,
    entityFe: row.entity_fe,
    timeFe: row.time_fe,
  }]))
}

function close(a, b, tol = 1e-6) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol
}

const MODEL_SPEC = {
  dependent: 'y',
  independent: ['x'],
  fixedEffects: ['firm', 'year'],
  clusterBy: ['firm'],
  standardErrors: 'clustered',
}

const R_CODE = String.raw`
d <- read.csv(Sys.getenv("VIB_DATA_PATH"), stringsAsFactors=FALSE)
out <- Sys.getenv("VIB_OUTPUT_CSV")
cluster_se <- function(fit, cluster) {
  X <- model.matrix(fit)
  u <- residuals(fit)
  groups <- unique(cluster)
  meat <- matrix(0, ncol(X), ncol(X))
  for (g in groups) {
    idx <- which(cluster == g)
    score <- crossprod(X[idx,,drop=FALSE], u[idx])
    meat <- meat + score %*% t(score)
  }
  N <- nrow(X); K <- fit$rank; G <- length(groups)
  bread <- solve(crossprod(X))
  adj <- (G/(G-1))*((N-1)/(N-K))
  V <- adj * bread %*% meat %*% bread
  sqrt(diag(V))
}
fit_ols <- lm(y ~ x, data=d)
fit_cluster <- lm(y ~ x, data=d)
se_cluster <- cluster_se(fit_cluster, d$firm)
fit_fe <- lm(y ~ x + factor(firm) + factor(year), data=d)
se_fe <- cluster_se(fit_fe, d$firm)
res <- data.frame(
  model=c("ols","cluster_ols","two_way_fe"),
  term="x",
  coef=c(coef(fit_ols)["x"], coef(fit_cluster)["x"], coef(fit_fe)["x"]),
  se=c(summary(fit_ols)$coefficients["x","Std. Error"], se_cluster[which(names(coef(fit_cluster))=="x")], se_fe[which(names(coef(fit_fe))=="x")]),
  cluster=c("none","firm","firm"),
  entity_fe=c("no","no","yes"),
  time_fe=c("no","no","yes")
)
write.csv(res, out, row.names=FALSE, quote=FALSE)
writeLines(c("backend=R","models=ols,cluster_ols,two_way_fe","cluster=firm","two_way_fe=firm+year"), Sys.getenv("VIB_OUTPUT_TEXT"))
`

const PYTHON_CODE = String.raw`
import csv, os, math

def transpose(a): return [list(row) for row in zip(*a)]
def matmul(a,b):
    bt=transpose(b)
    return [[sum(x*y for x,y in zip(row,col)) for col in bt] for row in a]
def inverse(a):
    n=len(a)
    aug=[list(map(float,a[i]))+[1.0 if i==j else 0.0 for j in range(n)] for i in range(n)]
    for col in range(n):
        pivot=max(range(col,n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-12: raise RuntimeError('singular matrix')
        aug[col],aug[pivot]=aug[pivot],aug[col]
        scale=aug[col][col]
        aug[col]=[v/scale for v in aug[col]]
        for r in range(n):
            if r==col: continue
            factor=aug[r][col]
            if factor: aug[r]=[rv-factor*cv for rv,cv in zip(aug[r],aug[col])]
    return [row[n:] for row in aug]
def fit_ols(X,y):
    xt=transpose(X); xtx=matmul(xt,X); inv=inverse(xtx)
    xty=[[sum(xt[i][r]*y[r] for r in range(len(y)))] for i in range(len(xt))]
    b=[row[0] for row in matmul(inv,xty)]
    u=[y[i]-sum(X[i][j]*b[j] for j in range(len(b))) for i in range(len(y))]
    return b,u,inv

def conventional_se(X,u,inv):
    n=len(X); k=len(X[0]); sigma=sum(v*v for v in u)/(n-k)
    return [math.sqrt(max(0.0,sigma*inv[i][i])) for i in range(k)]
def cluster_se(X,u,inv,clusters):
    n=len(X); k=len(X[0]); groups=sorted(set(clusters)); g=len(groups)
    meat=[[0.0]*k for _ in range(k)]
    for group in groups:
        score=[0.0]*k
        for i in range(n):
            if clusters[i] != group: continue
            for j in range(k): score[j] += X[i][j]*u[i]
        for a in range(k):
            for b in range(k): meat[a][b] += score[a]*score[b]
    adj=(g/(g-1))*((n-1)/(n-k))
    v=matmul(matmul(inv,meat),inv)
    return [math.sqrt(max(0.0,adj*v[i][i])) for i in range(k)]

src=os.environ['VIB_DATA_PATH']; out=os.environ['VIB_OUTPUT_CSV']
with open(src,newline='',encoding='utf-8') as f: rows=list(csv.DictReader(f))
firms=sorted({int(r['firm']) for r in rows}); years=sorted({int(r['year']) for r in rows})
y=[float(r['y']) for r in rows]; x=[float(r['x']) for r in rows]; cluster=[int(r['firm']) for r in rows]
X=[[1.0,xv] for xv in x]
b,u,inv=fit_ols(X,y); se=conventional_se(X,u,inv); cse=cluster_se(X,u,inv,cluster)
Xfe=[]
for r in rows:
    firm=int(r['firm']); year=int(r['year']); row=[1.0,float(r['x'])]
    row += [1.0 if firm==f else 0.0 for f in firms[1:]]
    row += [1.0 if year==yr else 0.0 for yr in years[1:]]
    Xfe.append(row)
bfe,ufe,invfe=fit_ols(Xfe,y); sef=cluster_se(Xfe,ufe,invfe,cluster)
with open(out,'w',newline='',encoding='utf-8') as f:
    w=csv.writer(f); w.writerow(['model','term','coef','se','cluster','entity_fe','time_fe'])
    w.writerow(['ols','x',f'{b[1]:.12f}',f'{se[1]:.12f}','none','no','no'])
    w.writerow(['cluster_ols','x',f'{b[1]:.12f}',f'{cse[1]:.12f}','firm','no','no'])
    w.writerow(['two_way_fe','x',f'{bfe[1]:.12f}',f'{sef[1]:.12f}','firm','yes','yes'])
with open(os.environ['VIB_OUTPUT_TEXT'],'w',encoding='utf-8') as f:
    f.write('backend=Python\nmodels=ols,cluster_ols,two_way_fe\ncluster=firm\ntwo_way_fe=firm+year\n')
`

const STATA_CODE = [
  'clear all',
  'set more off',
  'local data : environment VIB_DATA_PATH',
  'local outcsv : environment VIB_OUTPUT_CSV',
  'local outtxt : environment VIB_OUTPUT_TEXT',
  'import delimited using "`data\'", clear',
  'quietly regress y x',
  'scalar b_ols = _b[x]',
  'scalar se_ols = _se[x]',
  'quietly regress y x, vce(cluster firm)',
  'scalar b_cluster = _b[x]',
  'scalar se_cluster = _se[x]',
  'quietly regress y x i.firm i.year, vce(cluster firm)',
  'scalar b_fe = _b[x]',
  'scalar se_fe = _se[x]',
  'file open fc using "`outcsv\'", write replace',
  'file write fc "model,term,coef,se,cluster,entity_fe,time_fe" _n',
  'file write fc "ols,x," %18.12f (b_ols) "," %18.12f (se_ols) ",none,no,no" _n',
  'file write fc "cluster_ols,x," %18.12f (b_cluster) "," %18.12f (se_cluster) ",firm,no,no" _n',
  'file write fc "two_way_fe,x," %18.12f (b_fe) "," %18.12f (se_fe) ",firm,yes,yes" _n',
  'file close fc',
  'file open ft using "`outtxt\'", write replace',
  'file write ft "backend=Stata" _n "models=ols,cluster_ols,two_way_fe" _n "cluster=firm" _n "two_way_fe=firm+year" _n',
  'file close ft',
].join('\n')

async function main() {
  const root = path.resolve(__dirname, '..')
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vib-cross-backend-'))
  const sourcePath = path.join(tempDir, 'panel.csv')
  buildPanelCsv(sourcePath)
  const app = await electron.launch({ args: ['.'], cwd: root })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const tools = await page.evaluate(() => window.vib.discoverTools())
    const available = Object.fromEntries(tools.map((tool) => [String(tool.name).toLowerCase(), Boolean(tool.available)]))
    const jobs = [
      ['python', PYTHON_CODE],
      ['r', R_CODE],
      ['stata', STATA_CODE],
    ]
    const runs = {}
    const errors = {}
    for (const [backend, code] of jobs) {
      try {
        runs[backend] = await page.evaluate(({ backend, code, sourcePath }) => window.vib.runAnalysis({
          backend, dataPath: sourcePath, analysisKind: backend === 'stata' ? 'fixed-effects' : 'custom', title: `cross-backend-${backend}`, modelSpec: {
            dependent: 'y', independent: ['x'], fixedEffects: ['firm', 'year'], clusterBy: ['firm'], standardErrors: 'clustered',
          }, code,
        }), { backend, code, sourcePath })
      } catch (error) {
        errors[backend] = String(error)
      }
    }
    const parsed = Object.fromEntries(Object.entries(runs).map(([backend, run]) => [backend, resultMap(run)]))
    const complete = ['python','r','stata'].every((backend) => parsed[backend]?.ols && parsed[backend]?.cluster_ols && parsed[backend]?.two_way_fe)
    const pairs = [['python','r'],['python','stata'],['r','stata']]
    const comparisons = {}
    for (const [a,b] of pairs) {
      comparisons[`${a}-${b}`] = {
        olsCoef: close(parsed[a]?.ols?.coef, parsed[b]?.ols?.coef, 1e-8),
        olsSe: close(parsed[a]?.ols?.se, parsed[b]?.ols?.se, 1e-8),
        clusterCoef: close(parsed[a]?.cluster_ols?.coef, parsed[b]?.cluster_ols?.coef, 1e-8),
        clusterSe: close(parsed[a]?.cluster_ols?.se, parsed[b]?.cluster_ols?.se, 1e-7),
        feCoef: close(parsed[a]?.two_way_fe?.coef, parsed[b]?.two_way_fe?.coef, 1e-8),
        feClusterSe: close(parsed[a]?.two_way_fe?.se, parsed[b]?.two_way_fe?.se, 1e-6),
      }
      comparisons[`${a}-${b}`].passed = Object.values(comparisons[`${a}-${b}`]).every(Boolean)
    }
    const semanticFlags = ['python','r','stata'].every((backend) => {
      const p = parsed[backend]
      return p?.ols?.cluster === 'none' && p?.cluster_ols?.cluster === 'firm' && p?.two_way_fe?.cluster === 'firm'
        && p?.two_way_fe?.entityFe === 'yes' && p?.two_way_fe?.timeFe === 'yes'
    })
    const metaContracts = Object.fromEntries(Object.entries(runs).map(([backend, run]) => {
      const meta = JSON.parse(fs.readFileSync(run.metaPath, 'utf8'))
      return [backend, JSON.stringify(meta.modelSpec) === JSON.stringify(MODEL_SPEC)]
    }))
    const result = { available, errors, parsed, complete, semanticFlags, metaContracts, comparisons }
    result.passed = complete && semanticFlags && Object.values(metaContracts).every(Boolean) && Object.values(comparisons).every((item) => item.passed)
    console.log(JSON.stringify(result, null, 2))
    if (!result.passed) process.exitCode = 1
  } finally {
    await app.close()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch((error) => { console.error(error); process.exit(1) })
