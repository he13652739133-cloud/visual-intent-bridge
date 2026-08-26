# Visual Intent Bridge v0.1.6：数据导入、追溯与回源

## 目标

数据层不是“把 Excel 内容复制进聊天框”，而是把原始数据、绘图代码、生成 SVG 和人工视觉编辑组织成一条可追溯链路。

```text
CSV / XLSX
   ↓ 本地预览与字段摘要
AI 只看到字段摘要 + 少量样本
   ↓
R / Python 通过 VIB_DATA_PATH 本地读取全量数据
XLSX 通过 VIB_DATA_SHEET 获取当前工作表
   ↓
outcome/<job>/
  figure.svg
  figure.R / figure.py
  source-data.csv / source-data.xlsx
  figure-meta.json
   ↓
Canvas 直接编辑 / 视觉质检
   ↓
查看关联数据 → 编辑工作副本 → 原脚本重算 → 新 outcome 版本
```

## 数据隐私

- Renderer 可以显示用户选择的数据文件名、字段摘要和预览行。
- 发送给 DeepSeek / Ark 的上下文不包含本机绝对路径。
- AI 只接收字段类型、缺失情况和前 8 行左右样本；大表不会整体塞进聊天上下文。
- 正式计算由本机 R / Python 通过 `VIB_DATA_PATH` 读取数据。
- XLSX 当前工作表通过 `VIB_DATA_SHEET` 注入；绘图脚本不需要把 sheet 名写死。
- `figure-meta.json` 只记录原文件名，不记录用户磁盘完整路径。

## Outcome bundle

当一次出图使用了数据文件，`figure:run-generated` 自动把数据复制到新的 outcome 目录，并让绘图脚本实际读取该副本：

```text
outcome/<timestamp>_<task>/
  <figure>.svg
  figure.py 或 figure.R
  source-data.csv / source-data.xlsx
  figure-meta.json
```

这样一个 outcome 目录已经具备最基本的复现材料，不依赖用户原始文件仍停留在原路径。

## 查看关联数据

Canvas 右键遵循 provenance，而不是视觉猜测：

- 任意外部 SVG：显示“无关联数据”。
- 由当前数据工作副本生成的图：显示“查看关联数据”。
- 不从 SVG 点位、线段或坐标反推原始数据。
- 即使界面当前挂着数据，只要生成代码没有实际引用 `VIB_DATA_PATH`，也不会复制数据或建立 provenance。

## XLSX 工作表

- XLSX 会返回全部 `sheetNames`，界面可直接切换当前工作表。
- AI 字段摘要、预览、编辑和 `sheetName` 会跟随用户当前选择。
- 出图时当前 sheet 会写入 `VIB_DATA_SHEET`，并记录在 `figure-meta.json` 的 `data.sheetName`。
- 数据工作副本编辑只修改指定 sheet；其他 sheet 保留。
- 重新生成后会尽量保持用户当前选中的 sheet，而不是强制跳回第一个工作表。

## 编辑数据

数据编辑只作用于 outcome 内的工作副本，不修改用户最初选择的 CSV / XLSX。

Renderer 只提交发生变化的单元格：

```text
rowIndex + columnIndex + value
```

主进程在本地执行 cell-level 更新：

- CSV：保留未编辑行，按 CSV 转义规则重新写入。
- XLSX：通过 openpyxl 修改指定工作表的目标单元格并保存；其他工作表保留。输入框传来的字符串会根据原单元格类型尽量保持为数值、日期、布尔值或空值，避免把数值列误写成文本列。

当前 UI 最多加载 20 行预览用于直接编辑，不会把预览行误当成整张表覆盖原文件。

## 安全回源条件

“有关联数据”不等于“可以编辑后重算”。只有同时满足以下条件，才开放“编辑数据”：

1. 当前 SVG 是当前 `lastGeneratedSource` 的输出；
2. 有 outcome 数据副本；
3. 原生成脚本显式使用 `VIB_DATA_PATH`；
4. 生成后没有人工 Canvas 编辑。

如果模型把数据硬编码在脚本里，数据只能查看，不能假装 round-trip。

如果用户已经拖动对象、改字、改颜色等，数据重生成会被禁用，以免整图重画覆盖人工 Visual Intent。

## 版本化重算

保存数据修改后：

1. 修改当前 outcome 数据工作副本；
2. 使用原 R / Python 绘图逻辑重跑；
3. 生成新的 outcome 目录；
4. 新目录再次复制修改后的数据副本、脚本、SVG 和 metadata；
5. Canvas 加载新 SVG；
6. 后续版本继续从新 bundle 追溯。

