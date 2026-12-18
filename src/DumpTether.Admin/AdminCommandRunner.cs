using DumpTether.App.Administration;
using DumpTether.App.Auth;
using System.Text.Json;
using System.ComponentModel.DataAnnotations;
using DumpTether.App.Email;

namespace DumpTether.Admin;

internal sealed class AdminCommandRunner
{
    private readonly IAdministrationService _service;
    private readonly IAuthService _authService;

    public AdminCommandRunner(IAdministrationService service, IAuthService authService)
    {
        _service = service;
        _authService = authService;
    }

    public async Task<int> RunAsync(string[] args, CancellationToken cancellationToken)
    {
        try
        {
            if (args.Length == 0 || IsHelp(args[0]))
            {
                ShowHelp();
                return 0;
            }

            return (args[0].ToLowerInvariant(), args.ElementAtOrDefault(1)?.ToLowerInvariant()) switch
            {
                ("stats", null) => await ShowStatisticsAsync(cancellationToken),
                ("action", null) => await RunActionAsync(cancellationToken),
                ("report", null) => await WriteReportAsync(cancellationToken),
                ("users", "list") => await ListUsersAsync(args, cancellationToken),
                ("users", "show") => await ShowUserAsync(args, cancellationToken),
                ("users", "lock") => await LockUserAsync(args, cancellationToken),
                ("users", "unlock") => await UnlockUserAsync(args, cancellationToken),
                ("users", "delete") => await DeleteUserAsync(args, cancellationToken),
                ("users", "send-password-reset") => await SendPasswordResetAsync(args, cancellationToken),
                ("sessions", "revoke") => await RevokeSessionsAsync(args, cancellationToken),
                _ => UnknownCommand()
            };
        }
        catch (ValidationException exception)
        {
            Console.Error.WriteLine($"Operation refused: {exception.Message}");
            return 3;
        }
        catch (Exception exception) when (exception is EmailDeliveryException or HttpRequestException or TaskCanceledException)
        {
            Console.Error.WriteLine("The reset email could not be confirmed. Check the email provider.");
            return 4;
        }
        catch (ArgumentException exception)
        {
            Console.Error.WriteLine($"Invalid input: {exception.Message}");
            return 2;
        }
        catch (InvalidOperationException exception)
        {
            Console.Error.WriteLine($"Operation refused: {exception.Message}");
            return 3;
        }
    }

    private async Task<int> RunActionAsync(CancellationToken cancellationToken)
    {
        static int Reply(string code, int? revokedCount = null)
        {
            var ok = code is "reset-sent" or "sessions-revoked";
            Console.WriteLine(JsonSerializer.Serialize(new { ok, code, revokedCount }));
            return ok ? 0 : 3;
        }

        try
        {
            var input = new byte[8193];
            var length = await Console.OpenStandardInput().ReadAtLeastAsync(
                input, input.Length, throwOnEndOfStream: false, cancellationToken);
            if (length == input.Length)
            {
                return Reply("invalid-request");
            }

            using var json = JsonDocument.Parse(input.AsMemory(0, length));
            var request = json.RootElement;
            if (request.ValueKind != JsonValueKind.Object || request.EnumerateObject().Count() != 5)
            {
                return Reply("invalid-request");
            }

            string? Read(string key, int maxLength)
            {
                if (!request.TryGetProperty(key, out var item) || item.ValueKind != JsonValueKind.String)
                {
                    return null;
                }
                var value = item.GetString()!;
                return string.IsNullOrWhiteSpace(value) || value.Length > maxLength || value.Any(char.IsControl)
                    ? null : value.Trim();
            }

            var action = Read("action", 32);
            var email = Read("email", 320);
            var actor = Read("actor", 160);
            var reason = Read("reason", 1000);
            if (email is null || actor is null || reason is null ||
                !Guid.TryParseExact(Read("userId", 36), "D", out var userId) || userId == Guid.Empty)
            {
                return Reply("invalid-request");
            }

            switch (action)
            {
                case "send-password-reset":
                    await _authService.SendPasswordResetForOperatorAsync(email, actor, reason, cancellationToken, userId);
                    return Reply("reset-sent");
                case "revoke-sessions":
                    var count = await _service.RevokeSessionsAsync(email, actor, reason, cancellationToken, userId);
                    return count.HasValue ? Reply("sessions-revoked", count) : Reply("account-unavailable");
                default:
                    return Reply("invalid-request");
            }
        }
        catch (Exception exception) when (exception is JsonException or ArgumentException)
        {
            return Reply("invalid-request");
        }
        catch (ValidationException)
        {
            return Reply("account-unavailable");
        }
        catch (Exception exception) when (exception is EmailDeliveryException or HttpRequestException or TaskCanceledException)
        {
            return Reply("delivery-failed");
        }
        catch (Exception)
        {
            // Provider and persistence errors can contain private details.
            return Reply("action-failed");
        }
    }

