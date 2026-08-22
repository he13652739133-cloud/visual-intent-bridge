# 参考图与视觉适配器路线

Visual Intent Bridge 不把“看图”能力直接写死在 DeepSeek 里。

更合适的结构是：

```text
参考图 / 截图 / PDF
        ↓
Vision Adapter
  ├─ Qwen VL：UI、照片、图表、开放式视觉语义
  ├─ PaddleOCR-VL：文档、表格、OCR、版面
  └─ future provider
        ↓
结构化观察
        ↓
DeepSeek / Doubao
        ↓
R / Python / MATLAB / Canvas actions
```

`duhai-vision` 的设计与这条路线接近：视觉模型负责观察，文本模型继续承担推理、代码生成和工具编排。这样做可以把“AI看见了什么”单独记录，也允许后续更换视觉提供方。

v0.1.5 已经接入的接口：

1. `附加参考图`：当前支持 PNG/JPG/JPEG/WEBP/GIF/SVG；
2. `vision.inspect(path, task)`：返回视觉观察、provider、模型和耗时；
3. AI 上下文只接收视觉观察结果，不假装文本模型已经直接看过图片；
4. 视觉 adapter 不可用时明确提示，不静默降级；
5. 对图表参考图，重点提取布局、颜色、图例、字体层级、坐标轴、标注和面板关系，而不只是 OCR 文字。

当前实现支持两类配置入口：

- 通用 OpenAI-compatible 视觉接口：通过 `VISION_API_KEY`、`VISION_BASE_URL`、`VISION_MODEL` 配置；
- Qwen-VL：通过 `DASHSCOPE_API_KEY` 配置，默认走兼容接口；
- Duhai Vision / PaddleOCR-VL：检测本机 Duhai Vision 目录与 PaddleOCR token，作为独立观察器运行。

没有视觉 key 或本地视觉环境时，用户仍可以把参考图挂到当前任务，但软件会明确说“尚未分析”，不会把文件路径当成模型已经看过图片。

下一阶段重点不是再增加上传按钮，而是把视觉观察结果进一步结构化，例如明确输出：面板数量、主图区域、图例锚点、文字层级、颜色角色、可复用布局约束和不应复用的数据内容。
