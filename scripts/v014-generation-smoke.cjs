const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'demo', 'output', 'v014-generation')
fs.mkdirSync(outDir, { recursive: true })

function run(executable, args, env) {
  return spawnSync(executable, args, {
    cwd: outDir,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    windowsHide: true,
  })
}

function findPython() {
  const candidate = path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python', 'Python313', 'python.exe')
  return fs.existsSync(candidate) ? candidate : 'py'
}

const rscript = 'C:\\Program Files\\R\\R-4.5.1\\bin\\Rscript.exe'
const rOut = path.join(outDir, 'r-generated.svg')
const rCode = `out <- Sys.getenv("VIB_OUTPUT_PATH")
svg(out, width=7, height=4.5)
plot(c(1,2,3,4), c(2,5,3,7), type="b", xlab="Year", ylab="Value", main="VIB R generation smoke")
dev.off()
`
const rFile = path.join(outDir, 'figure.R')
fs.writeFileSync(rFile, rCode)
const r = run(rscript, [rFile], { VIB_OUTPUT_PATH: rOut, VIB_OUTCOME_DIR: outDir })

const pyOut = path.join(outDir, 'python-generated.svg')
const pyCode = `import os
import matplotlib.pyplot as plt
out = os.environ["VIB_OUTPUT_PATH"]
fig, ax = plt.subplots(figsize=(7, 4.5))
ax.plot([1,2,3,4], [2,5,3,7], marker="o")
ax.set_title("VIB Python generation smoke")
ax.set_xlabel("Year")
ax.set_ylabel("Value")
fig.savefig(out, format="svg", bbox_inches="tight")
plt.close(fig)
`
const pyFile = path.join(outDir, 'figure.py')
fs.writeFileSync(pyFile, pyCode)
const py = run(findPython(), [pyFile], { VIB_OUTPUT_PATH: pyOut, VIB_OUTCOME_DIR: outDir })

const rSvg = fs.existsSync(rOut) ? fs.readFileSync(rOut, 'utf8') : ''
const pySvg = fs.existsSync(pyOut) ? fs.readFileSync(pyOut, 'utf8') : ''
const result = {
  r: { code: r.status, exists: Boolean(rSvg), svg: /<svg[\s>]/i.test(rSvg), stderr: r.stderr },
  python: { code: py.status, exists: Boolean(pySvg), svg: /<svg[\s>]/i.test(pySvg), stderr: py.stderr },
}
result.passed = result.r.code === 0 && result.r.svg && result.python.code === 0 && result.python.svg
console.log(JSON.stringify(result, null, 2))
if (!result.passed) process.exit(1)