    private async Task<int> WriteReportAsync(CancellationToken cancellationToken)
    {
        var stats = await _service.GetStatisticsAsync(cancellationToken);
        var users = await _service.ListUsersAsync(null, 500, cancellationToken);
        var report = new
        {
            version = 1,
            stats,
            users = users.Select(user => new
            {
                user.Id,
                user.Email,
                user.HasPassword,
                user.LastSeenAt,
                user.LastDevice,
                user.LastCountry,
                user.LastSessionType,
                user.IsActive,
                confirmed = user.EmailConfirmedAt.HasValue,
                user.ActiveSessionCount,
                user.OwnedBoardCount,
                user.CreatedAt,
                user.LastLoginAt
            })
        };
        await JsonSerializer.SerializeAsync(Console.OpenStandardOutput(), report,
            new JsonSerializerOptions(JsonSerializerDefaults.Web), cancellationToken);
        return 0;
    }

    private async Task<int> ShowStatisticsAsync(CancellationToken cancellationToken)
    {
        var statistics = await _service.GetStatisticsAsync(cancellationToken);
        Console.WriteLine($"Generated: {statistics.GeneratedAt:u}");
        Console.WriteLine($"Registered users: {statistics.RegisteredUserCount}");
        Console.WriteLine($"Active users: {statistics.ActiveUserCount}");
        Console.WriteLine($"Confirmed users: {statistics.ConfirmedUserCount}");
        Console.WriteLine($"Active sessions: {statistics.ActiveSessionCount}");
        Console.WriteLine($"Sessions seen in the last 15 minutes: {statistics.RecentlySeenSessionCount}");
        Console.WriteLine($"Boards: {statistics.BoardCount}");
        Console.WriteLine($"Active tasks: {statistics.ActiveTaskCount}");
        Console.WriteLine($"Archived tasks: {statistics.ArchivedTaskCount}");
        Console.WriteLine();
        Console.WriteLine("Recent session activity is an approximation, not a live online-user count.");
        return 0;
    }

    private async Task<int> ListUsersAsync(string[] args, CancellationToken cancellationToken)
    {
        var search = GetOption(args, "--search");
        var limit = int.TryParse(GetOption(args, "--limit"), out var parsedLimit) ? parsedLimit : 100;
        var users = await _service.ListUsersAsync(search, limit, cancellationToken);

        Console.WriteLine("ACTIVE  CONFIRMED  SESSIONS  BOARDS  CREATED                 EMAIL");
        foreach (var user in users)
        {
            Console.WriteLine(
                $"{YesNo(user.IsActive),-6}  {YesNo(user.EmailConfirmedAt.HasValue),-9}  " +
                $"{user.ActiveSessionCount,8}  {user.OwnedBoardCount,6}  " +
                $"{user.CreatedAt:u}  {user.Email}");
        }

        Console.WriteLine($"{users.Count} user(s).");
        return 0;
    }

    private async Task<int> ShowUserAsync(string[] args, CancellationToken cancellationToken)
    {
        var email = RequirePositional(args, 2, "email");
        var details = await _service.GetUserAsync(email, cancellationToken);
        if (details is null)
        {
            return NotFound(email);
        }

        var user = details.User;
        Console.WriteLine($"Email: {user.Email}");
        Console.WriteLine($"Display name: {user.DisplayName}");
        Console.WriteLine($"Active: {YesNo(user.IsActive)}");
        Console.WriteLine($"Email confirmed: {YesNo(user.EmailConfirmedAt.HasValue)}");
        Console.WriteLine($"Created: {user.CreatedAt:u}");
        Console.WriteLine($"Last login: {FormatDate(user.LastLoginAt)}");
        Console.WriteLine($"Owned boards: {user.OwnedBoardCount}");
        Console.WriteLine($"Workspace memberships: {user.MembershipCount}");
        Console.WriteLine();
        Console.WriteLine("Sessions:");

        foreach (var session in details.Sessions)
        {
            var state = session.RevokedAt.HasValue
                ? $"revoked {session.RevokedAt:u}"
                : session.ExpiresAt <= DateTimeOffset.UtcNow
                    ? "expired"
                    : "active";
            Console.WriteLine(
                $"  {session.Id}  {session.SessionType,-12}  {state,-28}  " +
                $"last seen {session.LastSeenAt:u}  {session.DeviceName ?? "(unnamed)"}");
        }

        return 0;
    }

    private async Task<int> LockUserAsync(string[] args, CancellationToken cancellationToken)
    {
        var email = RequirePositional(args, 2, "email");
        var actor = RequireOperator(args);
        var reason = RequireOption(args, "--reason");
        return await _service.LockUserAsync(email, actor, reason, cancellationToken)
            ? Success($"Locked {email} and revoked its active sessions.")
            : NotFound(email);
    }

