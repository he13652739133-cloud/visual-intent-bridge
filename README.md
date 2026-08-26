# Visual Intent Bridge

> 少说几遍“再往左一点”。能直接拖，就直接拖。

Visual Intent Bridge 是一个面向科研图和代码生成图形的桌面编辑器。R、Python 或其他工具先把图做出来，人再直接调整位置、大小、字体和颜色；这些修改不会只留在一张“改死”的图片里，而会被记录成可读取、可保存、可重新执行的调整数据。

这个项目来自一次很普通的画图过程：R 生成的地图数据和配色已经没有问题，但图例、插图和文字的位置需要继续微调。用自然语言反复描述“左一点、右一点、大一点、小一点”很慢，直接把 SVG 里的对象拖到合适位置反而几秒钟就能完成。后来，同一套版式还可以套到另一张地图上，同时保留另一张图自己的数据和颜色。

![Visual Intent Bridge v0.1.6 demo](docs/assets/v016-demo.gif)

## 现在可以做什么

v0.1.6 把 VIB 从“可编辑 SVG + AI 改图”继续推进成一条可追踪的科研工作流：本地数据可以进入 R / Python / Stata 分析，结果图默认只读取已经生成的 analysis artifact；高风险图义先由 Intent Grill 锁定，再进入 FigureSpec、deterministic validator 和 executor。大图仍保留全部原始 primitive，但编辑器只管理必要的高层对象，需要时再钻取单点精修。

这一版新增或收口的重点包括：

- 真实双击文字编辑、split-series、基础形状 / 箭头 / 文字标注，以及更稳定的点、线、文字命中优先级；
- CSV / XLSX 数据挂载、工作副本编辑、lineage、R / Python / Stata 本地分析和 analysis artifact；
- AI-first Planner、step-level confirmation、Intent Grill、Semantic Contract、FigureSpec 与 Artifact Registry / run ledger；
- coefficient / forest / event-study / descriptive-summary / fixed-effect-trend 五类标准结果图使用受控 deterministic renderer，统计结果与绘图代码分离；
- Large Figure Mode 支持 20k–100k primitive 的数据层代理、单点钻取、附近展开、稀疏 override、项目恢复与导出；
- DeepSeek / Qwen Vision Router、参考图 style capsule、视觉质检与“只在确实变好时替换”的非回退修正；
- 本地多对话、项目 / 模板 / 偏好三种不同持久化语义，以及收敛后的 Lab Glass 界面。

- 打开本地 SVG，并直接选择真实图形对象；
- 拖动、框选、多选和八方向缩放；
- 自动识别整页 / 大面板浅色背景，把它们沉到底层并默认锁定，避免“白板”抢选；
- 对常见科研折线 / 点图，把同一数据系列的线段和数据点识别成一个选择单元，并扩大细线、小点的点击区域；
- 文字按整个文字框命中，点击字母之间的空隙也能选中；
- 输入 X、Y、宽、高，做对齐、等距、组合、锁定、隐藏和层级调整；
- 调整字体、字号、文字颜色、填充色、线条颜色和线宽；
- 选中对象后直接出现轻量浮动工具条，需要时再打开“属性”或“问 AI”；
- 保存当前项目，之后继续编辑同一张图；
- 把当前布局做成模板，再套到结构相近的另一张图；
- 版式会同时保留组合关系和隐藏 / 删除状态，应用时在目标图上重新建立对应组合；
- 同系列图不再只靠 `obj-123` 这类序号硬匹配，而会用 SVG 结构指纹加整图顺序对齐处理“中间多一个 / 少一个元素”的情况；
- 旧版“调整记录”在能找到原 SVG 时会自动补结构身份，再套到当前图；
- 让本地 R 按当前调整重新输出正式 SVG；
- 选中对象后可以直接“问 AI”，AI 先给出结构化修改方案，用户确认后再执行；
- AI 已可执行移动、缩放、样式、组合 / 隐藏 / 锁定、对齐、等距、层级，以及“框变圆”等基础几何修改；
- AI 修改方案可以继续触发本机 R 重新出图；
- AI 可以先生成完整 R / Python 绘图代码，用户确认后由本机执行；
- 生成脚本和 SVG 默认一起保存在 `outcome/`，SVG 成功生成后自动进入画布；
- 本地代码第一次执行失败时，会把真实错误回给 AI，自动修复并重试一次；
- AI 代码引用本机缺失的 R / Python 包时，会先说明用途并询问是否自动安装；用户拒绝安装时，AI 会尝试改写成当前环境可运行的版本；
- R 端优先使用 `svglite` 生成更容易继续编辑的 SVG；旧的 base R `svg()` 轮廓文字仍可改颜色，但字体 / 字号会明确提示结构限制；
- 保存项目后会从新的修改中提炼候选视觉偏好；同一修改反复保存不会虚增置信度，真正重复出现同类行为才会加强规则；
- 个人偏好保存在本地，可在 AI 面板中查看、删除或清空，并自动进入之后的 AI 上下文；
- 可以附加参考图；配置视觉模型后，参考图先由独立 Vision Adapter 观察，再把观察结果交给 DeepSeek / Doubao 推理；
- 记录每次修改，供后续 AI 理解和复用；
- 接入 DeepSeek，并预留火山方舟 / 豆包接口；
- 识别本机 R、Python、MATLAB、Node.js 和 Git。

