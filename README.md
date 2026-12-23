# open-file-viewer-demo

pdf / docx / xlsx / xls 附件在线查看，纯前端渲染，不用部署预览服务，运行时不访问外网，适合内网系统。

基于开源项目 [open-file-viewer](https://github.com/xushanpei/open-file-viewer) 1.0.0（MIT），打包成可以直接用 `<script>` 引入的单个脚本，并修正了使用中遇到的几个问题（见“打包说明”“已知问题”）。

## 运行

双击 `start.bat`（需要 Python），或执行 `python server.py 8098`，打开 http://localhost:8098/ ，上传文件后点“在线查看”。

## 目录

| 路径 | 用途 | 接入项目时 |
|---|---|---|
| `viewer/preview.html` | 预览页，地址参数 `?url=&name=&size=` | 拷入 |
| `static/js/viewer/preview.js` | 预览页脚本 | 拷入 |
| `static/js/viewer/common.js` | 后端地址、转义、水印等公共方法 | 拷入，或换成项目自己的方法 |
| `static/css/viewer.css` | 预览页样式 | 拷入 |
| `static/openFileViewer/` | 预览组件（单个脚本 + CSS + 本地 pdf.js），共 5.7M | 拷入 |
| `static/lib/` | jQuery 3.5.1 | 项目已有则不用拷 |
| `build/` | 打包源文件，升级组件时用 | 不拷 |
| `index.html`、`server.py`、`start.bat` | demo 专用：上传和附件列表 | 不拷 |

## 接入项目

1. 按上表拷入文件，保持相对路径，否则要改 `preview.html` 的引用和 `preview.js` 的 `LIB_BASE`；
2. `common.js` 的 `apiUrl` 改为项目的后端地址；
3. `preview.js` 的 `FILE_URL` 改为项目的附件地址规则（只允许预览附件目录下的文件），附件按 `apiUrl + 'static' + url` 读取，路径不同时改 `fetchFile`；
4. 用 iframe 弹窗打开 `viewer/preview.html`，父页面提供水印信息：`window.DB_USER = {name, no, noWatermark}`、`window.DB_TODAY`；
5. 前后端不同源时，后端要允许跨域读取附件。

预览页不要引入 layui.css 等全局重置样式，否则会改变 Word 文档的显示效果。

## 打包说明（`build/`）

open-file-viewer 只发布了 ES Module / CommonJS 格式，依赖没有打进包里，不能直接在页面用 `<script>` 引入，所以用 esbuild 打成一个 `<script>` 可用的文件，挂在 `window.OpenFileViewer` 上：

- 只打包 `createViewer`、`pdfPlugin`、`officePlugin` 和样式；
- **Excel 解析换成官方 SheetJS 0.20.3**：组件默认用第三方个人维护的分支 `@stackline/xlsx`（基于 0.20.3 修改）；
- pdf.js 不打进包里，由页面传入本地的 4.10.38；
- PPT 渲染器（含 echarts，约 1.3M）不打包，只预览 pdf / docx / xlsx / xls；
- 组件里 pdf.js 的 worker、字体映射、标准字体默认从外网 jsdelivr CDN 加载（页面已全部传本地地址，运行时不会走到），打包后把这 3 处 CDN 地址替换掉，扫描时不再出现外部链接；
- 部分依赖引用了 Node 内置模块（浏览器用不到的分支），同 Vite 的处理换成空模块。
- **修正组件 bug**：读 Excel 单元格样式的正则只认 `<c ...>`，带命名空间前缀的文件（`<x:c ...>`，.NET 程序生成的 Excel 常见）的“自动换行”、字体样式全部读不到；打包时把该正则改为同时匹配带前缀的写法（上游最新代码仍未修）。
- **内置日期格式改为中文 Excel 的显示方式**：SheetJS 的内置格式 14、22 按英文版显示为 `1/5/24`、`1/5/24 9:30`，中文 Excel 显示为 `2024/1/5`、`2024/1/5 9:30`；SheetJS 每次解析都会重置格式表，页面里改不了，打包时把 SheetJS 格式表初始值（两处）改为 `yyyy/m/d`、`yyyy/m/d h:mm`。

升级组件：在单独目录放 `build/` 下的 4 个文件，改 `package.json` 版本号，`npm install` 后执行 `node build.mjs <输出目录>`，把输出的 `open-file-viewer.min.js` / `.min.css` 替换到 `static/openFileViewer/`。CDN 地址数量不是 3 处、或两处补丁找不到原代码时打包会报错，说明组件 / SheetJS 代码变了，需要重新核对。

## 安全处理

| 问题 | 处理 | 实测 |
|---|---|---|
| pdf.js CVE-2024-4367（字体代码生成执行脚本） | 用 4.10.38（已修复），并强制 `isEvalSupported: false`（组件选项里没有这一项，`preview.js` 的 `safePdfjs` 包装了 `getDocument` 加上） | — |
| PDF 打开失败时组件默认退回浏览器自带的 PDF 查看器（iframe） | `webFallbackScripts: 'never'`；组件显示失败卡片（带“下载 PDF”链接）时改为显示本页的错误提示 | 损坏 PDF 显示“文件无法在线查看…” |
| Word 内嵌 HTML 片段（altChunk）会放进同源 iframe 显示，**组件默认开启** | 关闭 `renderAltChunks` | 构造的恶意 docx：默认参数会生成 iframe，本页 0 个 |
| Word 超链接可构造 `javascript:` | 渲染后过滤，只留 http / https / mailto / 页内锚点 | 构造的恶意链接被去掉，点击不执行；https 链接保留 |
| SheetJS 0.20.2 以前的 CVE-2023-30533、CVE-2024-22363 | 用官方 0.20.3 | — |
| 工具栏搜索、下载、打印 | 关闭 | — |
| 不支持的格式组件默认显示下载链接 | 改为显示本页的错误提示 | — |

## 实测结果（Chrome 无界面模式，1440×900）

| 文件 | 结果 |
|---|---|
| 中文文字 PDF（5 页含横版页，字体不嵌入） | 正常，中文清晰；字体映射从本地 `cmaps/` 加载 |
| 图片型 PDF（3 页、10M） | 正常；空白页误判提示已隐藏 |
| 损坏 PDF | 显示“文件无法在线查看，可能已损坏、加密，或格式与扩展名不符” |
| DOCX（带表格、颜色） | 正常，原尺寸显示，表格、颜色、加粗保留 |
| DOCX（构造的恶意链接 + altChunk） | `javascript:` 链接去掉，altChunk 不显示 |
| 损坏 DOCX / XLSX（文本改扩展名，或 zip 头正确但内容损坏） | 显示错误提示（不再显示组件自带的“解析失败”面板） |
| 损坏 XLS（OLE 头正确但内容损坏） | 显示错误提示 |
| XLSX（内置日期格式 14、22） | 显示 2024/1/5、2024/1/5 9:30 |
| XLSX（4 个工作表、红色表头） | 正常，表头底色、白字保留，工作表可切换；设了“自动换行”的单元格换行显示完整（1177 个单元格无截断） |
| XLSX（.NET 生成、XML 带 `x:` 前缀，3 个工作表） | 自动换行的 636 个单元格全部完整显示；大标题（没设自动换行）延伸到右侧空单元格完整显示，拖动列宽、放大后延伸范围随之更新；工作表标签在底部，可切换 |
| XLSX（整列下拉，WPS 模板常见） | 正常，日期显示 2023-11-10 |
| XLSX（5000 行 × 20 列） | 约 2 秒显示，每次 200 行，点按钮翻页 |
| XLS（多工作表、合并单元格） | 正常 |
| 损坏 XLS（文本改扩展名） | SheetJS 按文本表格显示内容 |
| 全部文件 | 无 JS 报错；**外部请求 0 个**（含 pdf.js worker 内的请求） |

## 已知问题

- 组件有两个 bug 导致 Excel 设了“自动换行”的单元格被截成一行（CSS 优先级问题、带前缀的 XML 读不到样式，上游最新代码都未修），已分别在 `viewer.css` 和打包补丁中修正。
- 组件按文件名扩展名选择渲染方式，`preview.js` 传的是校验过的附件地址扩展名（`file.xlsx` 这种），不用地址参数里的原始文件名。
- 组件 1.0.0 刚发布（2026-06 创建），Office 解析集中在一个很大的源文件里，后续版本行为可能变化，升级后需按上表重新实测。
- 旧版 `.doc` 的解析代码里有针对特定文档模板的硬编码内容，说明 `.doc` 解析是按样例调出来的；本 demo 不支持 `.doc`。
- Word 用的 docx-preview 是 0.3.7（组件锁定的版本）。
