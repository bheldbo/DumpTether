#requires -Version 7.4
# Run after a Release build in a fresh PowerShell process. Uses only synthetic data.
$ErrorActionPreference = 'Stop'
$assembly = [Reflection.Assembly]::LoadFrom("$PSScriptRoot/bin/Release/net8.0-windows/DumpTether.Operator.dll")
$parse = $assembly.GetType('DumpTether.Operator.Report').GetMethod('Parse', [Reflection.BindingFlags]'Static,NonPublic')
$monitor = $assembly.GetType('DumpTether.Operator.Monitoring')
$sample = @{
    version = 1
    stats = @{ generatedAt = '2026-01-03T03:00:00Z' }
    users = @()
    host = @{ name = 'test'; ready = $true; cores = 2; load1 = 0.3; memoryTotalMiB = 4096
              memoryFreeMiB = 3000; diskTotalGiB = 100; diskFreeGiB = 20 }
    services = @('api', 'postgres', 'web', 'reverse-proxy') | ForEach-Object {
        @{ service = $_; state = 'running'; restarts = 0; health = '' }
    }
}
function Assert-Monitoring {
    param([int]$BackupCount, [int]$ServerCount)
    $report = $parse.Invoke($null, @((ConvertTo-Json $sample -Depth 6).PSObject.BaseObject))
    $backups = $monitor.GetMethod('BackupWarnings').Invoke($null, @(,$report.Backup))
    $server = $monitor.GetMethod('ServerWarnings').Invoke($null, @($report))
    if (@($backups).Count -ne $BackupCount -or @($server).Count -ne $ServerCount) {
        throw "Expected $BackupCount backup and $ServerCount server warnings, got [$backups] [$server]"
    }
}

Assert-Monitoring 1 0 # Older v1 report
$sample.backup = @{
    timerActive = $true; timerEnabled = $true; nextUtc = '2026-01-04T00:00:00Z'
    lastResult = 'success'; private = $true; ageSeconds = 108000
    latestUtc = '2026-01-01T21:00:00Z'; restoreVerifiedUtc = '2026-01-01T21:01:00Z'
    count = 5; sizeBytes = 512000
}
Assert-Monitoring 0 0
$sample.backup.ageSeconds++
Assert-Monitoring 1 0
$sample.backup.timerEnabled = $false
$sample.backup.lastResult = 'exit-code'
$sample.backup.private = $false
$sample.backup.restoreVerifiedUtc = $null
Assert-Monitoring 5 0
$sample.backup.count = 0
$sample.host.ready = $false
$sample.host.diskFreeGiB = 5
$sample.host.memoryFreeMiB = 50
$sample.host.load1 = 4
$sample.services[0].restarts = 1
$sample.services[1].state = 'exited'
$sample.services[2].health = 'unhealthy'
Assert-Monitoring 4 7
$sample.services = @()
$sample.stats = $null
Assert-Monitoring 4 6
Write-Output 'Operator monitoring checks passed.'