目前默认界面为简体中文。AI 面板默认收起，画布尽量保留更多空间。

## 最快的使用方式

Windows 下可以直接双击：

```text
启动VisualIntentBridge.bat
```

也可以在项目目录运行：

```bash
npm install
npm run dev
```

打开软件后，可以先试 `demo/assets/fig3b.svg`。

顶部几个按钮的意思很简单：

- **打开图**：打开一张 SVG；
- **保存项目**：保存当前这张图的编辑状态，之后继续从这里工作；
- **打开项目**：恢复同一张图的编辑状态；
- **做成模板**：只有准备把这套布局复用到另一张同系列图时才用；
- **套用模板**：把模板映射到结构相近的另一张图，不替换当前图的数据和文字内容；
- **R 出图**：让本机 R 根据当前调整重新生成正式 SVG；
- **导出图**：直接导出当前画布上的 SVG。

保存项目或模板时，会打开 Windows 的保存窗口，可以自己选择目录和文件名。完成后软件会显示实际保存位置。

## 常用快捷键

尽量沿用 PowerPoint 等软件已经熟悉的操作：

| 操作 | 快捷键 |
| --- | --- |
| 保存当前项目 | `Ctrl + S` |
| 做成可复用模板 | `Ctrl + Shift + S` |
| 放大 / 缩小 | `Ctrl + 滚轮`、`Ctrl + +`、`Ctrl + -` |
| 适合窗口 | `Ctrl + 0` |
| 全选对象 | `Ctrl + A` |
| 下一个 / 上一个可编辑对象 | `Tab` / `Shift + Tab` |
| 组合 | `Ctrl + G` |
| 取消组合 | `Ctrl + Shift + G` |
| 撤销 / 重做 | `Ctrl + Z` / `Ctrl + Y` |
| 微调位置 | 方向键 |
| 大步移动 | `Shift + 方向键` |
| 细调位置 | `Alt + 方向键` |
| 显示 / 隐藏属性栏 | `Alt + F10` |
| 专注画布 | `H` |
| 退出选择 / 专注 | `Esc` |

软件右上角也有“快捷键”按钮，可以随时查看。

## 一个真实的版式复用例子

项目自带两张测试图：

- `demo/assets/fig3a.svg`
- `demo/assets/fig3b.svg`

可以先打开 Fig3B，调整地图主体、图例和插图的位置，然后选择“做成模板”。接着打开 Fig3A，再选择“套用模板”。系统会先报告匹配了哪些对象，确认后只复制布局。Fig3A 自己的路径、数据、颜色和文字内容仍然保留。

这也是当前项目最重要的一条边界：**数据、样式和布局不必绑在一起。**

## Visual Intent

用户在画布上的操作会被记录成结构化修改。例如，把图例移动到另一个位置，会留下类似这样的记录：

```json
{
  "action": "move",
  "objectIds": ["legend"],
  "before": { "e": 0, "f": 0 },
  "after": { "e": 42, "f": -18 }
}
```

v0.1.5 在继续忠实记录“用户做了什么”的基础上，增加了一层偏好提炼。系统只分析新的修改；同一个修改反复保存不会重复计数。高置信的新规则会先让用户确认；已经确认过的规则如果在后续工作中再次出现新的同类证据，会提高置信度。

项目、模板和偏好是三件不同的事：项目用于继续编辑同一张图，模板用于把布局迁移到同系列图，偏好则是跨项目、跨模型都可以读取的长期规则。详见 `docs/PROJECT_TEMPLATE_PREFERENCE.md`。

## AI → 本地绘图 → 画布

AI 面板现在有两种响应方式：

- **快速**：默认关闭长思考，适合即时问答、选中对象微调和直接生成图；
- **深度**：显式开启思考，适合先讨论图型、版式逻辑、R / Python 方案等复杂任务。

一个完整流程可以是：

1. 在左侧说“用 R 生成一张折线图……”；
2. AI 先给正常中文说明，再给出可执行方案；
3. 用户确认后，软件把 AI 生成的 R / Python 脚本写入 `outcome/`；
4. 本机执行脚本并生成 SVG；
5. SVG 自动加载到右侧画布；
6. 用户直接拖动、缩放、改颜色、组合；
7. 再选中对象问 AI，继续做局部修改或让 R 回源出图。

如果第一次本地绘图报错，软件会把真实错误回给 AI，自动修代码并重试一次。AI 生成图的默认目录类似：

