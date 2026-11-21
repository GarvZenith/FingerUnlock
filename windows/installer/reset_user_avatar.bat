@echo off
:: Revert user account picture back to default Windows silhouette
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo Requesting Administrator privileges to reset account picture...
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

echo Resetting user account avatar cache...
reg delete "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AccountPicture\Users" /f >nul 2>&1
reg add "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AccountPicture\Users" /f >nul 2>&1
del /f /q "C:\ProgramData\Microsoft\User Account Pictures\S-1-5-21-*-*.png" >nul 2>&1

echo.
echo ========================================================
echo User avatar restored to default Windows silhouette!
echo Press Win + L to lock screen and verify.
echo ========================================================
echo.
pause
