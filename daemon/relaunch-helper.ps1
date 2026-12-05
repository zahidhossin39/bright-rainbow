# Bright Rainbow relaunch helper. Runs outside Antigravity's process tree (started via WMI).
# Closes Antigravity politely (like clicking X on each window), waits for it to exit,
# then reopens it with --remote-debugging-port=0. Never force-kills: if the app won't
# close within the timeout (e.g. an unsaved-changes dialog), it gives up and says so.
param(
  [Parameter(Mandatory = $true)][int]$TargetPid,
  [Parameter(Mandatory = $true)][string]$Exe,
  [int]$TimeoutMs = 20000,
  [string]$LaunchArgs = '--remote-debugging-port=0'
)

function Show-Note($text) {
  if ($env:BR_HELPER_QUIET -eq '1') { return }
  [void](New-Object -ComObject WScript.Shell).Popup($text, 0, 'Bright Rainbow', 48 + 4096)
}

$p = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
if ($p) {
  $deadline = (Get-Date).AddMilliseconds($TimeoutMs)
  while (-not $p.HasExited -and (Get-Date) -lt $deadline) {
    $p.Refresh()
    if ($p.MainWindowHandle -ne 0) { [void]$p.CloseMainWindow() }  # one window per pass
    Start-Sleep -Milliseconds 500
  }
  if (-not $p.HasExited) {
    Show-Note "Antigravity didn't close, so it wasn't reopened. Quit it yourself, then open it again."
    exit 1
  }
}

# Wait for the single-instance lock: no other main process of this exe may remain.
$exeName = [IO.Path]::GetFileName($Exe)
for ($i = 0; $i -lt 40; $i++) {
  $left = Get-CimInstance Win32_Process -Filter "Name='$exeName'" |
    Where-Object { $_.ExecutablePath -eq $Exe -and $_.CommandLine -notmatch '--type=|--import=' }
  if (-not $left) { break }
  Start-Sleep -Milliseconds 250
}
Start-Sleep -Milliseconds 300
Start-Process -FilePath $Exe -ArgumentList $LaunchArgs -WorkingDirectory ([IO.Path]::GetDirectoryName($Exe))
exit 0
