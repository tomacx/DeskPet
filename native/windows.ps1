$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-Result($operation, $resultType) {
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(3000)) { throw 'SMTC timeout' }
    return $task.Result
}
$manager = Wait-Result ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $manager.GetCurrentSession()
if ($null -eq $session) { Write-Output 'null'; exit }
$media = Wait-Result ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$timeline = $session.GetTimelineProperties()
$playback = $session.GetPlaybackInfo()
$playing = $playback.PlaybackStatus.ToString() -eq 'Playing'
$rate = if ($playing -and $playback.PlaybackRate -gt 0) { $playback.PlaybackRate } elseif ($playing) { 1 } else { 0 }
$now = [DateTimeOffset]::UtcNow
$position = [Math]::Max(0, ($timeline.Position - $timeline.StartTime).TotalSeconds)
$duration = ($timeline.EndTime - $timeline.StartTime).TotalSeconds
$hasTimeline = $timeline.LastUpdatedTime.Year -gt 2000 -and ($duration -gt 0 -or $position -gt 0)
if ($hasTimeline) {
    $position += [Math]::Max(0, ($now - $timeline.LastUpdatedTime).TotalSeconds) * $rate
}
if ($duration -gt 0) { $position = [Math]::Min($duration, $position) }
@{title=$media.Title; artist=$media.Artist; album=$media.AlbumTitle; source=$session.SourceAppUserModelId;
  position=$position; duration=$duration; rate=$rate; timeline=$hasTimeline; measured=$now.ToUnixTimeMilliseconds()} | ConvertTo-Json -Compress
