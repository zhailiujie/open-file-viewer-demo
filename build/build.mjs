import * as esbuild from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const out = process.argv[2];
mkdirSync(out, { recursive: true });

// pdf.js 由页面传入（项目本地的 4.10.38 legacy），不打进包里；库里默认的 import("pdfjs-dist") 换成直接报错
const stubPdfjs = {
  name: "stub-pdfjs",
  setup(build) {
    build.onResolve({ filter: /^pdfjs-dist/ }, (args) => ({ path: args.path, namespace: "stub-pdfjs" }));
    build.onLoad({ filter: /.*/, namespace: "stub-pdfjs" }, () => ({
      contents: "throw new Error('pdfjs-dist 未打包，请通过 pdfPlugin({ pdfjs }) 传入');",
      loader: "js"
    }));
  }
};

// 部分依赖引用了 Node 内置模块（浏览器里用不到的分支），同 Vite 的处理：替换成空模块
const stubNode = {
  name: "stub-node",
  setup(build) {
    build.onResolve({ filter: /^(buffer|util|fs|path|stream|crypto)$/ }, (args) => ({ path: args.path, namespace: "stub-node" }));
    build.onLoad({ filter: /.*/, namespace: "stub-node" }, () => ({ contents: "module.exports = {};", loader: "js" }));
  }
};

// 只预览 pdf / docx / xlsx / xls，PPT 渲染器（含 echarts）不打包，减小体积
const stubPptx = {
  name: "stub-pptx",
  setup(build) {
    build.onResolve({ filter: /^@aiden0z\/pptx-renderer/ }, (args) => ({ path: args.path, namespace: "stub-pptx" }));
    build.onLoad({ filter: /.*/, namespace: "stub-pptx" }, () => ({
      contents: "throw new Error('PPT 预览未打包');",
      loader: "js"
    }));
  }
};

// 修正组件 bug：读 Excel 单元格样式（自动换行、字体）时用正则 /<c\b[^>]*>/ 找单元格，
// 带命名空间前缀的文件（<x:c ...>，.NET OpenXML SDK 等生成）匹配不到，样式全部丢失；改为同时匹配带前缀的写法。
// 找不到原代码说明组件版本变了，需要重新核对
const fixPrefixedCell = {
  name: "fix-prefixed-cell",
  setup(build) {
    build.onLoad({ filter: /@open-file-viewer[\\/]core[\\/]dist[\\/]index\.js$/ }, (args) => {
      const code = readFileSync(args.path, "utf8");
      const from = "sheetXml.matchAll(/<c\\b[^>]*>/gi)";
      if (code.split(from).length !== 2) {
        throw new Error("未找到读取单元格样式的代码：" + from);
      }
      return { contents: code.replace(from, "sheetXml.matchAll(/<(?:[\\w.-]+:)?c\\b[^>]*>/gi)"), loader: "js" };
    });
  }
};

// 中文 Excel 里内置日期格式 14、22 显示为 2024/1/5、2024/1/5 9:30，SheetJS 按英文版显示为 1/5/24、1/5/24 9:30；
// SheetJS 每次解析都会用 SSF_init_table 重置格式表，页面里改不了，这里把格式表初始值（两处）改为中文 Excel 的格式。
// 替换数不对说明 SheetJS 版本变了，需要重新核对
const fixChineseDate = {
  name: "fix-chinese-date",
  setup(build) {
    build.onLoad({ filter: /sheetjs-official[\\/]xlsx\.mjs$/ }, (args) => {
      let code = readFileSync(args.path, "utf8");
      const pairs = [
        ["t[14]= 'm/d/yy';", "t[14]= 'yyyy/m/d';"],
        ["t[22]= 'm/d/yy h:mm';", "t[22]= 'yyyy/m/d h:mm';"],
        ["14: 'm/d/yy',", "14: 'yyyy/m/d',"],
        ["22: 'm/d/yy h:mm',", "22: 'yyyy/m/d h:mm',"]
      ];
      for (const [from, to] of pairs) {
        if (code.split(from).length !== 2) {
          throw new Error("未找到 SheetJS 内置日期格式：" + from);
        }
        code = code.replace(from, to);
      }
      return { contents: code, loader: "js" };
    });
  }
};

const result = await esbuild.build({
  entryPoints: ["entry.js"],
  bundle: true,
  format: "iife",
  globalName: "OpenFileViewer",
  outfile: out + "/open-file-viewer.min.js",
  minify: true,
  legalComments: "eof",
  target: ["chrome80"],
  // Excel 解析换成官方 SheetJS 0.20.3（开源项目默认用的是第三方分支 @stackline/xlsx）
  alias: { xlsx: "sheetjs-official" },
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
  plugins: [stubPdfjs, stubNode, stubPptx, fixPrefixedCell, fixChineseDate],
  metafile: true,
  logLevel: "warning"
});
writeFileSync("meta.json", JSON.stringify(result.metafile));

// 库里 pdf.js 的 worker、字体映射、标准字体默认从 jsdelivr CDN 加载（页面已全部传入本地地址，不会走到），
// 替换掉 CDN 地址，内网扫描不再出现外部链接；替换数不对说明库版本变了，需要重新核对
const file = out + "/open-file-viewer.min.js";
const code = readFileSync(file, "utf8");
const cdn = "https://cdn.jsdelivr.net/npm/pdfjs-dist@";
const count = code.split(cdn).length - 1;
if (count !== 3) {
  throw new Error("jsdelivr 地址数量为 " + count + "，与预期的 3 处不符");
}
writeFileSync(file, code.split(cdn).join("/pdfjs-dist-not-bundled@"));
