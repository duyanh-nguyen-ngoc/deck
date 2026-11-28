<#
.SYNOPSIS
Compiles the windowless Deck system tray app into dist\Deck.exe.
#>
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'apps\tray\DeckTray.cs'
$iconPath = Join-Path $root 'apps\tray\deck.ico'
$dist = Join-Path $root 'dist'
$output = Join-Path $dist 'Deck.exe'

if (-not (Test-Path -LiteralPath $source)) {
    throw "Tray source not found: $source"
}

if (-not (Test-Path -LiteralPath $iconPath)) {
    Add-Type -AssemblyName System.Drawing
    $bitmap = New-Object System.Drawing.Bitmap 48, 48
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.Clear([System.Drawing.Color]::FromArgb(11, 15, 20))
    $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(79, 140, 255))
    $graphics.FillEllipse($brush, 6, 6, 36, 36)
    $graphics.FillRectangle($brush, 20, 6, 8, 36)
    $graphics.Dispose()
    $brush.Dispose()

    $icon = [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
    $stream = [System.IO.File]::Create($iconPath)
    try { $icon.Save($stream) } finally { $stream.Dispose() }
    $icon.Dispose()
    $bitmap.Dispose()
    Write-Host "Generated $iconPath"
}

$cscCandidates = @(
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $cscCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if ($null -eq $csc) { throw '.NET Framework 4 csc.exe was not found on this machine.' }

New-Item -ItemType Directory -Force -Path $dist | Out-Null

$arguments = @(
    '/nologo',
    '/target:winexe',
    '/optimize+',
    ("/win32icon:" + $iconPath),
    ("/out:" + $output),
    '/r:System.Windows.Forms.dll',
    '/r:System.Drawing.dll',
    '/r:System.Net.Http.dll',
    $source
)

& $csc @arguments
if ($LASTEXITCODE -ne 0) { throw "csc.exe failed with exit code $LASTEXITCODE" }
if (-not (Test-Path -LiteralPath $output)) { throw "Compiled executable not found: $output" }

Write-Host "Built $output"