这形成版本链，而不是原地覆盖全部产物。

## 已验证

v0.1.6 smoke 已覆盖：

- CSV 引号逗号、字段类型、缺失值预览；
- XLSX 首工作表、日期/数值/缺失识别；
- AI 上下文隐藏本机绝对路径；
- `VIB_DATA_PATH` 本地注入；
- `VIB_DATA_SHEET` 注入并进入 metadata；
- outcome 自动保存数据副本与 metadata；
- CSV 工作副本修改 → Python 重跑 → SVG 数值变化，原 CSV 不变；
- XLSX 工作副本修改 → Python 重跑 → SVG 数值变化，原 XLSX 不变，其他 sheet 保留；字符串形式的数值编辑仍保持 Excel 数值类型；
- UI “编辑数据 → 保存并重新生成”完整路径；
- 生成后人工改字会自动禁用数据重生成。

## 后续

- 支持更多行的虚拟化数据表编辑；
- 首版显式 data lineage 已落地：`vib-data-lineage/v0.1` 会把 figure / panel / series 与真实数据列、x/y/color/size/shape/facet 编码及筛选条件写入生成动作、`figure-meta.json` 和项目 workspace；不存在于当前数据表的字段会被白名单过滤。
- 对象级 lineage 只接受生成端真实写入 SVG 的稳定 ID：binding 可声明 `sourceIds`，Canvas 沿实际 SVG 图元祖先收集 `id` / `data-vib-lineage` 后精确匹配当前选择。Matplotlib 可用 `Artist.set_gid()` 形成稳定 SVG ID；没有稳定 ID 的 R/其他后端保留 figure/panel/series 元数据，不从颜色、位置或点位猜数据关系。
- `sourceIds` 现在会在 Electron 主进程再次与最终 SVG 的真实 `id` / `data-vib-lineage` 核对；只写在 JSON、没有实际出现在 SVG 中的假 ID 会在返回值和 `figure-meta.json` 中同时移除。
- 右键命中带稳定 ID 的 series / panel 后，“查看关联数据”不再只是展示 lineage 文字，而是从 outcome 数据工作副本读取相关列并执行安全的 `eq / in / range` 筛选；CSV 与 XLSX 都已真实验证。任意 `expr` 条件只记录不执行，避免在主进程中 `eval` 任意表达式。
- lineage 聚焦数据视图最多扫描 200,000 行、返回前 100 行，并明确显示扫描行数、匹配行数与是否截断；用户可一键“查看整表”退出聚焦视图。
- Matplotlib 真机已验证 `Artist.set_gid()` → SVG 稳定 ID → 当前系列 lineage → 对应数据行的完整链。R 当前 `svglite/ggplot2` 可用但 `gridSVG` 未安装；因此 R 若无法稳定写 ID，会自动降级为语义 lineage，不启用对象级绑定，且不会为测试擅自安装额外包。
- 多 primitive 系列新增 `sourceIdPrefixes`：例如柱组真实 SVG ID 为 `vib-bars-a-0 / vib-bars-a-1 / ...` 时，binding 可只声明已验证前缀 `vib-bars-a-`。Electron 仅在最终 SVG 至少存在一个该前缀的真实 ID 时保留它；不存在的 `ghost-prefix-` 会自动移除。这样 line/scatter/collection 可用精确 `sourceIds`，bar/forest 等多元素系列可用受控前缀，不需要枚举动态数量的 primitive。
- 项目重开后的数据重连已统一 provenance 状态：项目 JSON 仍不保存绝对数据路径；用户重新挂一份数据后，如果当前生成脚本依赖 `VIB_DATA_PATH`，软件会把该文件设为当前工作关联、按新表字段重新清洗 lineage，并恢复右键“查看关联数据”与后续源代码修正。重新挂数据前仍保持禁用，防止误用缺失/旧数据。
- 已验证组合状态：项目保存 lineage → 重开 → 重新挂数据 → 当前系列聚焦数据 → 视觉质检源代码修正 → lineage 保留 → 人工 Canvas 修改后数据重生成自动禁用。
- 后续继续扩大真实后端的稳定 ID 注入覆盖，并让右键“查看关联数据”进一步按当前 series/panel 自动缩窄到相关列/筛选结果；
- 对数据编辑后的人工 Visual Intent 研究可重放策略，而不是简单禁止；
- 支持更完整的 Python round-trip adapter。
