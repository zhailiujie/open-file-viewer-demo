/**
 * 附件在线查看弹窗：PDF、Word（docx）、Excel（xlsx / xls）在浏览器中渲染，预览区叠加水印。
 * 渲染用开源项目 open-file-viewer 1.0.0（MIT），已打包成单个脚本，放在 static/openFileViewer（全部本地文件，不访问外网）：
 * PDF 用本地的 pdf.js 4.10.38，Word 用 docx-preview，Excel 用 SheetJS 0.20.3 解析后渲染成网页表格。
 * 安全处理：PDF 关闭字体代码生成（isEvalSupported），打开失败时不退回浏览器自带查看器；
 * Word 不渲染内嵌 HTML（renderAltChunks）并过滤超链接；工具栏不提供搜索、下载、打印
 */

// 附件地址（相对 upload.basepath，地址参数）
var fileUrl = dbParam('url');

// 原始文件名（地址参数）
var fileName = dbParam('name');

// 文件大小（字节，地址参数，早期数据没有）
var fileSize = dbParam('size');

// 只预览附件目录下的文件：/viewer/file/yyyyMMdd/UUID.扩展名
var FILE_URL = /^\/viewer\/file\/\d{8}\/[0-9a-f-]{36}\.(pdf|docx|xlsx|xls)$/i;

// 第三方库目录（pdf.js 的中文字体映射、标准字体在 worker 中加载，相对路径会按 worker 所在目录解析，所以用绝对地址）
var LIB_BASE = new URL('../static/openFileViewer/', location.href).href;

// 解析失败的默认提示
var PARSE_FAIL = '文件无法在线查看，可能已损坏、加密，或格式与扩展名不符';

// 渲染成功时组件生成的内容（PDF 页面、Word 版式、Excel 工作表）；没有说明组件显示的是自带的失败、转换提示，按解析失败处理
var RENDER_CONTENT = {pdf: '.ofv-pdf-pages', docx: '.ofv-docx-wrapper', xlsx: '.ofv-sheet', xls: '.ofv-sheet'};

// 渲染超时（毫秒）：超过该时间没完成按失败处理，不一直显示“正在加载…”（比组件自带的 Word 渲染超时 15 秒长）
var RENDER_TIMEOUT = 30000;

$(function () {
    // 水印用父页面的当前用户
    window.DB_USER = parent.DB_USER;
    window.DB_TODAY = parent.DB_TODAY;
    dbRenderWatermark('#watermark');
    preview();
});

/**
 * 读取附件并加载预览组件，完成后渲染（加载、解析期间显示“正在加载…”遮住预览区）
 */
function preview() {
    var match = FILE_URL.exec(fileUrl);
    var ext = match ? match[1].toLowerCase() : '';
    renderInfo(ext);
    if (!match) {
        showError('附件地址无效，无法在线查看');
        return;
    }
    Promise.all([fetchFile(), loadLibs(ext)]).then(function (result) {
        return renderFile(ext, result[0], result[1]);
    }).then(function () {
        $('#loading').remove();
    }).catch(function (e) {
        console.error(e);
        showError(e.tip || PARSE_FAIL);
    });
}

/**
 * 顶部文件信息：类型 + 文件名 + 大小
 * @param ext 扩展名（地址无效时为空）
 */
function renderInfo(ext) {
    $('#info').html((ext ? '<span class="ext ' + ext + '">' + ext.toUpperCase() + '</span>' : '')
        + '<span class="nm">' + dbEsc(fileName) + '</span>'
        + (fileSize ? '<span class="sz">' + dbSizeText(Number(fileSize)) + '</span>' : ''));
}

/**
 * 预览区显示错误提示
 * @param text 提示文字
 */
function showError(text) {
    $('#loading').remove();
    $('#viewer').attr('class', 'db-pv-view')
        .html('<div class="db-pv-msg"><div class="db-alert red"><span class="ic">!</span><span>' + dbEsc(text) + '</span></div></div>');
}

/**
 * 带提示文字的错误（提示直接显示给用户）
 * @param tip 提示文字
 */
function tipError(tip) {
    var e = new Error(tip);
    e.tip = tip;
    return e;
}

/**
 * 读取附件内容（附件在后端静态资源目录 /static 下）
 * @return Promise，结果为 ArrayBuffer
 */
function fetchFile() {
    return fetch(apiUrl + 'static' + fileUrl).then(function (resp) {
        if (!resp.ok) {
            throw tipError(resp.status === 404 ? '附件不存在或已被删除' : '附件读取失败（' + resp.status + '），请稍后重试');
        }
        return resp.arrayBuffer();
    }, function () {
        throw tipError('附件读取失败，请检查网络后重试');
    });
}

/**
 * 加载预览组件；PDF 还要加载 pdf.js（只提供 ES Module，用 import() 加载）
 * @param ext 扩展名
 * @return Promise，PDF 的结果为 pdf.js 模块
 */
