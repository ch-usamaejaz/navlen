# Removes the "Navlen" scheduled task created by schedule-install.ps1 (and the "JobBot" task
# it was called before the rename, if it's still there).
$ErrorActionPreference = 'Stop'
$removed = $false
foreach ($name in 'Navlen', 'JobBot') {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    $removed = $true
  }
}
if ($removed) {
  Write-Output 'Removed the Navlen task. Runs now only start from the dashboard or npm run apply.'
} else {
  Write-Output 'No Navlen task was installed.'
}
