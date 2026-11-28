# Deck media/apps/telemetry helper — persistent NDJSON worker.
# Slow WinRT calls run in a RunspacePool so they never block the reader loop.

[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$ErrorActionPreference = 'Stop'

function Write-Response {
    param([object]$Id, [bool]$Ok, $Data, [string]$ErrorMessage)
    $payload = [ordered]@{ id = $Id; ok = $Ok }
    if ($Ok) { $payload['data'] = $Data } else { $payload['error'] = $ErrorMessage }
    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Depth 6 -Compress))
    [Console]::Out.Flush()
}

function Write-DebugLine {
    param([string]$Message)
    [Console]::Error.WriteLine($Message)
}

$workerScript = @'
param($request)

function Await-IAsync {
    param($Operation, [type]$ResultType, [int]$TimeoutMs = 2000)
    if ($null -eq $Operation) { return $null }

    $asTaskDefinition = [System.WindowsRuntimeSystemExtensions].GetMethods() |
        Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 } |
        Select-Object -First 1
    if ($null -eq $asTaskDefinition) { throw 'System.WindowsRuntimeSystemExtensions.AsTask not found' }

    $asTask = $asTaskDefinition.MakeGenericMethod($ResultType)
    $task = $asTask.Invoke($null, @($Operation))
    if (-not $task.Wait($TimeoutMs)) { throw "WinRT operation timed out after ${TimeoutMs}ms" }
    return $task.Result
}

function Get-MediaState {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
    $manager = Await-IAsync ($managerType::RequestAsync()) $managerType 2000
    if ($null -eq $manager) { return $null }

    $session = $manager.GetCurrentSession()
    if ($null -eq $session) { return $null }

    $propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
    $props = Await-IAsync ($session.TryGetMediaPropertiesAsync()) $propsType 2000
    if ($null -eq $props) { return $null }

    $playback = $session.GetPlaybackInfo()
    $timeline = $session.GetTimelineProperties()

    $title = [string]$props.Title
    $artist = [string]$props.Artist
    $album = [string]$props.Album
    $app = [string]$session.SourceAppUserModelId

    $artwork = $null
    if ($null -ne $props.Thumbnail) {
        try {
            $streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
            $stream = Await-IAsync ($props.Thumbnail.OpenReadAsync()) $streamType 2000
            if ($null -ne $stream) {
                $length = [int]$stream.Size
                $bytes = New-Object byte[] $length
                $reader = New-Object System.IO.BinaryReader($stream)
                try { [void]$reader.Read($bytes, 0, $length) } finally { $reader.Dispose() }
                $artwork = 'data:image/png;base64,' + [Convert]::ToBase64String($bytes)
            }
        } catch {
            $artwork = $null
        }
    }

    $state = [ordered]@{
        title = $title
        artist = $artist
        album = $album
        playing = ([int]$playback.PlaybackStatus -eq 4)
        app = $app
        artwork = $artwork
        at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }

    if ($null -ne $timeline) {
        try {
            $state['positionSec'] = [math]::Round($timeline.Position.TotalSeconds, 1)
            $state['durationSec'] = [math]::Round($timeline.MaxSeekTime.TotalSeconds, 1)
        } catch { }
    }

    return $state
}

function Invoke-MediaControl {
    param([string]$Command)
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
    $manager = Await-IAsync ($managerType::RequestAsync()) $managerType 2000
    $session = $manager.GetCurrentSession()
    if ($null -eq $session) { return $false }

    switch ($Command) {
        'playpause' { [void](Await-IAsync ($session.TryTogglePlayPauseAsync()) ([bool]) 2000) }
        'next'      { [void](Await-IAsync ($session.TrySkipNextAsync()) ([bool]) 2000) }
        'previous'  { [void](Await-IAsync ($session.TrySkipPreviousAsync()) ([bool]) 2000) }
        default     { throw "Unknown media command: $Command" }
    }
    return $true
}

function Get-Apps {
    $roots = @(
        (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
        (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs')
    )
    $shell = New-Object -ComObject WScript.Shell
    $apps = @()
    $seen = @{}

    foreach ($root in $roots) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue) {
            $lower = $file.Name.ToLowerInvariant()
            if ($lower -match 'uninstall|uninstaller|help|readme|documentation') { continue }
            try {
                $shortcut = $shell.CreateShortcut($file.FullName)
                $target = [string]$shortcut.TargetPath
                if ([string]::IsNullOrWhiteSpace($target)) { continue }
                $name = [string]$shortcut.Arguments
                $displayName = [System.IO.Path]::GetFileNameWithoutExtension($file.Name)
                $id = [System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::UTF8.GetBytes($file.FullName))).Replace('-', '').Substring(0, 16).ToLowerInvariant()
                if ($seen.ContainsKey($id)) { continue }
                $seen[$id] = $true
                $apps += [ordered]@{ id = $id; name = $displayName; target = $target }
            } catch { }
        }
    }

    return @($apps | Sort-Object name)
}

function Get-AppIcon {
    param([string]$Target)
    if ([string]::IsNullOrWhiteSpace($Target) -or -not (Test-Path -LiteralPath $Target -ErrorAction SilentlyContinue)) { return $null }

    Add-Type -AssemblyName System.Drawing
    $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($Target)
    if ($null -eq $icon) { return $null }

    $bitmap = $null
    try {
        $bitmap = $icon.ToBitmap()
        $stream = New-Object System.IO.MemoryStream
        $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        return 'data:image/png;base64,' + [Convert]::ToBase64String($stream.ToArray())
    } finally {
        if ($null -ne $bitmap) { $bitmap.Dispose() }
        $icon.Dispose()
    }
}

