# Visual Intent Bridge v0.1 — Product Guardrails for Codex

这份文件优先级高于“为了工程完整而自由扩展”的冲动。

当前产品不是一个普通 SVG 编辑器，也不是一个“聊天框 + 画布”。

核心价值只有一句：

> **Editing is prompting.**
>
> 用户不必反复说“再左一点、再大一点”，而是直接做；系统把“做”转成机器可读的视觉意图，并能回源重放。

如果某个功能不能明显服务于这个闭环，v0.1 先不做。

---

## 1. 当前阶段判断

你现在的方向总体正确，可以继续。

但当前代码处于一次重构中间态：

- `src/lib/visualIntent.ts` 已扩展新的 IR；
- `VisualCanvas.tsx` 仍有部分旧对象结构；
- `electron/main.cjs` 当前处于待恢复/重写状态；
- 因此在完成下一阶段前，项目暂时不能被视为“可运行版本”。

请先把这次重构闭合，再继续加功能。

不要在一个不可运行的中间态上继续堆更多抽象。

---

## 2. v0.1 唯一正确的优先级

### P0：先做一个真实可用的纵向闭环

必须优先做到：

1. Electron 能启动；
2. 打开真实 R 生成的 SVG；
3. 真实 SVG 对象可选中；
4. 用户可直接拖动；
5. 可缩放对象；
6. 可框选、多选；
7. 可对齐、等距、成组、解组；
8. 可用方向键微调；
9. Ctrl+Z / Ctrl+Y 可撤回/重做；
10. 修改进入 Visual Intent / Edit Diff；
11. 保存 JSON；
12. R adapter 读取 JSON，把版式重放回原始 SVG；
13. 输出新的正式 SVG；
14. 同一版式可应用到第二张结构相近的图，且第二张自己的数据/颜色不被覆盖。

在这 14 项没有全部跑通之前，不要优先做：

- 自动偏好学习；
- 云同步；
- 账号；
- Web 版；
- MATLAB 深度执行；
- 插件市场；
- 高级 Agent 自主改图；
- 华丽设置页；
- 动画效果；
- 大量无关配置。

### P1：AI 只做“理解与建议”

v0.1 AI 应该能：

- 读取当前 selection；
- 读取最近 Edit Diff；
- 读取本机可用工具；
- 回答“我刚才改了什么”；
- 给出结构化建议；
- 提议把某次调整保存成模板。

v0.1 AI **不要默认直接执行视觉修改**。

必须是：

> AI proposes → user confirms → system applies

用户直接操作始终比 AI 推测优先。

---

## 3. 不要做成“工程上正确、产品上难用”

### 3.1 几何判断必须以真实 DOM 为准

不要只根据 `matrix.e / matrix.f` 做对齐。

例如：

- 左对齐必须对齐对象真实左边界；
- 右对齐必须对齐真实右边界；
- 中心对齐必须基于真实 bbox 中心；
- 等距必须基于对象真实可见边界。

优先复用昨天原型中的思路：

- SVG `getBBox()`；
- `getBoundingClientRect()`；
- SVG CTM / screen CTM；
- 实际 rendered bounds。

不要自己用简单的：

`x * scale + translate`

去假设所有对象都没有旋转、内部 transform、复杂文字组或 nested group。

R / ggplot / 地图 SVG 里经常存在内部 transform。

### 3.2 当前 `transformedBounds()` 只能作为非常有限的辅助

它现在只正确处理简单 scale + translate 情况。

不要让它成为选择、对齐、resize 的唯一几何真相。

### 3.3 Group 必须是用户感知上的“组”

不是只在对象上写一个 `groupId` 就结束。

用户成组后：

- 点击组内任一对象，应能选中整个组；
- 拖动时整个组一起移动；
- resize 时整个组一起 resize；
- 对齐时可以把组作为一个整体；
- 解组后恢复独立对象。

这点直接参考昨天 HTML 原型。

### 3.4 Resize 必须像 PPT / Figma

至少支持 8 个方向控制点：

- NW / N / NE
- W / E
- SW / S / SE

要求：

- resize 过程实时预览；
- 可选锁定比例；
- 多选时 resize 整体 bbox；
- 不要只做两个 input 输入宽高来冒充 resize。

### 3.5 框选和画布平移是 P0，不是装饰

必须有：

- 页面空白拖动框选；
- Ctrl / Shift 多选；
- Space + 拖动平移画布；
- 中键拖动画布；
- 滚轮正常滚动；
- 缩放后仍可稳定选择对象。

昨天实际使用证明这些是高频动作。

---

## 4. 必须继承昨天原型的交互，不要擅自简化

参考：

`D:\孙中山\figures_working\layout_editor\figure_layout_editor.html`

必须至少继承：

