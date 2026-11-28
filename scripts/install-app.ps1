<#
.SYNOPSIS
Builds Deck and installs a Start Menu shortcut for dist\Deck.exe.
#>
param([switch]$Desktop)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    & npm.cmd run build:app
    if ($LASTEXITCODE -ne 0) { throw "npm run build:app failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$exe = Join-Path $root 'dist\Deck.exe'
$icon = Join-Path $root 'apps\tray\deck.ico'
if (-not (Test-Path -LiteralPath $exe)) { throw "Deck.exe not found: $exe" }

$shell = New-Object -ComObject WScript.Shell
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$shortcut = $shell.CreateShortcut((Join-Path $startMenu 'Deck.lnk'))
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $root
$shortcut.IconLocation = $icon
$shortcut.Description = 'Deck local agent (system tray)'
$shortcut.Save()
Write-Host "Created Start Menu shortcut: $startMenu\Deck.lnk"

if ($Desktop) {
    $desktopPath = [Environment]::GetFolderPath('Desktop')
    $desktopShortcut = $shell.CreateShortcut((Join-Path $desktopPath 'Deck.lnk'))
    $desktopShortcut.TargetPath = $exe
    $desktopShortcut.WorkingDirectory = $root
    $desktopShortcut.IconLocation = $icon
    $desktopShortcut.Description = 'Deck local agent (system tray)'
    $desktopShortcut.Save()
    Write-Host "Created desktop shortcut: $desktopPath\Deck.lnk"
}

Write-Host "Enable 'Start with Windows' from the tray menu if you want autostart."
