# Registers the "Navlen" scheduled task for the current user. Every hour (and at logon) it
# runs src/scheduled.js, which starts the daily run once the time set in the dashboard's
# Settings has passed, then emails the digest. Missed checks run when the PC wakes up.
#   npm run schedule:install      (run again any time; it replaces the task)
#   npm run schedule:uninstall    (removes it)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction Stop).Source

# conhost --headless runs the console program without opening a window.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' `
  -Argument "--headless `"$node`" --env-file=.env src/scheduled.js" `
  -WorkingDirectory $root
$hourly = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Hours 1)
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

# The task was called "JobBot" before the product became Navlen; two tasks would both run hourly.
if (Get-ScheduledTask -TaskName 'JobBot' -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName 'JobBot' -Confirm:$false
  Write-Output 'Removed the old JobBot task.'
}

Register-ScheduledTask -TaskName 'Navlen' -Action $action -Trigger @($hourly, $logon) -Settings $settings `
  -Description 'Navlen: daily job search run and digest email (see the project README).' -Force | Out-Null

$task = Get-ScheduledTask -TaskName 'Navlen'
$info = $task | Get-ScheduledTaskInfo
Write-Output "Installed the Navlen task. It checks every hour; next check: $($info.NextRunTime)."
Write-Output "Remove it with: npm run schedule:uninstall"