function loadLibs(ext) {
    return Promise.all([
        loadScript('open-file-viewer.min.js'),
        ext === 'pdf' ? import(LIB_BASE + 'pdfjs/pdf.min.js') : null
    ]).then(function (result) {
        return result[1];
    }, function () {
        throw tipError('预览组件加载失败，请刷新后重试');
    });
}

/**
 * 加载脚本
 * @param name 脚本（相对第三方库目录）
 * @return Promise
 */
function loadScript(name) {
    return new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = LIB_BASE + name;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

/**
 * 渲染附件；组件报错、超时、没有渲染出该类型的有效内容（显示了自带的失败、转换提示，或内容与扩展名不符）都按失败处理，
 * 销毁组件并显示本页的错误提示
 * @param ext    扩展名
 * @param buffer 文件内容
 * @param pdfjs  pdf.js 模块（非 PDF 为 null）
 * @return Promise
 */
function renderFile(ext, buffer, pdfjs) {
    var excel = ext === 'xlsx' || ext === 'xls';
    checkZip(ext, buffer);
    // Excel 的工作表标签放到底部等样式只对 Excel 生效（Word 用的是同一个面板）
    $('#viewer').toggleClass('excel', excel);
    return new Promise(function (resolve, reject) {
        var viewer = OpenFileViewer.createViewer($.extend(viewerOptions(ext, buffer, pdfjs), {
            onLoad: function () {
                if (!$('#viewer').find(RENDER_CONTENT[ext]).length) {
                    fail(new Error('组件没有渲染出有效内容'));
                    return;
                }
                clearTimeout(timer);
                if (ext === 'docx') {
                    safeLinks($('#viewer'));
                }
                if (excel) {
                    watchSheetOverflow();
                }
                resolve();
            },
            onError: function (e) {
                fail(e);
            }
        }));
        var timer = setTimeout(function () {
            fail(tipError('文件内容较多或格式特殊，在线查看超时，无法显示'));
        }, RENDER_TIMEOUT);

        function fail(e) {
            clearTimeout(timer);
            viewer.destroy();
            reject(e);
        }
    });
}

/**
 * 组件选项：工具栏只保留缩放；PDF 按预览区宽度显示，Word 按原尺寸显示；
 * 组件按文件名的扩展名选择渲染方式，传校验过的地址扩展名，不用地址参数里的原始文件名；不支持的格式按失败处理
 * @param ext    扩展名
 * @param buffer 文件内容
 * @param pdfjs  pdf.js 模块（非 PDF 为 null）
 * @return createViewer 选项（不含回调）
 */
function viewerOptions(ext, buffer, pdfjs) {
    return {
        container: '#viewer',
        file: new Blob([buffer]),
        fileName: 'file.' + ext,
        width: '100%',
        height: '100%',
        fit: pdfjs ? undefined : 'actual',
        theme: 'light',
        locale: 'zh-CN',
        toolbar: {zoom: true, search: false, rotate: false, download: false, print: false, fullscreen: false},
        plugins: [pdfjs ? OpenFileViewer.pdfPlugin(pdfOptions(pdfjs)) : OpenFileViewer.officePlugin(officeOptions())],
        fallback: 'custom',
        renderFallback: function () {
            throw tipError('该类型的文件不支持在线查看');
        }
    };
}

/**
 * Excel：监听表格变化（切换工作表、大表翻页会重新生成表格，拖动列宽改 col 的宽度，缩放改面板的样式变量），
 * 每次变化后在下一帧重新处理文字延伸；单元格自身的样式变化（含本页加的延伸样式）不处理，避免循环
 */
function watchSheetOverflow() {
    var viewer = $('#viewer')[0];
    var pending = false;
    new MutationObserver(function (records) {
        var cellOnly = records.every(function (record) {
            return record.type === 'attributes' && /^T[DH]$/.test(record.target.tagName);
        });
        if (pending || cellOnly) {
            return;
        }
        pending = true;
        requestAnimationFrame(function () {
            pending = false;
            sheetOverflow(viewer);
        });
    }).observe(viewer, {childList: true, subtree: true, attributes: true, attributeFilter: ['style']});
    sheetOverflow(viewer);
}

/**
 * Excel 没设“自动换行”的文字超出列宽时，与 Excel 一样延伸到右侧相邻的空单元格显示，遇到有内容的单元格为止
 * （数字、居中 / 右对齐、自动换行的不延伸）：单元格允许超出并盖在右侧单元格之上，用 clip-path 限定可见范围；
 * 先清掉上次的延伸（列宽可能已变），全部读完尺寸后再统一改样式（读写交替会逐个单元格触发重新排版，大表会卡顿）
 * @param viewer 预览区
 */
function sheetOverflow(viewer) {
    var $cells = $(viewer).find('.ofv-table-scroll td, .ofv-table-scroll th');
    $cells.filter('.db-pv-spill').removeClass('db-pv-spill').css('clip-path', '');
    $cells.filter(function () {
        return isSpillCell(this);
    }).map(function () {
        return {td: this, width: this.offsetWidth, extra: emptyWidth(this)};
    }).get().forEach(function (item) {
        if (item.extra > 0) {
            var right = item.width + item.extra;
            $(item.td).addClass('db-pv-spill').css('clip-path', 'polygon(0 0, ' + right + 'px 0, ' + right + 'px 100%, 0 100%)');
        }
    });
}

/**
 * 是否需要延伸：文字超出列宽，且不是数字、合并单元格、自动换行，文件里没设居中 / 右对齐 / 两端对齐（Excel 两端对齐会自动换行）
 * （组件只按文件设置在行内样式上写对齐方式；表头 th 浏览器默认居中，但文字超出时从左侧开始排，不影响）
 * @param td 单元格（td / th）
 * @return 是否需要延伸
 */
function isSpillCell(td) {
    if ($(td).is('.ofv-cell-multiline, .ofv-cell-number, .ofv-cell-merged') || td.scrollWidth <= td.clientWidth) {
        return false;
    }
    return !/center|right|end|justify/.test(td.style.textAlign);
}

/**
 * 右侧连续的空单元格总宽度（遇到有内容的单元格为止；组件在表头单元格里放的列宽拖动把手不算内容）
 * @param td 单元格（td / th）
 * @return 宽度（px）
 */
function emptyWidth(td) {
    var width = 0;
    for (var next = td.nextElementSibling; next && isEmptyCell(next); next = next.nextElementSibling) {
        width += next.offsetWidth;
    }
    return width;
}

/**
 * 是否空单元格：没有文字，除列宽拖动把手外没有其他元素（如图片）
 * @param td 单元格（td / th）
 * @return 是否为空
 */
function isEmptyCell(td) {
    return !td.textContent && !$(td).children(':not(.ofv-column-resize-handle)').length;
}

/**
 * docx、xlsx 实际是 zip 包（开头为 PK），不是的直接按解析失败处理
 * （否则 Word 只显示一行解析失败的文字，Excel 会把内容当成文本表格显示）；xls 有 HTML 等多种格式，不检查
 * @param ext    扩展名
 * @param buffer 文件内容
 */
function checkZip(ext, buffer) {
    var head = new Uint8Array(buffer.slice(0, 2));
    if ((ext === 'docx' || ext === 'xlsx') && String.fromCharCode(head[0], head[1]) !== 'PK') {
        throw new Error('不是 zip 包');
    }
}

/**
 * PDF 选项：pdf.js、worker、中文字体映射、标准字体全部用本地文件（库的默认值是外网 CDN）；
 * 先取到文件内容再交给 pdf.js（useFetchData），打开失败时只显示提示，不退回浏览器自带的 PDF 查看器
 * @param pdfjs pdf.js 模块
 * @return pdfPlugin 选项
 */
function pdfOptions(pdfjs) {
    return {
        pdfjs: safePdfjs(pdfjs),
        compatibilityMode: 'legacy',
        workerSrc: LIB_BASE + 'pdfjs/pdf.worker.min.js',
        legacyWorkerSrc: LIB_BASE + 'pdfjs/pdf.worker.min.js',
        cMapUrl: LIB_BASE + 'pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: LIB_BASE + 'pdfjs/standard_fonts/',
        useFetchData: true,
        webFallbackScripts: 'never'
    };
}

/**
 * 包装 pdf.js：打开文档时固定关闭字体代码生成（CVE-2024-4367 的触发路径，4.2.67 起已修复，这里再加一层防护；
 * 库的 PDF 选项里没有这一项，只能在 getDocument 上加），其他属性、方法原样使用 pdf.js 的
 * @param pdfjs pdf.js 模块
 * @return 包装后的 pdf.js
 */
function safePdfjs(pdfjs) {
    var safe = Object.create(pdfjs);
    safe.getDocument = function (src) {
        return pdfjs.getDocument($.extend({}, src, {isEvalSupported: false}));
    };
    return safe;
}

/**
 * Office 选项（组件默认都开启，关闭）：Word 文档里嵌入的 HTML 片段（altChunk）会放进同源 iframe 原样执行；
 * Word 批注（含批注人、时间）不显示
 * @return officePlugin 选项
 */
function officeOptions() {
    return {docx: {renderAltChunks: false, renderComments: false}};
}

/**
 * Word 里的超链接只保留 http / https / mailto 和页内锚点，其他（如 javascript:）去掉链接，防止点击执行脚本；外部链接新窗口打开
 * @param $box 渲染容器
 */
function safeLinks($box) {
    $box.find('a[href]').each(function () {
        var href = $.trim($(this).attr('href'));
        if (/^#/.test(href)) {
            return;
        }
        if (/^(https?:|mailto:)/i.test(href)) {
            $(this).attr({target: '_blank', rel: 'noopener noreferrer'});
        } else {
            $(this).removeAttr('href');
        }
    });
}
