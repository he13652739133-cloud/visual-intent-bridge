# 与 Visual Intent Bridge 最接近的系统：重点阅读笔记 v1

本轮只记录会影响产品取舍的部分，不做文献综述式堆积。

## TailVis

TailVis 的问题意识与我们非常接近：科研图在进入论文、汇报前仍需要大量 layout、spacing、color、font、annotation 的后期调整，而编程工具不适合细调，导入 PowerPoint/Figma/Illustrator 又会切断数据绑定。

它的用户研究尤其值得重视。18 名访谈参与者中有 16 人、35 名问卷参与者中有 26 人把 refinement 视为明显痛点；35 人里只有 2 人从不跨工具，69% 经常或总是跨工具。最常被修改的是 layout/spacing（63%）、color（57%）、resize/reposition（57%）和 font（51%）。数据变化以后，43% 仍靠手工补改，26% 直接重做，只有 20% 保持自动或半自动流程。对我们来说，这说明昨天遇到的并不是一个偶然问题，而是已经可以被独立用户研究确认的一段工作流缺口。

TailVis 有四个设计点：

1. element-level selection；
2. data-aware scope expansion；
3. 根据当前对象动态出现属性控件，开放需求再用自然语言生成 widget；
4. provenance history，可分支、比较和回退。

其中最值得借鉴的是“scope expansion”：用户点一个 legend item，可以继续扩展到与它绑定的全部数据 marks，而不是靠视觉邻近选一堆对象。

它也提醒我们，固定右栏塞满所有属性并不是好办法。TailVis 会根据当前选中的 element type 动态显示相关属性，例如 point 才出现 radius，line 才出现 stroke width；超出固定属性的需求再交给自然语言，并把自然语言结果变成可继续拖动的 widget。这个“需要什么才出现什么”的思路与旧史料网页的隐藏式 UI 很吻合。

另一个值得借鉴的点是它的 history 不是简单 Ctrl+Z，而是 provenance tree。用户可以分支、比较、回到不同设计状态。这件事和我们的 Edit Diff 很接近，但我们后面可以把 provenance 再接到 source tool、template 和 preference 上，而不只记录当前 Vega-Lite state。

与我们的差别：TailVis 把数据绑定保留在 Vega-Lite 体系内部。Visual Intent Bridge 目前更想做跨后端：R、Python、MATLAB 生成的现有图都可以进入同一后期修改层，并把 edit intent 回传给原来的工具或 replay adapter。

## DirectVis

DirectVis 明确把三个问题放在一起：代码和视觉之间难对应、语言难表达精确修改、修改前缺少即时反馈。

它通过一个共享 chart state 把 SVG element identifier 和 D3 code segment 连起来，因此：

- 点图可以定位代码；
- 点代码可以定位图；
- drag/resize 可以进入源代码修改；
- LLM 也是另一种修改通道。

这个方案的优势是 code ↔ visual correspondence 很强。

局限也很明确：目前只支持 D3.js。论文自己也把扩展到其他 visualization libraries 放在未来工作里。

我们的机会不是重复“点图找代码”，而是处理没有统一 D3 state 的异构后端。这里 Visual Intent IR、semantic role 和 adapter 会比单一代码映射更重要。

## DataWink

DataWink 从一个现成 SVG 例图出发，把它拆成更有语义的中间表示，再合成可以换数据的 D3 模板。

它已经做了：

- SVG preprocessing；
- data-driven / text / decorative / configuration 分层；
- intermediate representation；
- conversational agent；
- 按需求动态生成 slider、color picker 等 widget；
- Structure / Outline / Program 多种底层视图；
- template reuse。

这和我们的“Visual Intent IR + template”有明显重叠，因此“我们有中间表示、我们能存模板”不能单独当创新点。

区别在于 DataWink 的任务主要是：从好看的例图反向得到一个可换数据的 D3 generator。我们的第一任务是：保留用户已经使用的 R/Python/MATLAB 工作流，在后期视觉修改阶段记录人的动作，并把布局迁移和偏好积累带回原有生产链。

## Surface

Surface 的产品表达很直接：有些视觉参数，用 slider/drag 比说一句话快。它把视觉修改直接写回真实前端源码，而且刻意不在工具内部再加 AI。

这给我们两个提醒：

1. “直接操作本身就是高带宽输入”这一点已经开始产品化；
2. 不要让 AI 介入所有动作。能确定性执行的几何修改，直接做；AI 只处理语义、开放任务和规则归纳。

Surface 目前主要面向网页样式，而且明确不处理结构/layout 级修改。我们恰好需要 layout、group、跨图复用和科研后端。

## 对当前路线的影响

现在不应再把产品定位压在：

- AI + SVG；
- 聊天 + 画布；
- 直接拖动；
- 中间表示；
- 保存模板。

这些单项都有近邻。

更值得持续做深的组合是：

1. **heterogeneous source round-trip**：R / Python / MATLAB / 其他代码工具；
2. **layout-only transfer**：跨图复制构图，而不覆盖 data/style/content；
3. **edit diff as durable feedback**：人的操作不是临时像素变化，而是可读、可比较、可复用的历史；
4. **preference accumulation**：多次 edit diff 才逐渐形成候选偏好，并让用户确认；
5. **local tool awareness**：桌面端知道本机有什么成熟工具，选择合适 adapter，而不是自己重造绘图引擎；
6. **low-intrusion interaction**：AI 和专业控件需要时出现，不需要时让出画布。

最后一项是本轮从旧“AI提取史料”网页得到的新补充。它不一定是论文式创新，却很可能决定产品是否真的好用。

