"""
demo 用的本地服务：
1. 提供本目录的静态文件；
2. POST /upload 上传附件，保存为 static/viewer/file/yyyyMMdd/UUID.扩展名，返回 {url, name, size}；
3. GET /list 返回已上传的附件（记录在 static/viewer/file/list.json），刷新页面后还能再打开。
只监听本机 127.0.0.1。
"""
import json
import os
import sys
import uuid
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

ROOT = os.path.dirname(os.path.abspath(__file__))
FILE_DIR = os.path.join(ROOT, "static", "viewer", "file")
LIST_FILE = os.path.join(FILE_DIR, "list.json")
TYPES = ("pdf", "docx", "xlsx", "xls")
MAX_SIZE = 50 * 1024 * 1024


def load_list():
    if not os.path.exists(LIST_FILE):
        return []
    with open(LIST_FILE, encoding="utf-8") as f:
        return json.load(f)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, format, *args):
        # 不逐条打印请求：Windows 控制台被点中进入“选择”状态时，往窗口输出会卡住，整个服务就没有响应了
        pass

    def end_headers(self):
        # 改了脚本刷新即生效，不用强制刷新
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/list":
            self.send_json(200, load_list())
            return
        super().do_GET()

    def do_POST(self):
        if self.path != "/upload":
            self.send_json(404, {"msg": "not found"})
            return
        name = unquote(self.headers.get("X-File-Name", ""))
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
        size = int(self.headers.get("Content-Length", "0"))
        if ext not in TYPES:
            self.send_json(400, {"msg": "只支持 pdf、docx、xlsx、xls"})
            return
        if size > MAX_SIZE:
            self.send_json(400, {"msg": "文件不能超过 50M"})
            return
        day = date.today().strftime("%Y%m%d")
        os.makedirs(os.path.join(FILE_DIR, day), exist_ok=True)
        saved = str(uuid.uuid4()) + "." + ext
        with open(os.path.join(FILE_DIR, day, saved), "wb") as f:
            f.write(self.rfile.read(size))
        item = {"url": "/viewer/file/" + day + "/" + saved, "name": name, "size": size}
        items = load_list()
        items.insert(0, item)
        with open(LIST_FILE, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=1)
        self.send_json(200, item)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8098
    print("附件在线查看 Demo（open-file-viewer）：http://localhost:%d/" % port)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
