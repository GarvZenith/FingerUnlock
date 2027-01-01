# Installs FingerUnlockDesktopBridge as a boot-time SYSTEM Scheduled Task
# so Railway Relay + [M] overlay work immediately after Windows restart, BEFORE login.
$ErrorActionPreference = 'Stop'

$nodeExe = (Get-Command node -ErrorAction Stop).Source
$scriptPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'FingerUnlockDesktop\desktop_app.js'
if (-not (Test-Path $scriptPath)) {
    throw "Cannot find desktop_app.js at $scriptPath"
}

$taskName = 'FingerUnlockDesktopBridge'
Write-Host "Registering boot task '$taskName' -> `"$nodeExe`" `"$scriptPath`""

# Stop any temporary user-session Companion process so the SYSTEM boot service binds port 5598 cleanly
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine -like '*FingerUnlockDesktop*desktop_app.js*'
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

$action = New-ScheduledTaskAction -Execute $nodeExe -Argument ('"' + $scriptPath + '"') -WorkingDirectory (Split-Path -Parent $scriptPath)
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 2

$info = Get-ScheduledTask -TaskName $taskName
Write-Host "OK: '$taskName' registered at Windows boot (SYSTEM) — Current State: $($info.State)"
