@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."
title 教研阅记
py -3 -I -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if not errorlevel 1 (
  py -3 -B deploy\local.py %1
  goto done
)
python -I -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if not errorlevel 1 (
  python -B deploy\local.py %1
  goto done
)
echo 请先安装 Python 3.10 或更新版本。安装时勾选 Add Python to PATH，完成后再次双击。
pause
exit /b 1
:done
if errorlevel 1 (
  pause
  exit /b 1
)
exit /b 0
