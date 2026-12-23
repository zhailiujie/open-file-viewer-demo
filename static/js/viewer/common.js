/**
 * 预览页公共方法：地址参数、转义、水印、文件大小
 */

// 后端地址：demo 由 server.py 提供，接入项目时改为项目的后端地址
var apiUrl = location.protocol + '//' + location.host + '/';

/**
 * HTML 转义
 * @param str 文字
 */
function escapeHtml(str) {
    return str.replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * 读取地址参数
 * @param name 参数名
 */
function dbParam(name) {
    var match = new RegExp('[?&]' + name + '=([^&]*)').exec(window.location.search);
    return match ? decodeURIComponent(match[1]) : '';
}

/**
 * 转义展示（空值显示为空串）
 * @param value 文字
 */
function dbEsc(value) {
    return value === null || value === undefined ? '' : escapeHtml(String(value));
}

/**
 * 斜纹水印：姓名 · 工号 · 当日日期，铺满所在区域（DB_USER.noWatermark 为 true 时不显示）
 * @param selector 水印容器（放在 position:relative 的区域内）
 */
function dbRenderWatermark(selector) {
    var u = window.DB_USER;
    if (u.noWatermark) {
        return;
    }
    var mark = '<span>' + dbEsc(u.name) + ' · ' + dbEsc(u.no) + ' · ' + dbEsc(window.DB_TODAY) + '</span>';
    var line = '<div class="db-wm-line">' + new Array(8).join(mark) + '</div>';
    $(selector).addClass('db-wm').html('<div class="db-wm-inner">' + new Array(15).join(line) + '</div>');
}

/**
 * 附件大小文字：满 1M（按 K 四舍五入）显示 M（保留 1 位小数），不足 1M 显示 K（取整，最小 1K），0 显示 0M
 * @param size 字节
 */
function dbSizeText(size) {
    var kb = Math.round(size / 1024);
    if (kb >= 1024) {
        return Math.round(size / 1024 / 1024 * 10) / 10 + 'M';
    }
    return size ? Math.max(1, kb) + 'K' : '0M';
}
