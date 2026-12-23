@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 附件在线查看 Demo（open-file-viewer）：http://localhost:8098/
echo 关闭本窗口即停止服务（标题出现“选择”时按 Esc 恢复）
start "" http://localhost:8098/
python -I server.py 8098
