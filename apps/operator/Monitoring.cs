namespace DumpTether.Operator;

internal sealed record Backup(bool TimerActive, bool TimerEnabled, string? LastResult,
    DateTimeOffset? LatestUtc, long? AgeSeconds, long SizeBytes, int Count, bool Private,
    DateTimeOffset? NextUtc, DateTimeOffset? RestoreVerifiedUtc)
{
    public string Age => AgeSeconds switch
    {
        null or < 0 => "Unknown",
        < 60 => "< 1 min",
        < 3600 => $"{AgeSeconds / 60} min",
        _ => $"{AgeSeconds / 3600} h {AgeSeconds % 3600 / 60} min"
    };

    public string Size => SizeBytes switch
    {
        <= 0 => "Unknown",
        < 1024 => $"{SizeBytes} B",
        < 1048576 => $"{SizeBytes / 1024d:N1} KiB",
        _ => $"{SizeBytes / 1048576d:N1} MiB"
    };
}

internal static class Monitoring
{
    public static IEnumerable<string> BackupWarnings(Backup? backup)
    {
        if (backup == null)
        {
            yield return "Backup status unavailable. Check the VPS report installation.";
            yield break;
        }
        if (!backup.TimerActive || !backup.TimerEnabled || backup.NextUtc == null)
            yield return "Check the nightly timer. It must be active, enabled and scheduled.";
        if (backup.LastResult != "success")
            yield return backup.LastResult is null or "" or "unknown"
                ? "No result for the last backup job."
                : "The last backup job failed. Check the service journal.";
        if (!backup.Private)
            yield return "Check backup ownership and permissions on the VPS.";
        if (backup.Count <= 0 || backup.SizeBytes <= 0 || backup.LatestUtc == null)
            yield return "No completed, nonempty dump reported.";
        else
        {
            if (backup.AgeSeconds is null or < 0 or > 108000)
                yield return "The latest dump is over 30 hours old or its age is unknown.";
            if (backup.RestoreVerifiedUtc == null || backup.RestoreVerifiedUtc < backup.LatestUtc)
                yield return "No verified restore for the latest dump.";
        }
    }

    public static IEnumerable<string> ServerWarnings(Report report)
    {
        var host = report.Host;
        if (!host.Ready) yield return "API readiness check failed or unavailable.";
        if (report.Stats == null) yield return "Account statistics unavailable. Check the API and admin CLI.";
        if (host.Load1 >= host.Cores) yield return "One-minute load has reached or exceeded the core count.";
        if (host.MemoryFreeMiB <= host.MemoryTotalMiB * 0.1) yield return "10% or less RAM available.";
        if (host.DiskFreeGiB <= host.DiskTotalGiB * 0.1) yield return "10% or less disk space free.";
        if (report.Services.Length == 0)
        {
            yield return "Docker status unavailable.";
            yield break;
        }
        foreach (var name in new[] { "api", "postgres", "web", "reverse-proxy" })
            if (!report.Services.Any(service => service.Service == name))
                yield return $"Missing Docker service · {name}";
        foreach (var service in report.Services)
        {
            if (service.State != "running")
                yield return $"{service.Service} is not running.";
            else if (!string.IsNullOrWhiteSpace(service.Health) && service.Health != "healthy")
                yield return $"{service.Service} health check · {service.Health}";
            if (service.Restarts > 0)
                yield return $"{service.Service} · {service.Restarts} restarts since container creation.";
        }
    }
}