    private async Task<int> UnlockUserAsync(string[] args, CancellationToken cancellationToken)
    {
        var email = RequirePositional(args, 2, "email");
        var actor = RequireOperator(args);
        var reason = RequireOption(args, "--reason");
        return await _service.UnlockUserAsync(email, actor, reason, cancellationToken)
            ? Success($"Unlocked {email}.")
            : NotFound(email);
    }

    private async Task<int> RevokeSessionsAsync(string[] args, CancellationToken cancellationToken)
    {
        var email = RequirePositional(args, 2, "email");
        var actor = RequireOperator(args);
        var reason = RequireOption(args, "--reason");
        var count = await _service.RevokeSessionsAsync(email, actor, reason, cancellationToken);
        return count.HasValue
            ? Success($"Revoked {count.Value} active session(s) for {email}.")
            : NotFound(email);
    }

    private async Task<int> DeleteUserAsync(string[] args, CancellationToken cancellationToken)
    {
        var email = RequirePositional(args, 2, "email");
        var actor = RequireOperator(args);
        var reason = RequireOption(args, "--reason");
        var confirmationEmail = RequireOption(args, "--confirm");
        var result = await _service.DeleteUserAsync(
            email,
            confirmationEmail,
            actor,
            reason,
            cancellationToken);

        if (result is null)
        {
            return NotFound(email);
        }

        Console.WriteLine($"Deleted account {result.Email}.");
        Console.WriteLine($"Boards deleted: {result.DeletedBoardCount}");
        Console.WriteLine($"Sessions deleted: {result.DeletedSessionCount}");
        Console.WriteLine($"Shares deleted: {result.DeletedShareCount}");
        Console.WriteLine($"Unused templates deleted: {result.DeletedTemplateCount}");
        Console.WriteLine($"Referenced templates preserved without an owner: {result.PreservedTemplateCount}");
        return 0;
    }

    private async Task<int> SendPasswordResetAsync(string[] args, CancellationToken cancellationToken)
    {
        var email = RequirePositional(args, 2, "email");
        var actor = RequireOperator(args);
        var reason = RequireOption(args, "--reason");
        await _authService.SendPasswordResetForOperatorAsync(
            email,
            actor,
            reason,
            cancellationToken);
        return Success($"Sent the standard password reset link to {email}.");
    }

    private static string RequireOperator(string[] args)
    {
        var actor = GetOption(args, "--actor") ??
            Environment.GetEnvironmentVariable("DUMPTETHER_OPERATOR_NAME");

        if (string.IsNullOrWhiteSpace(actor))
        {
            throw new ArgumentException(
                "A named operator is required. Pass --actor or set DUMPTETHER_OPERATOR_NAME.");
        }

        return actor.Trim();
    }

    private static string RequireOption(string[] args, string name) =>
        GetOption(args, name) ??
        throw new ArgumentException($"Missing required option {name}.");

    private static string? GetOption(string[] args, string name)
    {
        var index = Array.FindIndex(args, value =>
            string.Equals(value, name, StringComparison.OrdinalIgnoreCase));
        return index >= 0 && index + 1 < args.Length
            ? args[index + 1]
            : null;
    }

    private static string RequirePositional(string[] args, int index, string name) =>
        args.ElementAtOrDefault(index) ??
        throw new ArgumentException($"Missing required {name}.");

    private static bool IsHelp(string value) => value is "help" or "-h" or "--help";

    private static string YesNo(bool value) => value ? "yes" : "no";

    private static string FormatDate(DateTimeOffset? value) => value?.ToString("u") ?? "never";

    private static int Success(string message)
    {
        Console.WriteLine(message);
        return 0;
    }

    private static int NotFound(string email)
    {
        Console.Error.WriteLine($"No user found for {email}.");
        return 4;
    }

    private static int UnknownCommand()
    {
        Console.Error.WriteLine("Unknown command.");
        ShowHelp();
        return 2;
    }

    internal static void ShowHelp()
    {
        Console.WriteLine("DumpTether server administration");
        Console.WriteLine();
        Console.WriteLine("Read-only commands:");
        Console.WriteLine("  stats");
        Console.WriteLine("  report   (JSON v1, statistics and up to 500 user summaries)");
        Console.WriteLine("  users list [--search text] [--limit 100]");
        Console.WriteLine("  users show <email>");
        Console.WriteLine("  action (operator JSON on stdin)");
        Console.WriteLine();
        Console.WriteLine("Mutating commands require --actor and --reason:");
        Console.WriteLine("  users lock <email> --actor <name> --reason <text>");
        Console.WriteLine("  users unlock <email> --actor <name> --reason <text>");
        Console.WriteLine("  sessions revoke <email> --actor <name> --reason <text>");
        Console.WriteLine("  users delete <email> --confirm <email> --actor <name> --reason <text>");
        Console.WriteLine("  users send-password-reset <email> --actor <name> --reason <text>");
        Console.WriteLine();
        Console.WriteLine("This tool is intended for SSH-only server operation. It never prints password or token hashes.");
    }
}