- 真实 SVG DOM；
- 单击选择；
- Ctrl/Shift 多选；
- 框选；
- 拖动；
- 8方向 resize；
- XYWH；
- 锁定比例；
- 左/中/右、上/中/下对齐；
- 水平/垂直等距；
- 分组/解组；
- 锁定/解锁；
- 隐藏/显示；
- 图层列表；
- 图层搜索；
- Ctrl+Z / Ctrl+Y；
- Ctrl+A；
- Delete/Backspace 隐藏；
- 方向键微调；
- Shift 大步；
- Alt 细步；
- Space / 中键平移；
- 20%—300% 缩放；
- 保存 layout JSON；
- 重新导入 layout JSON。

如果新 Electron 版本某项比昨天原型更难用，视为退步，不算完成。

---

## 5. 第一版 UI 的具体结构

保持三栏工作台：

### 左栏：AI 协作

只放：

- 对话；
- 当前 provider；
- 当前 model；
- 当前 selection 摘要；
- 最近 edits 摘要；
- AI 建议。

不要把左栏做成复杂 Agent console。

### 中间：Canvas

这是绝对主角，占最大面积。

要求：

- 白纸 + 灰色 pasteboard；
- 对象选择框明显；
- resize handles 清晰；
- 可缩放；
- 不要有营销站风格；
- 不要用大块渐变、玻璃拟态、发光。

### 右栏：Inspector

顺序：

1. 位置 / 大小 XYWH；
2. 对齐 / 等距；
3. 分组 / 锁定 / 显示；
4. 图层；
5. 当前 Visual Intent / Edit Diff 摘要；
6. 本机工具状态。

不要为了“好看”牺牲 PPT/Figma 的熟悉感。

---

## 6. Visual Intent IR：不要过度设计

v0.1 IR 只需要可靠回答：

> 用户对什么对象做了什么？

每次 edit 至少记录：

- action；
- object ids；
- before transform；
- after transform；
- before bbox；
- after bbox；
- timestamp；
- 可选 meta（align type / resize handle / group id 等）。

推荐 edit actions：

- move
- resize
- align
- distribute
- group
- ungroup
- hide
- show
- lock
- unlock
- reorder
- template-apply

暂时不要试图自动把一次 drag 推理成复杂“审美规则”。

偏好学习属于后续层：

`raw edit → repeated pattern → candidate preference → user confirms`

不是：

`一次 drag → 自动生成永久偏好`

---

## 7. Template 是 v0.1 的关键，不是附属

第一版必须能完成真实案例：

> 用户先把 Fig3B 的地图主体、海南插图、图例、留白调好；
> 然后把 **layout** 应用到 Fig3A；
> Fig3A 自己的数据、路径、颜色、文字内容保持不变。

### 7.1 禁止复制 source content

Template 应复制：

- transform；
- hidden / locked；
- group relationships；
- layout role；
- 相对几何。

Template 不应复制：

- path `d`；
- fill / stroke（除非用户明确选择 copy style）；
- text content；
- underlying data。

### 7.2 对象匹配顺序

优先：

1. semantic source id；
2. stable label / role；
3. tag + semantic neighborhood；
4. source index 只能作为最后 fallback。

不要让 index 成为唯一匹配方式。

否则 SVG 一旦多一个 path，整个模板就错位。

### 7.3 应用前必须给报告

至少显示：

- matched N；
- unmatched N；
- ambiguous N；
- 哪些对象将被修改。

用户确认后再应用。

---

## 8. R round-trip 必须是真的，不是导出一个 edited SVG

这是项目与普通 SVG editor 最重要的区别之一。

必须保留两条输出：

### A. 编辑器快速导出

当前 SVG DOM + transform → `edited.svg`

### B. 正式 round-trip

原始 source SVG + Visual Intent JSON → R adapter → `*_layout.svg`

至少做一个独立命令或 IPC：

`Replay with R`

成功后返回：

- output path；
- exit code；
- stdout / readable error；
- source path；
- intent path。

必须用 demo 做实际 smoke test。

---

## 9. 本机工具发现：只做可靠发现，不要做“大而全”

v0.1 发现：

- R / Rscript
- Python
- MATLAB
- Node

策略：

1. PATH / `where`；
2. 常见安装路径；
3. 用户手动覆盖路径。

当前机器已知存在：

- Node；
- Python；
- MATLAB；
- R 4.5.1（此前位于 `C:\Program Files\R\R-4.5.1\bin\Rscript.exe`）。

不要在 v0.1 里构建通用“自动扫描所有软件”系统。

工具发现只是为了后续 adapter。

---

## 10. AI Provider：先做两家，但保持模型无关

实现：

- DeepSeek；
- Volcano Ark / Doubao。

Renderer 不直接接 API。

Key 只在 Electron main process。

`.env.local` 不得：

