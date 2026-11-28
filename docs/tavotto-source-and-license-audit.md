# Workbench W0 · Tavotto 源码与许可证审查

## 固定基线

Workbench 直接加载 Tavotto 0.21.3 的原始 Python 引擎。开发基线是提交 `dbaa3fb1857ea8c956fdb48f8916244c53155d3d`、树 `875640d5e981f83f37af4fd33e36cd5850210e00`。远端官方归档的 SHA-256 为 `1659e2b7c04eaa0dae51dd045f1950d2e84e486033b1b2d35fecdd4a7c7cfc9f`。已与 GitHub 树逐件比对运行源码、许可证、声明和依赖元数据，共 378 个文件。可通过锁文件和取源脚本复验核心文件。 [上游提交](https://github.com/Tavotto/Tavotto/commit/dbaa3fb1857ea8c956fdb48f8916244c53155d3d) · [锁文件](../TAVOTTO_UPSTREAM.lock.json) · [取源脚本](../scripts/fetch_tavotto.py)

## 复用范围

| 能力 | 已接入 Workbench 的上游实现 | Workbench 适配 |
| --- | --- | --- |
| Figure 捕获 | `figcapture` 的 `ShownFigures`、`BufferSaves`、`PdfPagesLedger`、`adopt_pdf_pages`、`collect_pyplot_figures`、`savefig_stem` 和 `fallback_stems` | 执行受控脚本快照，阻止普通路径 `savefig` 落盘。命名的多页 PDF 写入临时文件，允许脚本继续计页。按 Figure 记一次，最多八张。Manifest 的 `source_capture` 记录捕获来源和文件名去扩展名后的 `stem`。 |
| Artist 清单 | `figsession.LiveFigureSession.instrument_all()` 和 `manifest()`，由上游连接 `manifest.py` 内的 Artist 枚举、身份、属性、分组和绘制几何 | 保留完整原生 Manifest，映射 API 已支持的便捷文字编辑及布局字段。 |
| 编辑与导出 | `patchspec.canonicalize_with_diagnostics()`、`LiveFigureSession.do_export()` 及其 `overrides.py` 原生属性处理和导出绘制 | 保存独立的补丁，使用快照重跑。应用失败时拒绝提交。PNG、SVG、PDF 采用同一套原生补丁。 |
| 隔离及执行回执 | 已有 Workbench Apptainer 和 systemd 隔离层为当前执行入口。Tavotto `worker.py`、`pool.py` 和 `workerd` 作为后续生命周期比较依据。 | 挂载只读源码与输入，控制运行限额。预览回执绑定完整运行指纹、输入和捕获签名。 |
| 项目保存与恢复 | 上游候选为 `documentformat.py`、`documents.py`、`atomicio.py`、`doclock.py`、`layoutsession.py` 和 `versionstore.py`。本固定提交中 `layoutdir.py` 已不存在。 | 现有 API 图件历史由独立 SQLite 保存。页面级排版复用留待后续阶段。 |
| 出版预检 | 上游候选为 `preflight.py`、`exportjob.py` 和 `rendercore`。 | 当前确认基础矢量及位图导出，出版配置和 TIFF 留待后续阶段。 |

相关实现在 [捕获适配器](../renderer/tavotto_capture.py)、[渲染适配器](../renderer/python_render.py)、[运行指纹与历史重放](../wb/runtime_pin.py)。上游此前移植的拾取和分组代码保留原提交来源。 [捕获规则](https://github.com/Tavotto/Tavotto/blob/dbaa3fb1857ea8c956fdb48f8916244c53155d3d/docs/rules/backend/figure-capture-and-execution.md) · [排版落盘规则](https://github.com/Tavotto/Tavotto/blob/dbaa3fb1857ea8c956fdb48f8916244c53155d3d/docs/rules/backend/layout-versions-and-documents.md)

带运行回执的图件按原运行指纹重放。发布迁移时同时提供旧的只读 Workbench 适配器和对应的 Tavotto 源码，指纹匹配后才运行。新建图件按 Tavotto 捕获顺序排列，先列路径保存的 Figure，再列多页 PDF，随后列已展示、仍打开和纯缓冲区的 Figure。捕获来源没有对应的可写原件。

## AGPL 与交付

工作台沿用 `AGPL-3.0-only`，保留原版权与 `THIRD_PARTY_NOTICES.md`。向网络用户运行修改版时，需要为交互用户提供获取所运行版本对应源码的机会，源码包按实际发布包含上游复用源码、适配器及所需构建和安装材料。Host 继续通过受授权的 HTTP 接口传达资源引用。最终发布的对应源码范围及第三方分发清单需按实际发布包核对。 [Workbench 许可评估](../LICENSE_REVIEW.md) · [上游许可证](https://github.com/Tavotto/Tavotto/blob/dbaa3fb1857ea8c956fdb48f8916244c53155d3d/LICENSE) · [上游第三方声明](https://github.com/Tavotto/Tavotto/blob/dbaa3fb1857ea8c956fdb48f8916244c53155d3d/THIRD_PARTY_NOTICES.md)
