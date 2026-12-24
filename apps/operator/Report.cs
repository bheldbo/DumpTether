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
    int OwnedBoardCount, DateTimeOffset CreatedAt, DateTimeOffset? LastLoginAt,
    Guid? Id = null, DateTimeOffset? LastSeenAt = null, string? LastDevice = null,
    string? LastSessionType = null, string? LastCountry = null, bool? HasPassword = null)
{
    public string State => !IsActive ? "Locked" : Confirmed ? "Active" : "Unconfirmed";
    public string Joined => CreatedAt.LocalDateTime.ToString("dd MMM yyyy");
    public string LastLogin => LastLoginAt?.LocalDateTime.ToString("dd MMM yyyy HH:mm") ?? "Never";
    public string LastSeen => LastSeenAt?.LocalDateTime.ToString("dd MMM yyyy HH:mm") ?? "No activity";
    public string Device => string.Join(" · ", new[] { LastSessionType, LastDevice }
        .Where(value => !string.IsNullOrWhiteSpace(value)).DefaultIfEmpty("Unavailable"));
    public string Country
    {
        get
        {
            if (LastCountry is null || !Regex.IsMatch(LastCountry, @"\A[A-Z]{2}\z")) return "Unavailable";
            try { return new System.Globalization.RegionInfo(LastCountry).EnglishName; }
            catch (ArgumentException) { return "Unavailable"; }
        }
    }
}

internal sealed record Host(string Name, double Load1, int Cores, double MemoryTotalMiB,
    double MemoryFreeMiB, double DiskTotalGiB, double DiskFreeGiB, double UptimeSeconds, bool Ready);

internal sealed record Container(string Service, string Image, string State, string? Health, int Restarts)
{
    public string Check => string.IsNullOrWhiteSpace(Health) ? "—" : Health;
}

internal sealed record Report(int Version, Stats? Stats, Account[] Users, Host Host, Container[] Services,
    Backup? Backup = null)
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

internal sealed record ActionResult(bool Ok, string Code, int? RevokedCount);

internal sealed record Connection(string Host, string User, string IdentityFile, bool EnableActions = false)
{
    public const string ActionCommand = "sudo -n /usr/local/sbin/dumptether-action";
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

    public async Task<Report> Read(CancellationToken token) =>
        Report.Parse(await Execute(null, token).ConfigureAwait(false));

    public async Task<ActionResult> Apply(Account account, string action, string reason, CancellationToken token)
    {
        if (!EnableActions || account.Id is null || account.Id == Guid.Empty ||
            action is not ("send-password-reset" or "revoke-sessions") ||
            string.IsNullOrWhiteSpace(reason) || reason.Length > 300)
            throw new InvalidOperationException();
        var body = JsonSerializer.Serialize(new { action, userId = account.Id, account.Email, reason }, Report.Json);
        var text = await Execute(body, token).ConfigureAwait(false);
        var reply = JsonSerializer.Deserialize<ActionResult>(text, Report.Json);
        if (reply is null || reply.Ok && (action == "send-password-reset"
            ? reply.Code != "reset-sent" : reply.Code != "sessions-revoked" || reply.RevokedCount is not >= 0))
            throw new InvalidDataException();
        return reply;
    }

    private async Task<string> Execute(string? body, CancellationToken token)
    {
        var key = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".ssh", IdentityFile);
        if (!File.Exists(key)) throw new FileNotFoundException();
        var ssh = Path.Combine(Environment.SystemDirectory, "OpenSSH", "ssh.exe");
        var start = new ProcessStartInfo(ssh) {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
            RedirectStandardError = true, RedirectStandardInput = true, StandardOutputEncoding = Encoding.UTF8,
            StandardInputEncoding = new UTF8Encoding(false)
        };
        foreach (var arg in new[] { "-F", "none", "-T", "-a", "-x", "-oBatchMode=yes",
            "-oStrictHostKeyChecking=yes", "-oIdentitiesOnly=yes", "-oClearAllForwardings=yes",
            "-oConnectTimeout=10", "-oIdentityFile=none", "-i", key, $"{User}@{Host}", body == null ? Command : ActionCommand })
            start.ArgumentList.Add(arg);
        using var process = Process.Start(start) ?? throw new IOException();
        using var cancel = token.Register(() => Stop(process));
        try
        {
            var errors = process.StandardError.BaseStream.CopyToAsync(Stream.Null, token);
            if (body != null) await process.StandardInput.WriteAsync(body.AsMemory(), token);
            process.StandardInput.Close();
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
            return result.ToString();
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
