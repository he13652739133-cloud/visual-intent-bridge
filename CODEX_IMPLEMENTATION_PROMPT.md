# Visual Intent Bridge — Codex v0.1 实现任务书

## 0. 你的角色

你是本项目的主实现工程师。请直接在：

`D:\VisualIntentBridge`

继续开发，不要新建第二个项目目录，不要只写建议或伪代码。

目标是把当前已存在的 Electron + React + TypeScript 骨架，做成一个**可以真实运行、可以演示、可以提交 GitHub 的 v0.1 桌面原型**。

请先完整检查当前仓库已有文件，再修改；不要把现有成果推翻重写，除非存在明确技术错误。

---

# 1. 产品核心

项目名称：

**Visual Intent Bridge**

核心理念：

> **Editing is prompting.**
>
> Stop describing “a little left”. Just move it.

这个产品解决的问题不是“AI不会画图”，而是：

> AI 很容易从 0 做到 80，但人在把图从 80 微调到 95 时，很多视觉意图无法用自然语言准确表达。

例如：

- 图例再往右一点；
- 这个地图放大一些；
- 两张图版式完全一致，但数据和颜色各自保留；
- 这些对象成组；
- 让标题、图例、插图严格对齐；
- 用户自己拖一次，以后同类图自动复用。

传统对话是：

`人说 → AI猜 → AI改 → 人再说 → AI再猜`

本项目目标：

`AI先生成 → 人直接操作真实对象 → 系统记录结构化修改 → AI理解修改 → 回源工具重新生成 → 修改逐渐沉淀为可复用偏好`

第一版不要做成通用 Figma，也不要做成 Canva。

**v0.1 只打穿科研/数据图的 SVG round-trip。**

---

# 2. 已验证的真实原型

这个项目不是空想。

原始实验原型位于：

`D:\孙中山\figures_working\layout_editor`

重点参考文件：

- `figure_layout_editor.html`
- `figure_svg_layout_v3.json`
- `apply_svg_layout_v3.R`
- `start_svg_editor_v2.R`
- `PRODUCTIZATION_AUDIT_20260821.md`
- `COMPETITOR_LITERATURE_SCAN_20260821.md`

这个原型已经真实完成过论文图的生产：

1. R 生成 SVG；
2. 浏览器加载真实 SVG DOM；
3. 用户直接拖动/缩放/多选/分组/对齐；
4. 修改保存为 JSON transform；
5. R 读取 JSON；
6. R 将修改重放回原始 SVG；
7. 输出正式论文 SVG；
8. 图3B人工排版后，图3A直接复制 B 的布局矩阵，但保留 A 自己的数据和颜色。

这条闭环必须保留。

---

# 3. 技术路线

当前暂定：

- Electron
- React
- TypeScript
- Vite
- SVG DOM
- Node/Electron main process 负责本地文件和本地程序调用

第一版 Windows-first。

不要改成纯网页应用，因为后续核心能力包括：

- 自动发现本机 R / Python / MATLAB / Node；
- 调用本地程序；
- 读写本地 SVG / JSON / 脚本；
- 未来接 MCP / local agent bridge。

如果你认为 Electron 当前实现存在明确问题，可以调整 Electron 工程结构，但不要改掉“桌面本地工具桥”的技术方向。

---

# 4. v0.1 必须完成的功能

## 4.1 桌面应用能够正常启动

必须做到：

```bash
npm install
npm run dev
```

可以启动 Electron 桌面程序。

另外完成：

```bash
npm run build
```

至少构建成功，不要求当前阶段生成 Windows installer。

如果 npm 安装慢，不要因为终端等待超时而误判失败；允许使用后台进程 + 日志轮询。

---

## 4.2 SVG真实对象编辑

必须操作真实 SVG DOM，不允许把 SVG 转成 PNG 再叠虚拟框。

至少支持：

- 打开本地 SVG；
- 真实 SVG 元素/组选择；
- 单选；
- Ctrl/Shift 多选；
- 空白区域框选 marquee；
- 拖动；
- 8方向 resize handles；
- XYWH 数值输入；
- 锁定宽高比；
- 方向键微调；
  - 普通：1单位；
  - Shift：大步；
  - Alt：细步；
- 删除键默认隐藏，而不是破坏性删除；
- zoom 20%—300%；
- Fit to window；
- Space+拖动 / 中键平移画布；
- Undo / Redo；
- Ctrl+A；
- Escape取消选择。

请尽量复刻原型 `figure_layout_editor.html` 已经验证过的交互，不要重新发明一套难用操作。

操作体验目标：

> **像 PowerPoint / Figma，而不是像程序员调 SVG 参数。**

---

## 4.3 对齐 / 分组 / 图层

必须支持：

