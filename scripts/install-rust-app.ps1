<#
.SYNOPSIS
Builds the Rust deck.exe, installs it to %LOCALAPPDATA%\Deck and creates a Start Menu shortcut.
#>
param([switch]$Desktop)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Push-Location $root
try {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }

    $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
    & cargo.exe build --release -p deck-agent
    if ($LASTEXITCODE -ne 0) { throw "cargo build --release failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$source = Join-Path $root 'target\x86_64-pc-windows-gnu\release\deck-agent.exe'
$installDir = Join-Path $env:LOCALAPPDATA 'Deck'
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
$exe = Join-Path $installDir 'deck.exe'
Copy-Item -LiteralPath $source -Destination $exe -Force

$shell = New-Object -ComObject WScript.Shell
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$shortcut = $shell.CreateShortcut((Join-Path $startMenu 'Deck.lnk'))
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $installDir
$shortcut.IconLocation = $exe
$shortcut.Description = 'Deck native agent (system tray)'
$shortcut.Save()
Write-Host "Installed $exe and created $startMenu\Deck.lnk"

if ($Desktop) {
    $desktopPath = [Environment]::GetFolderPath('Desktop')
    $desktopShortcut = $shell.CreateShortcut((Join-Path $desktopPath 'Deck.lnk'))
    $desktopShortcut.TargetPath = $exe
    $desktopShortcut.WorkingDirectory = $installDir
    $desktopShortcut.IconLocation = $exe
    $desktopShortcut.Description = 'Deck native agent (system tray)'
    $desktopShortcut.Save()
}
