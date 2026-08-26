# Visual Intent Bridge 推广文案

## 标题

### 不用再跟 AI 说“再往左一点”的科研图编辑器

Visual Intent Bridge 是一个用来继续编辑 R、Python 和 AI 生成科研图的本地桌面工具。

它干的事很简单：代码先把图画出来，你直接在画布上拖位置、改文字、改颜色、选中某个点或系列。VIB 会把这些修改继续保留在工作流里，后面的 AI、R、Python 可以接着你已经改好的状态工作，不用每次重新生成一张图。

选中对象后，可以直接让 AI 只改这个对象；挂上 CSV / XLSX 后，可以调用本机 R、Python、Stata 分析，再根据真实分析结果出图；一张图调好的布局也可以存成模板，套到下一张同系列图上，目标图自己的数据和文字不会被替换。

如果你的日常流程是 **R / Python / AI 出图 → PPT / Illustrator 手动精修 → 数据更新后再重新改一遍**，这个项目主要就是想省掉中间这段重复工作。

开源地址：https://github.com/he13652739133-cloud/visual-intent-bridge

---

## 更短版本

### AI 把图画出来以后，直接上手改

Visual Intent Bridge 是一个科研 SVG 编辑器，可以直接编辑 R、Python、AI 生成的图。

拖动、改字、改颜色这些人工修改不会停在 PPT 里；VIB 会把它们继续留在工作流中，后续 AI 和代码可以接着当前状态继续。它还支持选中对象后让 AI 局部修改、本机 R / Python / Stata 分析出图，以及同系列图之间迁移版式模板。

适合经常遇到“图已经差不多了，但最后还要手调半天”的人。

---

## GitHub / Hacker News

**The missing return path from manual figure edits back to AI and code.**

R, Python or AI generates the plot. You polish the actual SVG by hand. Visual Intent Bridge keeps those edits structured so the next AI/code step can continue from the figure you actually changed.

- edit real SVG objects and text;
- select an object, then ask AI to change only that target;
- run local R / Python / Stata analysis and render from saved result artifacts;
- save a layout once and reuse it on a related figure without replacing its data or labels.

If your current workflow ends with “export to PowerPoint, tweak it, and redo the tweaks next time the data changes”, VIB is trying to reconnect that last mile.

---

## GitHub About

首选：

> The missing return path from manual figure edits back to AI, R and Python.

备选：

> Edit code-generated scientific figures by hand — without breaking the AI/code pipeline.
