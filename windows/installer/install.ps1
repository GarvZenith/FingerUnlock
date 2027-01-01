# FingerUnlock installer — RUN AS ADMINISTRATOR.
# Copies binaries, registers the credential provider, installs the push service as
# a boot-time LocalSystem Windows service (so it's alive at the cold-boot logon
# screen), generates a token, opens firewall + Tailscale page.
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$src   = $PSScriptRoot
$dst   = 'C:\FingerUnlock'
$clsid = '{2B5B8F1A-9C3D-4E7A-B12C-3D4E5F607182}'
$svc   = 'FingerUnlockSvc'

Write-Host "Installing FingerUnlock to $dst ..."
New-Item -ItemType Directory -Force -Path $dst | Out-Null

# 0) Stop anything from a previous install so we can overwrite the files
if (Get-Service -Name $svc -ErrorAction SilentlyContinue) {
  Stop-Service -Name $svc -Force -ErrorAction SilentlyContinue
}
$proc = Get-Process -Name $svc -ErrorAction SilentlyContinue
if ($proc) {
  $proc | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
Unregister-ScheduledTask -TaskName 'FingerUnlock' -Confirm:$false -ErrorAction SilentlyContinue   # legacy per-user task

# 1) Binaries & Assets
Copy-Item "$src\FingerUnlockCP.dll"  "$dst\" -Force
Copy-Item "$src\FingerUnlockSvc.exe" "$dst\" -Force
Copy-Item "$src\tile.bmp"            "$dst\" -Force
Remove-Item "$dst\icon.bmp" -Force -ErrorAction SilentlyContinue

# Ensure user Garv's avatar stays clean and default
Remove-Item 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AccountPicture\Users\*' -Recurse -Force -ErrorAction SilentlyContinue
Get-ChildItem 'C:\ProgramData\Microsoft\User Account Pictures\S-1-5-21-*-*.png' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

# 2) Register the credential provider (machine-wide)
$clsPath  = "HKLM:\SOFTWARE\Classes\CLSID\$clsid"
$inproc   = "$clsPath\InprocServer32"
$provPath = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Authentication\Credential Providers\$clsid"
New-Item -Path $clsPath -Force | Out-Null
Set-ItemProperty -Path $clsPath -Name '(default)' -Value 'FingerUnlock Credential Provider'
New-Item -Path $inproc -Force | Out-Null
Set-ItemProperty -Path $inproc -Name '(default)' -Value "$dst\FingerUnlockCP.dll"
Set-ItemProperty -Path $inproc -Name 'ThreadingModel' -Value 'Apartment'
New-Item -Path $provPath -Force | Out-Null
Set-ItemProperty -Path $provPath -Name '(default)' -Value 'FingerUnlock Credential Provider'

# 3) Config + token (preserve an existing token on re-install)
$ini = "$dst\service.ini"
if (-not (Test-Path $ini)) {
  $tok = ([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))
  Set-Content -Path $ini -Value @('port=5599', "token=$tok", 'pushtoken=')
}
$token = ((Get-Content $ini | Where-Object { $_ -like 'token=*' }) -replace '^token=','').Trim()

$cfg = "$dst\config.ini"
if (-not (Test-Path $cfg)) {
  $un = [Environment]::UserName
  Set-Content -Path $cfg -Value @('[credentials]', "username=$un", 'domain=.', 'password=')
}

# 4) Firewall
netsh advfirewall firewall delete rule name="FingerUnlock" 2>$null | Out-Null
netsh advfirewall firewall add rule name="FingerUnlock" dir=in action=allow protocol=TCP localport=5599 | Out-Null
netsh advfirewall firewall delete rule name="FingerUnlock Companion" 2>$null | Out-Null
netsh advfirewall firewall add rule name="FingerUnlock Companion" dir=in action=allow protocol=TCP localport=5598 | Out-Null

# 5) Boot-SYSTEM Windows service (runs in session 0, before anyone logs in ->
#    cold-boot unlock; lock/logon/logoff detected via WTS session notifications)
if (-not (Get-Service -Name $svc -ErrorAction SilentlyContinue)) {
  New-Service -Name $svc -BinaryPathName "`"$dst\FingerUnlockSvc.exe`" --service" `
              -DisplayName 'FingerUnlock' -StartupType Automatic | Out-Null
} else {
  sc.exe config $svc binPath= "`"$dst\FingerUnlockSvc.exe`" --service" start= auto | Out-Null
}
Start-Sleep -Milliseconds 500
try {
  Start-Service -Name $svc
} catch {
  Write-Warning "Service start queued: $($_.Exception.Message)"
}

# 6) Pairing info + Tailscale
Write-Host ""
Write-Host "==================== FingerUnlock installed ===================="
Write-Host "Pair the phone app with:"
Write-Host "  Token : $token"
Write-Host "  IP    : (this PC)"
(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' }).IPAddress | ForEach-Object { Write-Host "          $_" }
Write-Host ""
Write-Host "Opening 1-Tap Pairing QR Code in your browser..."
Start-Process -FilePath "$dst\FingerUnlockSvc.exe" -ArgumentList "--pair-qr"
Write-Host "For unlock over the internet: install Tailscale on this PC AND your phone."
Write-Host "Test: lock with Win+L, and (for cold boot) reboot and unlock from the phone."
Write-Host "To remove: run uninstall.ps1 as admin."
