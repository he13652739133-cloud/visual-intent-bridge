# Visual Intent Bridge

> 少说几遍“再往左一点”。能直接拖，就直接拖。

Visual Intent Bridge 是一个面向科研图和代码生成图形的桌面编辑器。R、Python 或其他工具先把图做出来，人再直接调整位置、大小、字体和颜色；这些修改不会只留在一张“改死”的图片里，而会被记录成可读取、可保存、可重新执行的调整数据。

这个项目来自一次很普通的画图过程：R 生成的地图数据和配色已经没有问题，但图例、插图和文字的位置需要继续微调。用自然语言反复描述“左一点、右一点、大一点、小一点”很慢，直接把 SVG 里的对象拖到合适位置反而几秒钟就能完成。后来，同一套版式还可以套到另一张地图上，同时保留另一张图自己的数据和颜色。

## 现在可以做什么

v0.1.3 继续把真实试用中最容易出错的两条链路补牢：跨图套用和“选中对象后让 AI 真正动手”。当前可以：

- 打开本地 SVG，并直接选择真实图形对象；
- 拖动、框选、多选和八方向缩放；
- 输入 X、Y、宽、高，做对齐、等距、组合、锁定、隐藏和层级调整；
- 调整字体、字号、文字颜色、填充色、线条颜色和线宽；
- 选中对象后直接出现轻量浮动工具条，需要时再打开“属性”或“问 AI”；
- 保存这次调整，之后重新载入继续编辑；
- 把当前布局保存成“版式”，再套到结构相近的另一张图；
- 版式会同时保留组合关系和隐藏 / 删除状态，应用时在目标图上重新建立对应组合；
- 同系列图不再只靠 `obj-123` 这类序号硬匹配，而会用 SVG 结构指纹加整图顺序对齐处理“中间多一个 / 少一个元素”的情况；
- 旧版“调整记录”在能找到原 SVG 时会自动补结构身份，再套到当前图；
- 让本地 R 按当前调整重新输出正式 SVG；
- 选中对象后可以直接“问 AI”，AI 先给出结构化修改方案，用户确认后再执行；
- AI 已可执行移动、缩放、样式、组合 / 隐藏 / 锁定，以及“框变圆”等基础几何修改；
- AI 修改方案可以继续触发本机 R 重新出图；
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
- **保存调整**：保存这次移动、缩放、组合、颜色等修改，之后可以继续编辑；
- **载入调整**：把以前保存的修改重新套回图上；
- **保存版式**：只保存布局，方便复用；
- **套用版式**：把一个版式套到当前图，不替换当前图的数据和文字内容；
- **R 出图**：让本机 R 根据当前调整重新生成正式 SVG；
- **导出图**：直接导出当前画布上的 SVG。

保存调整或版式时，会打开 Windows 的保存窗口，可以自己选择目录和文件名。完成后软件会显示实际保存位置。

## 常用快捷键

尽量沿用 PowerPoint 等软件已经熟悉的操作：

| 操作 | 快捷键 |
| --- | --- |
| 保存当前调整 | `Ctrl + S` |
| 保存为可复用版式 | `Ctrl + Shift + S` |
| 放大 / 缩小 | `Ctrl + 滚轮`、`Ctrl + +`、`Ctrl + -` |
| 适合窗口 | `Ctrl + 0` |
| 全选对象 | `Ctrl + A` |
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

可以先打开 Fig3B，调整地图主体、图例和插图的位置，然后保存版式。接着打开 Fig3A，再选择“套用版式”。系统会先报告匹配了哪些对象，确认后只复制布局。Fig3A 自己的路径、数据、颜色和文字内容仍然保留。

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

v0.1.3 仍先忠实记录“用户做了什么”。后续再尝试从重复操作中识别更稳定的偏好，例如图例经常放在右下、地图插图使用相近比例等。偏好不会因为一次拖动就自动永久保存，仍由用户确认。

## 本地工具与 AI

桌面端负责连接已有工具，不准备重新实现一套 R、Python 或 MATLAB。

当前 R replay 已可用，并能重放基础几何覆盖（目前先开放矩形 / 边框到圆形）。Python 和 MATLAB 在 v0.1.3 中先完成本机发现，后续再加入正式 adapter。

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
- Python / MATLAB 目前还没有完整回源 adapter；
- 自动学习个人视觉偏好仍在后续版本；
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
```

`checkpoint-e-live-smoke.cjs` 会真的请求已配置的模型接口，因此只在需要检查 API 时运行。

## English

Visual Intent Bridge is a Windows-first desktop editor for code-generated SVG graphics. It turns direct manipulation into structured edit data that can be saved, transferred across related figures, and replayed by the original rendering workflow. The current release focuses on scientific figures, R round-trip, layout-only templates, and local human-AI collaboration.