- 左对齐；
- 右对齐；
- 顶对齐；
- 底对齐；
- 水平中线；
- 垂直中线；
- 水平等距；
- 垂直等距；
- group；
- ungroup；
- lock / unlock；
- hide / show；
- z-order：至少上移一层 / 下移一层 / 置顶 / 置底；
- 图层列表；
- 图层搜索。

分组不能只是 UI 标签，选中组内一个元素时应支持把组当成整体操作。

---

# 5. Visual Intent IR — v0.1核心资产

不要把用户操作只保存在前端 state。

必须设计并实际使用一个结构化的：

**Visual Intent IR**

至少包含：

```ts
type VisualIntentDocument = {
  schema: 'visual-intent/v0.1'
  source: {
    kind: 'svg'
    filePath?: string
    importedAt: string
  }
  objects: IntentObject[]
  edits: IntentEdit[]
  preferences: PreferenceRule[]
}
```

每次修改需要形成 Edit Diff，例如：

```json
{
  "action": "move",
  "objectIds": ["legend"],
  "before": {"e": 0, "f": 0},
  "after": {"e": 42, "f": -18}
}
```

v0.1不要求真正做复杂偏好学习算法，但数据结构必须为以后支持：

- 用户偏好；
- 场景偏好；
- layout template；
- repeated edit pattern；
- relative constraints；

预留接口。

必须支持：

- 保存 Visual Intent JSON；
- 重新导入 Visual Intent JSON；
- JSON导入后恢复对象位置、大小、隐藏、锁定、分组等状态。

---

# 6. Round-trip / Source Replay

这是本项目与普通画布编辑器最重要的差异之一。

v0.1至少做一个真实的 **R adapter**。

参考：

`D:\孙中山\figures_working\layout_editor\apply_svg_layout_v3.R`

需要把它抽象成项目内的 adapter，而不是直接依赖孙中山目录。

建议结构：

```text
src / electron
adapters/
  r/
  python/
  matlab/
```

v0.1要求：

### R

- 自动发现本机 Rscript；
- 可以调用 Rscript；
- 给一个 source SVG + Visual Intent JSON；
- 将 layout transform 重放到 SVG；
- 输出新的 SVG；
- 在 UI 中提示成功/失败和输出路径。

不要只在前端导出“当前SVG”；需要真正验证：

> **JSON → R → output SVG**

能工作。

### Python / MATLAB

v0.1只要求：

- 自动发现；
- UI显示可用/不可用；
- adapter接口先定义；

暂时不需要做完整绘图 round-trip。

---

# 7. 本机工具发现

应用启动后自动检测：

- R
- Python
- MATLAB
- Node.js
- Git

当前机器已知大致环境：

- Node: `C:\Program Files\nodejs\node.exe`
- Python: `C:\Users\30279\AppData\Local\Programs\Python\Python313\python.exe`
- MATLAB: `D:\matlab\bin\matlab.exe`
- R曾确认位于：`C:\Program Files\R\R-4.5.1\...`
- Git已安装，但PATH可能有多个入口

不要只硬编码上述版本。

实现：

1. PATH探测；
2. 常见安装目录探测；
3. Windows registry / where.exe（如有必要）；
4. 版本探测；
5. UI显示版本和路径。

目标UI：

```text
✓ R 4.5.1
✓ Python 3.13
✓ MATLAB R20xx
✓ Node 24.x
✓ Git 2.x
```

---

# 8. AI / DeepSeek

用户会自己填写 DeepSeek API Key。

严禁把 key 写进 Git。

已有 `.env.example`。

请完善：

- `.env.local` 可读取；
- `.gitignore` 保证不提交；
- Electron main process 发API请求；
- renderer永远不要拿到明文 key；
- UI里最好增加“API已连接 / 未配置”的状态。

DeepSeek当前建议使用 OpenAI-compatible API。

不要把模型名写死到不可改。

最好支持环境变量：

```env
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=
```

若用户未填模型名，使用当前DeepSeek官方可用的合理默认模型，但在README说明。

v0.1 AI能力至少做到：

1. 用户可以聊天；
2. AI收到：
   - 当前选择对象；
   - 最近Edit Diff；
   - 当前Visual Intent摘要；
   - 本机可用工具；
3. 用户可以问：
   - “分析我刚才改了什么”；
   - “你觉得我为什么把图例拖到这里”；
   - “把这个修改概括成一个模板规则”；

v0.1不要让AI未经确认直接大规模改画布。

用户直接操作是权威反馈。

---

# 9. Preference Memory — 只做最小闭环

v0.1增加一个很小但可演示的功能：

**Save current layout as template**

允许用户把当前Visual Intent保存为模板，例如：

```text
Academic Map Layout 01
```

然后：

**Apply template to another SVG**

第一版不需要智能语义匹配到完美程度。

可以先：

