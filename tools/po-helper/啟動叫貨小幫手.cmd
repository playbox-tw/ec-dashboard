@echo off
rem 叫貨小幫手：開著這個視窗，儀表板叫貨頁的知蝦、庫存警示、uSale 自動匯入才能用。關掉視窗就停止（不會開機自己跑）。
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0po-helper.ps1" %*
