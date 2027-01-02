# Pearl CVD collector on a reactor PC. Run once in PowerShell, as the Windows user that runs LabVIEW:
#   powershell -ExecutionPolicy Bypass -File .\install_pe01.ps1
# Run it in PowerShell "as administrator" to also hear the PLC and MW generator (pktmon needs an elevated task).
# Needs Python 3.8 or newer (python.org installer, "Add python.exe to PATH" ticked). Run it again to update the files.
param([string]$Machine = "PE01", [string]$Dir = "C:\PearlCollector", [string]$DataDir = "C:\MPCVD\Data",
      [string]$RecipeDir = "C:\MPCVD\Part A Recipe",
      [string]$ApiUrl = "https://app.pearllgd.com/api/telemetry/ingest")
$ErrorActionPreference = "Stop"
function Check($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

$python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $python) { throw "Python is not installed (or not on PATH): https://www.python.org/downloads/windows/" }
if (-not (Test-Path $DataDir)) { throw "$DataDir not found: is this the reactor PC?" }

$task = "PearlCollector-$Machine"
Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($admin) {
  # the task runs elevated, so only administrators may change what it runs (the user reads it and writes its own files)
  & icacls $Dir /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)(F)" "*S-1-5-18:(OI)(CI)(F)" "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)(RX)" | Out-Null; Check "icacls folder"
}
Copy-Item "$PSScriptRoot\collector.py", "$PSScriptRoot\requirements.txt" $Dir -Force
if (-not (Test-Path "$Dir\venv\Scripts\python.exe")) { & $python -m venv "$Dir\venv"; Check "venv" }
& "$Dir\venv\Scripts\python.exe" -m pip install --quiet -r "$Dir\requirements.txt"; Check "pip install numpy"

$config = "$Dir\config.json"
if (-not (Test-Path $config)) {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $token = -join ($bytes | ForEach-Object { $_.ToString("x2") })
  $json = @{ machine = $Machine; api_url = $ApiUrl; token = $token; data_dir = $DataDir; recipe_dir = $RecipeDir } | ConvertTo-Json
  [IO.File]::WriteAllText($config, $json)
  # only this user and administrators may read the token
  & icacls $config /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(M)" "*S-1-5-32-544:(F)" "*S-1-5-18:(F)" | Out-Null; Check "icacls"
  Write-Host ""
  Write-Host "New token for $Machine. Register it ONCE in the Neon SQL editor, then close this window:" -ForegroundColor Yellow
  Write-Host "  select public.telemetry_register_key('$Machine', '$token');"
  Write-Host ""
}

$action = New-ScheduledTaskAction -Execute "$Dir\venv\Scripts\pythonw.exe" -Argument "`"$Dir\collector.py`" --config `"$config`"" -WorkingDirectory $Dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$($env:USERDOMAIN)\$($env:USERNAME)"
# below-normal priority, never stopped for running long, started again if it dies, one copy only
$settings = New-ScheduledTaskSettingsSet -Priority 7 -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$who = "$($env:USERDOMAIN)\$($env:USERNAME)"
$level = if ($admin) { "Highest" } else { "Limited" }
$principal = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel $level
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
if (-not $admin) { Write-Warning "Not run as administrator: the PLC and MW generator are not heard, only the LabVIEW files are read." }

Write-Host "Checking that the run file can be read (nothing is sent):"
& "$Dir\venv\Scripts\python.exe" "$Dir\collector.py" --config $config --check
Start-ScheduledTask -TaskName $task
Write-Host "Started. Log: $Dir\collector.log"