- 依据对象序号；
- id；
- label；
- tag；

匹配。

但必须清楚报告：

- 匹配了多少对象；
- 未匹配多少；
- 哪些transform被复制。

这对应真实案例：

> 图3B人工调好 → 图3A复制B版式 → A保留自己的数据和配色。

---

# 10. UI设计要求

请读取本项目 `.codex-memory/spec/frontend-design-standards.md`（如果尚未创建，先按全局codex-memory规范初始化）。

总体UI：

- 白底；
- 低噪音；
- 产品化；
- 类 Figma / PPT 工作区；
- 不做营销首页；
- 不做炫彩AI风；
- 中性灰为主；
- 红色仅关键操作；
- 系统字体；
- 克制边框和轻阴影。

桌面布局建议：

```text
┌──────────────────────── 顶部工具栏 ───────────────────────┐
│ AI聊天 │                  Canvas                 │ Inspector│
│        │                                         │ Layers   │
│        │                                         │ Intent   │
└───────────────────────────────────────────────────────────┘
```

注意：

Canvas是绝对核心区域，不能被侧栏挤得太小。

---

# 11. Git与仓库

本地目录：

`D:\VisualIntentBridge`

repo名称：

`visual-intent-bridge`

目标：Public GitHub repository。

要求：

1. 初始化 git；
2. README完整；
3. `.gitignore`正确；
4. API key永不提交；
5. 做第一批有意义的commit；
6. 若本机GitHub授权已存在，直接创建公开repo并push；
7. 若只差GitHub登录，不要自行编造账号或token，停止在授权步骤并明确告诉主助手需要用户做什么。

不要执行破坏性git操作。

---

# 12. Demo

v0.1必须准备一个可演示demo。

优先复制真实案例资产到项目自己的 `demo/` 目录，不依赖 `D:\孙中山` 才能启动。

建议复制：

- 一张或两张论文地图SVG；
- 去除敏感/无关数据文件；
- 保留用于说明版式操作的SVG即可。

Demo流程：

1. 打开地图；
2. 拖动图例；
3. 缩放插图；
4. 多选几个元素；
5. 对齐；
6. 保存Visual Intent；
7. R重放输出；
8. 保存为模板；
9. 对第二张图应用模板。

如果方便，准备一个README GIF录制脚本或步骤，但v0.1不要求必须自动生成GIF。

---

# 13. 测试与验收

不要只做到“代码看起来对”。

至少完成：

## Build

```bash
npm run build
```

必须通过。

## TypeScript

```bash
npm run lint
```

必须通过。

## Electron smoke test

启动Electron，确认：

- 窗口打开；
- 无白屏；
- 控制台无致命错误；
- 内置demo可编辑。

## SVG round-trip test

验证：

- 打开SVG；
- 移动对象；
- 保存JSON；
- R重放；
- 输出SVG；
- XML可解析；
- transform真实写入。

## Preference template smoke test

验证一个SVG保存模板，再应用到第二个结构相近SVG。

---

# 14. 不要做的事情

v0.1不要：

- 做账号系统；
- 做云同步；
- 做多人协作；
- 做完整Figma；
- 做PPT导入；
- 做网页设计器；
- 做海报生成器；
- 做复杂AI agent自治改图；
- 做插件市场；
- 做商业支付；
- 为了“架构优雅”重写所有东西。

我们的优先级是：

> **真实可用 > 漂亮架构 > 功能数量。**

---

# 15. 需要你最终交付

完成后请生成：

1. 可运行的项目；
2. README；
3. `docs/ARCHITECTURE.md`；
4. `docs/VISUAL_INTENT_IR.md`；
5. `docs/DEMO.md`；
6. `.env.example`；
7. demo SVG；
8. R replay adapter；
9. 测试记录；
10. Git提交记录；
11. 如果GitHub已授权，则创建并push：
   `visual-intent-bridge` public repo。

最后在项目根目录写：

`CODEX_DELIVERY_REPORT.md`

必须说明：

- 实际完成什么；
- 没完成什么；
- 怎么启动；
- API key怎么配置；
- 本机检测到哪些工具；
- 测试结果；
- GitHub状态；
- 下一阶段建议，但不要自动开始v0.2。

---

# 16. 重要产品判断

任何实现选择遇到冲突时，按以下顺序判断：

1. 用户直接操作的结果 > AI猜测；
2. 不破坏源数据；
3. Data / Style / Layout 尽量分离；
4. 修改必须可记录、可重放；
5. 修改结果未来应能变成偏好；
6. 自然语言不是唯一交互方式；
7. 不要把最终渲染能力全部重新实现在前端，尽量调用成熟本地工具；
8. 第一版优先科研图SVG场景。

如果任何地方不确定，优先按照以上产品原则自行做合理技术决策，不需要因为小问题停下来等待用户。