- 输出到日志；
- 显示完整 key；
- 进入 renderer state；
- 进入 Visual Intent JSON；
- 进入 Git。

### DeepSeek

官方当前：

- base URL: `https://api.deepseek.com`
- default: `deepseek-v4-flash`
- optional: `deepseek-v4-pro`

### Volcano Ark 在线推理

不要和 Coding Plan 混淆。

在线推理 Chat Completions：

`POST https://ark.cn-beijing.volces.com/api/v3/chat/completions`

首批模型候选：

- `doubao-seed-2-0-pro-260215`
- `doubao-seed-2-0-lite-260215`
- `doubao-seed-2-0-mini-260215`

默认优先测试 `pro`；如果账号无权限或未开通，再提示用户选择可用 model。

不要自动循环大量模型产生费用。

只允许一个明确的“Test connection”动作触发最小请求。

---

## 11. 当前代码中需要优先修正的具体问题

### 11.1 `electron/main.cjs`

当前处于重构中间状态，必须先恢复一个可启动 main process。

在 main process 恢复前，不要继续增加 renderer 功能。

### 11.2 `IntentObject` 与 `VisualCanvas.parseAndWrap()` 必须同步

当前 IR 已要求：

- `sourceIndex`
- `tag`
- `bounds`
- optional `sourceId`

Canvas 创建对象时必须完整填充。

不要用 `as any` 或把字段改 optional 只是为了让 TS 通过。

### 11.3 App 当前对齐逻辑不能保留

当前 `App.tsx` 中简单依据 `matrix.e / matrix.f` 的 align 只是占位实现。

必须改为真实 rendered bbox 对齐。

### 11.4 Undo / Redo 必须对“动作”工作

不要只撤回最后一次 React state。

需要保证：

- drag = 一次 undo；
- resize = 一次 undo；
- align = 一次 undo；
- group = 一次 undo；
- template apply = 一次 undo。

不要在 pointermove 每帧塞一条 edit history。

---

## 12. 开发节奏：禁止一口气做完再让用户看

请按下面 checkpoint 做。

### Checkpoint A — Core Canvas

完成：

- app launches；
- import SVG；
- selection / multi-selection / marquee；
- move / resize；
- pan / zoom；
- undo/redo。

然后实际启动 app，人工测试一次。

### Checkpoint B — PPT-like Editing

完成：

- XYWH；
- align；
- distribute；
- group；
- lock/hide；
- layers。

再实际测试。

### Checkpoint C — Round-trip

完成：

- save intent JSON；
- import intent JSON；
- R replay；
- output SVG。

再用真实 R SVG 测。

### Checkpoint D — Template

完成 Fig3B → Fig3A layout-only apply。

必须验证：

- B版式过去了；
- A颜色没变；
- A路径/数据没变；
- A文本内容没被 B 替换。

### Checkpoint E — AI

最后才做：

- DeepSeek connection；
- Ark connection；
- selection/edit context；
- suggestions。

不要把 API 集成排在 Core Canvas 之前。

---

## 13. UI / 审美验收规则

实现者不要自由发挥“AI 产品视觉”。

产品目标更接近：

- Figma；
- PowerPoint；
- Illustrator；

而不是：

- AI 营销站；
- ChatGPT 克隆；
- 大卡片 dashboard。

### 必须满足

- 中央 Canvas 最大；
- 控件紧凑；
- 图层列表信息密度高；
- 常用操作一眼可见；
- hover / selected / locked / hidden 状态清楚；
- 不要满页解释性文字；
- 不要用大面积品牌色；
- 不要为了美观隐藏专业功能。

如果“很好看但拖图慢”，判失败。

如果“功能能跑但比昨天 HTML 难用”，判失败。

---

## 14. 最终 v0.1 验收必须完成 4 个真实动作

### Demo 1

打开一张 R SVG，把 legend 拖到满意位置，resize 主图。

### Demo 2

把 3 个对象成组，整体移动，再撤回，再重做。

### Demo 3

保存 intent，用 R replay 输出新 SVG。

### Demo 4

把一张图的 layout 应用到另一张同构图，只复制 layout，不复制 data/style。

四个都跑通，才算 v0.1 核心完成。

---

## 15. 完成时交付

写：

`CODEX_DELIVERY_REPORT.md`

必须包含：

1. 实现了什么；
2. 哪些没有实现；
3. 每个 checkpoint 的测试结果；
4. 本机工具发现结果；
5. DeepSeek / Ark 是否测试成功（不要写 key）；
6. R round-trip 输入/输出文件；
7. Template 测试结果；
8. 已知 bug；
9. 启动方式；
10. 建议下一步。

不要只写“build passed”。

产品最终验收标准不是编译通过，而是：

> **用户是否真的能少说十轮“左一点、右一点、大一点、小一点”。**

