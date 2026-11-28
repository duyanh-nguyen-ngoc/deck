# Deck input/audio helper — persistent NDJSON worker for PowerShell 5.1.
# Spawned once by worker.ts. Every request line is {"id":N,"op":"..."}.

[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$ErrorActionPreference = 'Stop'

function Write-Response {
    param(
        [object]$Id,
        [bool]$Ok,
        $Data,
        [string]$ErrorMessage
    )

    $payload = [ordered]@{ id = $Id; ok = $Ok }
    if ($Ok) {
        $payload['data'] = $Data
    } else {
        $payload['error'] = $ErrorMessage
    }

    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Depth 6 -Compress))
    [Console]::Out.Flush()
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$nativeSource = Join-Path $scriptDir 'native.cs'
$source = Get-Content -Raw -Encoding UTF8 -Path $nativeSource

$sha = [System.Security.Cryptography.SHA256]::Create()
$hashBytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($source))
$shortHash = ([System.BitConverter]::ToString($hashBytes) -replace '-', '').Substring(0, 16).ToLowerInvariant()

if ($env:DECK_HOME) {
    $homeDir = $env:DECK_HOME
} else {
    $homeDir = Join-Path $env:USERPROFILE '.deck'
}
$cacheDir = Join-Path $homeDir 'cache'
New-Item -ItemType Directory -Path $cacheDir -Force | Out-Null
$dllPath = Join-Path $cacheDir ("native-" + $shortHash + ".dll")

if (-not (Test-Path -LiteralPath $dllPath)) {
    Add-Type -TypeDefinition $source -Language CSharp -OutputAssembly $dllPath
}
Add-Type -Path $dllPath

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ($line.Length -eq 0) { continue }

    try {
        $request = $line | ConvertFrom-Json
    } catch {
        continue
    }

    $id = $request.id
    try {
        switch ([string]$request.op) {
            'volume.get' {
                $volume = [DeckNative.Audio]::GetVolume()
                if ($null -eq $volume) {
                    Write-Response -Id $id -Ok $true -Data $null
                } else {
                    Write-Response -Id $id -Ok $true -Data @{ level = [int]$volume.level; muted = [bool]$volume.muted }
                }
            }
            'volume.set' {
                $command = [string]$request.command
                switch ($command) {
                    'mute' { [DeckNative.Audio]::ToggleMute() }
                    'up'   { [DeckNative.Audio]::StepVolume(5) }
                    'down' { [DeckNative.Audio]::StepVolume(-5) }
                    default {
                        if ($null -eq $request.level) { throw 'volume.set needs a level or command' }
                        [DeckNative.Audio]::SetVolume([int]$request.level)
                    }
                }
                Write-Response -Id $id -Ok $true -Data $null
            }
            'hotkey' {
                $modifiers = [ushort[]]@($request.modifiers)
                [DeckNative.Input]::SendChord($modifiers, [ushort]$request.key, [bool]$request.extended)
                Write-Response -Id $id -Ok $true -Data $null
            }
            'type' {
                [DeckNative.Input]::TypeUnicode([string]$request.text)
                Write-Response -Id $id -Ok $true -Data $null
            }
            'lock' {
                [void][DeckNative.Input]::Lock()
                Write-Response -Id $id -Ok $true -Data $null
            }
            'idle' {
                Write-Response -Id $id -Ok $true -Data ([DeckNative.Input]::IdleSeconds())
            }
            default {
                throw ("Unknown op: " + [string]$request.op)
            }
        }
    } catch {
        Write-Response -Id $id -Ok $false -ErrorMessage $_.Exception.Message
    }
}