```text
D:\VisualIntentBridge\outcome\2026-08-22_03-44-45_line_plot\
```

目录中同时保留最终 SVG 和生成脚本，便于复核和复现。`outcome/` 不会提交到 Git。

如果 AI 代码需要本机尚未安装的扩展包，软件会先列出缺失包并说明用途。例如 `svglite` 用来输出更适合继续编辑的 SVG，文字通常能保持为真正的 `<text>` 对象。用户可以选择自动安装，也可以拒绝安装并让 AI 改写方案。

## 本地工具与 AI

桌面端负责连接已有工具，不准备重新实现一套 R、Python 或 MATLAB。

当前 R replay 已可用，并能重放基础几何覆盖（目前先开放矩形 / 边框到圆形）。AI 也已经可以直接调用 R / Python 生成新的 SVG。Python 的“编辑后再回源”完整 adapter 和 MATLAB adapter 仍在后续版本。

## 参考图 / 视觉输入

DeepSeek 当前这条文本模型链本身不直接读取普通图片。v0.1.5 已经把“参考图 → Vision Adapter → 结构化观察 → 文本模型 → R / Python / Canvas”这条接口接好，但不会在没有视觉服务时假装已经看图。

当前视觉层支持通用 OpenAI-compatible 视觉接口、Qwen-VL 配置入口，并预留 `duhai-vision` / PaddleOCR-VL 路线。没有视觉 key 时仍可附加参考图，但软件会明确提示“尚未分析”。详见 `docs/VISION_ADAPTER_PLAN.md`。

AI Key 放在 `.env.local`，该文件不会提交到 Git：

```env
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash

ARK_API_KEY=
ARK_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
ARK_MODEL=doubao-seed-2-0-pro-260215
```

Key 只由 Electron main process 读取，不进入画布数据、导出的 Visual Intent 文件或前端状态。

## 当前限制

- 第一阶段主要处理 SVG；
- 对非常复杂、层级很深、结构差异很大的 SVG，跨图语义匹配仍可能需要人工标记角色；
- 当前跨图迁移最适合同一绘图代码生成、结构高度相似的系列图；
- AI 几何修改目前只开放可以稳定保存并被 R 重放的基础类型；复杂路径不会让模型随意改形状；
- Python 已能由 AI 直接生成 SVG，但编辑后的完整回源 adapter 仍待补；MATLAB 目前还没有正式生成 / 回源 adapter；
- 当前偏好学习仍以“可解释规则”为主，不会自动学习一套黑箱审美模型；复杂、一次性的具体坐标不会直接写成长期偏好；
- 数据系列语义选择目前优先利用颜色、结构和绘图区关系；高度复杂、同色多系列或特殊 SVG 仍可能需要更细的语义识别；
- 视觉参考图接口已经接好，但真实看图仍需要用户自行配置视觉 API key 或 Duhai Vision / PaddleOCR-VL 环境；
- 火山方舟接口已经接好，但当前开发机上的凭据仍返回 401，暂不影响 DeepSeek 和本地编辑流程。

## 开发与验证

```bash
npm run lint
npm run build
node scripts/checkpoint-a-smoke.cjs
node scripts/checkpoint-b-smoke.cjs
node scripts/v011-ux-smoke.cjs
node scripts/checkpoint-c-smoke.cjs
node scripts/checkpoint-d-smoke.cjs
node scripts/checkpoint-e-smoke.cjs
node scripts/v013-identity-smoke.cjs
node scripts/v013-ai-smoke.cjs
node scripts/v013-geometry-r-smoke.cjs
node scripts/v014-generation-smoke.cjs
node scripts/v014-ai-flow-smoke.cjs
node scripts/v014-auto-repair-smoke.cjs
node scripts/v014-electron-live-smoke.cjs
node scripts/v015-semantic-selection-smoke.cjs
node scripts/v015-core-editing-smoke.cjs
node scripts/v015-ai-layout-smoke.cjs
node scripts/v015-package-flow-smoke.cjs
node scripts/v015-preference-memory-smoke.cjs
node scripts/v015-vision-context-smoke.cjs
node scripts/v015-svglite-text-smoke.cjs
node scripts/v015-svglite-r-replay-smoke.cjs
node scripts/v015-complex-electron-live-smoke.cjs
```

`checkpoint-e-live-smoke.cjs`、`v014-ai-r-live-smoke.cjs`、`v014-electron-live-smoke.cjs` 和 `v015-complex-electron-live-smoke.cjs` 会真的请求已配置的模型接口，因此只在需要检查 API 时运行。

## English

Visual Intent Bridge is a Windows-first desktop editor for code-generated SVG graphics. It turns direct manipulation into structured edit data that can be saved, transferred across related figures, replayed by the original rendering workflow, and summarized into user-confirmed visual preferences. The current release focuses on scientific figures, semantic SVG interaction, R round-trip, local R/Python generation, layout-only templates, and local human-AI collaboration.

