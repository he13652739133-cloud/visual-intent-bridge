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

第一阶段准备实现的接口：

1. `附加参考图`：选择 PNG/JPG/SVG/PDF；
2. `vision.inspect(path, task)`：返回结构化观察、provider、模型和耗时；
3. AI 上下文只接收视觉观察结果，不假装文本模型已经直接看过图片；
4. 视觉 adapter 不可用时明确提示，不静默降级；
5. 对图表参考图，重点提取布局、颜色、图例、字体层级、坐标轴、标注和面板关系，而不只是 OCR 文字。

v0.1.4 先完成 AI → R/Python → SVG → Canvas 的闭环。参考图视觉层放在下一阶段接入。