function Get-TopProcesses {
    param([string]$Sort)
    $processes = Get-Process -ErrorAction SilentlyContinue
    if ($Sort -eq 'memory') {
        $selected = $processes | Sort-Object WorkingSet64 -Descending | Select-Object -First 15
    } else {
        $selected = $processes | Sort-Object CPU -Descending | Select-Object -First 15
    }

    return @($selected | ForEach-Object {
        [ordered]@{
            pid = [int]$_.Id
            name = [string]$_.ProcessName
            cpuMs = [math]::Round([double]$_.CPU * 1000, 1)
            memoryMb = [math]::Round($_.WorkingSet64 / 1MB, 1)
        }
    })
}

function Get-NetCounters {
    $adapters = Get-NetAdapterStatistics -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -notmatch 'Loopback|Tunnel' }
    if ($null -eq $adapters) { return $null }

    $rx = 0L
    $tx = 0L
    foreach ($adapter in $adapters) {
        $rx += [long]$adapter.ReceivedBytes
        $tx += [long]$adapter.SentBytes
    }
    return [ordered]@{ rxBytes = $rx; txBytes = $tx }
}

$op = [string]$request.op
switch ($op) {
    'media.read' {
        $data = Get-MediaState
        if ($null -ne $data -and $data.artwork) {
            $key = "$($data.app)|$($data.title)|$($data.artist)"
            if ($DeckArtworkCache.ContainsKey($key)) {
                $data['artwork'] = $null
            } else {
                $DeckArtworkCache[$key] = $true
            }
            $data['artworkHash'] = $key
        }
        return @{ ok = $true; data = $data }
    }
    'media.control' {
        [void](Invoke-MediaControl ([string]$request.command))
        return @{ ok = $true; data = $null }
    }
    'apps.list' { return @{ ok = $true; data = @(Get-Apps) } }
    'apps.icon' {
        $target = [string]$request.target
        if ([string]::IsNullOrWhiteSpace($target)) {
            $match = @(Get-Apps | Where-Object { $_.id -eq [string]$request.appId } | Select-Object -First 1)
            if ($match.Count -gt 0) { $target = [string]$match[0].target }
        }
        return @{ ok = $true; data = (Get-AppIcon $target) }
    }
    'procs.top' { return @{ ok = $true; data = @(Get-TopProcesses ([string]$request.sort)) } }
    'net.counters' { return @{ ok = $true; data = (Get-NetCounters) } }
    default { return @{ ok = $false; error = "Unknown op: $op" } }
}
'@

$artworkCache = @{}
$initialSessionState = [System.Management.Automation.Runspaces.InitialSessionState]::CreateDefault()
$initialSessionState.Variables.Add(
    [System.Management.Automation.Runspaces.SessionStateVariableEntry]::new('DeckArtworkCache', $artworkCache, 'Artwork keys already sent to the agent')
)
$pool = [System.Management.Automation.Runspaces.RunspaceFactory]::CreateRunspacePool(1, 4, $initialSessionState, $Host)
$pool.Open()

# A dedicated runspace reads stdin so slow WinRT calls never hold up the queue.
$queue = [System.Collections.Concurrent.ConcurrentQueue[object]]::new()
$readerScript = {
    param($targetQueue)
    while ($true) {
        $line = [Console]::In.ReadLine()
        if ($null -eq $line) { break }
        if ($line.Length -gt 0) { $targetQueue.Enqueue($line) }
    }
}
$reader = [PowerShell]::Create()
$reader.Runspace = [RunspaceFactory]::CreateRunspace()
$reader.Runspace.Open()
[void]$reader.AddScript($readerScript).AddArgument($queue)
$readerHandle = $reader.BeginInvoke()

$active = [System.Collections.Generic.List[object]]::new()

while ($true) {
    $line = $null
    if ($queue.TryDequeue([ref]$line)) {
        try {
            $request = $line | ConvertFrom-Json
        } catch {
            continue
        }

        $ps = [PowerShell]::Create()
        $ps.RunspacePool = $pool
        [void]$ps.AddScript($workerScript).AddArgument($request)
        $handle = $ps.BeginInvoke()
        $active.Add([pscustomobject]@{ Ps = $ps; Handle = $handle; Id = $request.id })
    }

    for ($i = $active.Count - 1; $i -ge 0; $i--) {
        $job = $active[$i]
        if (-not $job.Handle.IsCompleted) { continue }

        try {
            $invoked = $job.Ps.EndInvoke($job.Handle)
            $errors = @($job.Ps.Streams.Error | ForEach-Object { $_.ToString() } | Where-Object { $_.Length -gt 0 })
            if ($errors.Count -gt 0) {
                throw ($errors -join '; ')
            }
            $output = @($invoked)
            if ($output.Count -eq 0) {
                Write-Response -Id $job.Id -Ok $true -Data $null
            } else {
                $value = $output[0]
                # ConvertTo-Json needs plain objects, not PSObject wrappers from a runspace.
                if ($value -is [System.Management.Automation.PSCustomObject]) {
                    $value = [psobject]::new($value)
                }
                $errorText = [string]$value.error
                if ([string]::IsNullOrWhiteSpace($errorText)) { $errorText = "Operation failed in media helper" }
                Write-Response -Id $job.Id -Ok ([bool]$value.ok) -Data $value.data -ErrorMessage $errorText
            }
        } catch {
            $message = $_.Exception.Message
            if ([string]::IsNullOrWhiteSpace($message)) { $message = 'Media helper job failed' }
            Write-Response -Id $job.Id -Ok $false -ErrorMessage $message
        } finally {
            $job.Ps.Dispose()
            $active.RemoveAt($i)
        }
    }

    if ($readerHandle.IsCompleted -and $queue.Count -eq 0 -and $active.Count -eq 0) { break }
    Start-Sleep -Milliseconds 5
}
