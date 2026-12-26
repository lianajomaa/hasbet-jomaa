# Jomaa - Windows setup: desktop shortcut, optional auto-start and firewall rule.
# Usage (from the Jomaa folder):
#   powershell -ExecutionPolicy Bypass -File scripts\windows\install.ps1              # desktop shortcut
#   powershell -ExecutionPolicy Bypass -File scripts\windows\install.ps1 -AutoStart   # + start with Windows
#   powershell -ExecutionPolicy Bypass -File scripts\windows\install.ps1 -Firewall    # + allow other shop PCs (needs admin)
#   powershell -ExecutionPolicy Bypass -File scripts\windows\install.ps1 -Remove      # remove everything above
param([switch]$AutoStart, [switch]$Firewall, [switch]$Remove)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$vbs = Join-Path $root 'jomaa.vbs'
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$icon = Join-Path $PSScriptRoot 'jomaa.ico'
$desktop = [Environment]::GetFolderPath('Desktop')
$startup = [Environment]::GetFolderPath('Startup')
$desktopLnk = Join-Path $desktop 'Jomaa.lnk'
$startupLnk = Join-Path $startup 'Jomaa (server).lnk'
$ruleName = 'Jomaa (port 5050)'

function New-Shortcut($path, $extraArg) {
  $shell = New-Object -ComObject WScript.Shell
  $s = $shell.CreateShortcut($path)
  $s.TargetPath = $wscript
  $s.Arguments = ('"{0}" {1}' -f $vbs, $extraArg).Trim()
  $s.WorkingDirectory = $root
  $s.IconLocation = "$icon,0"
  $s.Description = 'Jomaa'
  $s.Save()
}

if ($Remove) {
  Remove-Item $desktopLnk, $startupLnk -ErrorAction SilentlyContinue
  try { Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction Stop; Write-Host 'Firewall rule removed.' } catch {}
  Write-Host 'Jomaa shortcuts removed.'
  exit 0
}

# Files that came from a download carry a "from the internet" mark, which makes Windows ask "Run anyway" every time.
Write-Host 'Unblocking Jomaa files...'
Get-ChildItem -Path $root -Recurse -File -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\node_modules\\' } |
  Unblock-File -ErrorAction SilentlyContinue

New-Shortcut $desktopLnk ''
Write-Host "Desktop shortcut created: $desktopLnk"

if ($AutoStart) {
  New-Shortcut $startupLnk 'nobrowser'
  Write-Host 'Jomaa will start in the background when Windows starts.'
}

if ($Firewall) {
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) {
    Write-Host 'The firewall rule needs administrator rights. Run setup-firewall.bat (it asks for permission).'
  } else {
    Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort 5050 -Action Allow -Profile Private | Out-Null
    Write-Host 'Firewall rule added: other PCs on the shop network can open Jomaa.'
  }
}
