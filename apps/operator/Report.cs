using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace DumpTether.Operator;

internal sealed record Stats(int RegisteredUserCount, int ActiveUserCount, int ConfirmedUserCount,
    int ActiveSessionCount, int RecentlySeenSessionCount, int BoardCount, int ActiveTaskCount,
    int ArchivedTaskCount, DateTimeOffset GeneratedAt);

internal sealed record Account(string Email, bool IsActive, bool Confirmed, int ActiveSessionCount,
    int OwnedBoardCount, DateTimeOffset CreatedAt, DateTimeOffset? LastLoginAt)
{
    public string State => !IsActive ? "Locked" : Confirmed ? "Active" : "Unconfirmed";
    public string Joined => CreatedAt.LocalDateTime.ToString("dd MMM yyyy");
    public string LastSeen => LastLoginAt?.LocalDateTime.ToString("dd MMM yyyy HH:mm") ?? "Never";
}

internal sealed record Host(string Name, double Load1, int Cores, double MemoryTotalMiB,
    double MemoryFreeMiB, double DiskTotalGiB, double DiskFreeGiB, double UptimeSeconds, bool Ready);

internal sealed record Container(string Service, string Image, string State, string? Health, int Restarts)
{
    public string Check => string.IsNullOrWhiteSpace(Health) ? "—" : Health;
}

internal sealed record Report(int Version, Stats? Stats, Account[] Users, Host Host, Container[] Services)
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    internal static Report Parse(string text)
    {
        if (JsonSerializer.Deserialize<Report>(text, Json) is not
            { Version: 1, Host: { Name.Length: > 0, Cores: > 0 }, Services: { Length: <= 100 },
              Users: { Length: <= 500 } } report ||
            report.Users.Any(u => u is null || string.IsNullOrWhiteSpace(u.Email)) ||
            report.Services.Any(s => s is null || string.IsNullOrWhiteSpace(s.Service)) ||
            (report.Stats is null && report.Users.Length != 0) ||
            report.Stats?.GeneratedAt == default(DateTimeOffset))
            throw new InvalidDataException();
        return report;
    }
}

internal sealed record Connection(string Host, string User, string IdentityFile)
{
    public const string Command = "sudo -n /usr/local/sbin/dumptether-report";

    public static Connection Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "connection.local.json");
        var config = JsonSerializer.Deserialize<Connection>(File.ReadAllText(path), Report.Json);
        if (config is null || !Regex.IsMatch(config.Host ?? "", @"\A[A-Za-z0-9][A-Za-z0-9.-]{0,252}\z") ||
            !Regex.IsMatch(config.User ?? "", @"\A[a-z_][a-z0-9_-]{0,31}\z") ||
            !Regex.IsMatch(config.IdentityFile ?? "", @"\A[a-zA-Z0-9_][a-zA-Z0-9_-]{0,100}\z"))
            throw new InvalidDataException();
        return config;
    }

    public async Task<Report> Read(CancellationToken token)
    {
        var key = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".ssh", IdentityFile);
        if (!File.Exists(key)) throw new FileNotFoundException();
        var ssh = Path.Combine(Environment.SystemDirectory, "OpenSSH", "ssh.exe");
        var start = new ProcessStartInfo(ssh) {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
            RedirectStandardError = true, RedirectStandardInput = true, StandardOutputEncoding = Encoding.UTF8
        };
        foreach (var arg in new[] { "-F", "none", "-T", "-a", "-x", "-oBatchMode=yes",
            "-oStrictHostKeyChecking=yes", "-oIdentitiesOnly=yes", "-oClearAllForwardings=yes",
            "-oConnectTimeout=10", "-oIdentityFile=none", "-i", key, $"{User}@{Host}", Command })
            start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new IOException();
        process.StandardInput.Close();
        using var cancel = token.Register(() => Stop(process));
        try
        {
            var errors = process.StandardError.BaseStream.CopyToAsync(Stream.Null, token);
            var buffer = new char[8192];
            var result = new StringBuilder();
            int read;
            while ((read = await process.StandardOutput.ReadAsync(buffer.AsMemory(), token)) > 0)
            {
                if (result.Length + read > 1024 * 1024) throw new InvalidDataException();
                result.Append(buffer, 0, read);
            }
            await Task.WhenAll(process.WaitForExitAsync(token), errors);
            token.ThrowIfCancellationRequested();
            if (process.ExitCode == 255) throw new UnauthorizedAccessException();
            if (process.ExitCode != 0) throw new IOException();
            return Report.Parse(result.ToString());
        }
        finally { Stop(process); }
    }

    private static void Stop(Process process)
    {
        try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
    }
}
