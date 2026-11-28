<#
.SYNOPSIS
Registers Deck to start when the current user logs on.

.DESCRIPTION
Uses Windows Task Scheduler with an InteractiveToken principal. This is
required: SendInput, Core Audio and GSMTC do not work in Session 0, so Deck
must NEVER be registered as a Windows Service (sc.exe / New-Service).
#>
param(
    [string]$TaskName = 'DeckAgent',
    [string]$DeckRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$NodeExe = (Get-Command node.exe).Source,
    [int]$Port = 7420
)

$ErrorActionPreference = 'Stop'

$scriptPath = Join-Path $DeckRoot 'apps\agent\src\index.ts'
if (-not (Test-Path -LiteralPath $scriptPath)) {
    throw "Deck agent entrypoint not found: $scriptPath"
}

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

# Encode the launcher so nested quotes survive Task Scheduler's argument parser.
$launcher = "Start-Process -FilePath '$NodeExe' -ArgumentList '`"$scriptPath`"','--port','$Port' -WindowStyle Hidden"
$encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($launcher))

$action = New-ScheduledTaskAction `
    -Execute 'powershell.exe' `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encoded" `
    -WorkingDirectory $DeckRoot

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType InteractiveToken -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Description 'Deck local agent in the interactive desktop session' `
    -Force | Out-Null

Write-Host "Registered scheduled task '$TaskName' for '$user' (InteractiveToken, AtLogOn)."
Write-Host "Run it now with: Start-ScheduledTask -TaskName '$TaskName'"
