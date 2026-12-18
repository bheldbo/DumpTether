using DumpTether.App;
using DumpTether.App.Administration;
using DumpTether.Data;
using DumpTether.Domain;
using System.Diagnostics;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace DumpTether.Admin.Tests;

public sealed class AdministrationServiceTests
{
    [Fact]
    public async Task Cli_ResolvesOperatorServicesAndReturnsOnlyReportMetadata()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        await environment.SeedUserAsync("reader@example.com", "Private name", addSession: true);

        var stats = await environment.RunCliAsync("stats");
        Assert.Contains("Registered users: 1", stats);
        Assert.Contains("reader@example.com", await environment.RunCliAsync("users", "list"));
        var output = await environment.RunCliAsync("report");
        using var document = JsonDocument.Parse(output);
        var root = document.RootElement;
        Assert.Equal(1, root.GetProperty("version").GetInt32());
        var counts = root.GetProperty("stats");
        Assert.Equal(1, counts.GetProperty("registeredUserCount").GetInt32());
        Assert.Equal(1, counts.GetProperty("activeSessionCount").GetInt32());
        Assert.Equal(1, counts.GetProperty("boardCount").GetInt32());
        Assert.Equal(0, counts.GetProperty("archivedTaskCount").GetInt32());
        Assert.True(counts.GetProperty("generatedAt").TryGetDateTimeOffset(out _));
        var user = Assert.Single(root.GetProperty("users").EnumerateArray());
        Assert.Equal(new[] { "activeSessionCount", "confirmed", "createdAt", "email",
            "hasPassword", "id", "isActive", "lastCountry", "lastDevice", "lastLoginAt", "lastSeenAt",
            "lastSessionType", "ownedBoardCount" },
            user.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal));
        Assert.Equal("reader@example.com", user.GetProperty("email").GetString());
        Assert.True(user.GetProperty("isActive").GetBoolean());
        Assert.True(user.GetProperty("hasPassword").GetBoolean());
        Assert.Equal("DK", user.GetProperty("lastCountry").GetString());
        Assert.Equal("Browser", user.GetProperty("lastSessionType").GetString());
        Assert.True(user.GetProperty("lastSeenAt").TryGetDateTimeOffset(out _));
        Assert.True(user.GetProperty("id").TryGetGuid(out _));
        Assert.DoesNotContain("Private name", output);
        Assert.DoesNotContain("hash", output);
    }

    [Fact]
    public async Task Cli_ActionsRequireMatchingIdentityAndAuditRevocation()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        var user = await environment.SeedUserAsync("reader@example.com", "Reader", addSession: true);
        var db = environment.ServiceScope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
        string Input(string action, Guid userId) => JsonSerializer.Serialize(new
        {
            action, userId, email = user.Email, actor = "operator", reason = "Requested by user"
        });

        Assert.Contains("account-unavailable", await environment.RunActionAsync(
            Input("revoke-sessions", Guid.NewGuid()), false));
        Assert.Contains("invalid-request", await environment.RunActionAsync(
            Input("users delete", user.Id), false));
        Assert.Contains("delivery-failed", await environment.RunActionAsync(
            Input("send-password-reset", user.Id), false));
        Assert.Empty(await db.PasswordResetTokens.ToListAsync());
        Assert.Empty(await db.OperatorAuditEvents.ToListAsync());
        var output = await environment.RunActionAsync(Input("revoke-sessions", user.Id), true);
        Assert.DoesNotContain(user.Email, output);
        using var result = JsonDocument.Parse(output);
        Assert.Equal("sessions-revoked", result.RootElement.GetProperty("code").GetString());
        Assert.Equal(1, result.RootElement.GetProperty("revokedCount").GetInt32());
        var audit = await db.OperatorAuditEvents.SingleAsync();
        Assert.Equal(user.Id, audit.TargetUserId);
        Assert.Equal("operator", audit.Actor);
        Assert.Equal("Requested by user", audit.Reason);
        Assert.NotNull((await db.UserSessions.SingleAsync()).RevokedAt);
    }

    [Fact]
    public async Task Reports_ExcludeTheOverviewAndInheritTheParentArchiveState()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        var user = await environment.SeedUserAsync("reader@example.com", "Reader");
        var db = environment.ServiceScope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
        var board = await db.Workspaces.SingleAsync();
        var now = DateTimeOffset.UtcNow;
        var overview = Workspace.Create("All tasks", now);
        overview.AddMembership(user.Id, WorkspaceMembershipRole.Owner, now);
        db.Workspaces.Add(overview);
        var parent = TaskItem.Create(board.Id, null, "Parent", now);
        var child = TaskItem.Create(board.Id, null, "Child", now);
        child.MakeSubtaskOf(parent, now);
        parent.Archive(now);
        db.TaskItems.AddRange(parent, child, TaskItem.Create(board.Id, null, "Active", now));
        await db.SaveChangesAsync();

        var stats = await environment.Service.GetStatisticsAsync(CancellationToken.None);
        Assert.Equal(1, stats.BoardCount);
        Assert.Equal(1, stats.ActiveTaskCount);
        Assert.Equal(2, stats.ArchivedTaskCount);
        var summary = Assert.Single(await environment.Service.ListUsersAsync(null, 500, CancellationToken.None));
        Assert.Equal(1, summary.OwnedBoardCount);
    }

    [Fact]
    public async Task Statistics_ReturnsAccountSessionBoardAndTaskCounts()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        await environment.SeedUserAsync("alice@example.com", "Alice", addSession: true);
        await environment.SeedUserAsync("bob@example.com", "Bob");

        var statistics = await environment.Service.GetStatisticsAsync(CancellationToken.None);

        Assert.Equal(2, statistics.RegisteredUserCount);
        Assert.Equal(2, statistics.ActiveUserCount);
        Assert.Equal(1, statistics.ActiveSessionCount);
        Assert.Equal(1, statistics.RecentlySeenSessionCount);
        Assert.Equal(2, statistics.BoardCount);
        Assert.Equal(0, statistics.ActiveTaskCount);
        Assert.Equal(0, statistics.ArchivedTaskCount);
    }

    [Fact]
    public async Task ListUsers_ReturnsOperationalMetadataWithoutSecrets()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        await environment.SeedUserAsync("alice@example.com", "Alice");

        var users = await environment.Service.ListUsersAsync(null, 100, CancellationToken.None);

        var user = Assert.Single(users);
        Assert.Equal("alice@example.com", user.Email);
        Assert.Equal("Alice", user.DisplayName);
        Assert.True(user.IsActive);
        Assert.Equal(1, user.OwnedBoardCount);
    }

    [Fact]
    public async Task LockUser_RevokesSessionsAndWritesAuditEvent()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        var user = await environment.SeedUserAsync(
            "locked@example.com",
            "Locked User",
            addSession: true,
            addExpiredSession: true);

        var locked = await environment.Service.LockUserAsync(
            user.Email,
            "test-operator",
            "Account owner requested a temporary lock.",
            CancellationToken.None);

        Assert.True(locked);
        await using var verificationScope = environment.Services.CreateAsyncScope();
        var db = verificationScope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
        var storedUser = await db.AppUsers.SingleAsync(candidate => candidate.Id == user.Id);
        var storedSessions = await db.UserSessions
            .Where(candidate => candidate.UserId == user.Id)
            .ToListAsync();
        var sessions = storedSessions
            .OrderBy(candidate => candidate.ExpiresAt)
            .ToList();
        var auditEvent = await db.OperatorAuditEvents.SingleAsync();
        Assert.False(storedUser.IsActive);
        Assert.Null(sessions[0].RevokedAt);
        Assert.NotNull(sessions[1].RevokedAt);
        Assert.Equal("user.lock", auditEvent.Action);
        Assert.Equal("test-operator", auditEvent.Actor);
    }

    [Fact]
    public async Task DeleteUser_RejectsMismatchedConfirmationEmail()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        await environment.SeedUserAsync("delete@example.com", "Delete User");

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            environment.Service.DeleteUserAsync(
                "delete@example.com",
                "someone-else@example.com",
                "test-operator",
                "Test deletion.",
                CancellationToken.None));
    }

    [Fact]
    public async Task DeleteUser_PurgesOwnedBoardAndPreservesReferencedTemplate()
    {
        await using var environment = await TestEnvironment.CreateAsync();
        var target = await environment.SeedUserAsync("delete@example.com", "Delete User", addSession: true);
        var survivor = await environment.SeedUserAsync("survivor@example.com", "Survivor");

        Guid targetWorkspaceId;
        Guid survivorTaskId;
        Guid templateId;
        await using (var seedScope = environment.Services.CreateAsyncScope())
        {
            var db = seedScope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
            targetWorkspaceId = await db.WorkspaceMemberships
                .Where(membership =>
                    membership.UserId == target.Id &&
                    membership.Role == WorkspaceMembershipRole.Owner)
                .Select(membership => membership.WorkspaceId)
                .SingleAsync();
            var survivorWorkspaceId = await db.WorkspaceMemberships
                .Where(membership =>
                    membership.UserId == survivor.Id &&
                    membership.Role == WorkspaceMembershipRole.Owner)
                .Select(membership => membership.WorkspaceId)
                .SingleAsync();
            var survivorProjectId = await db.Projects
                .Where(project => project.WorkspaceId == survivorWorkspaceId)
                .Select(project => project.Id)
                .SingleAsync();

            var template = TaskTemplate.Create(target.Id, "Shared shape", DateTimeOffset.UtcNow);
            var taskItem = TaskItem.Create(
                survivorWorkspaceId,
                survivorProjectId,
                "Keep this task",
                DateTimeOffset.UtcNow,
                template.Id);
            await db.TaskTemplates.AddAsync(template);
            await db.TaskItems.AddAsync(taskItem);
            await db.SaveChangesAsync();
            templateId = template.Id;
            survivorTaskId = taskItem.Id;
        }

        var result = await environment.Service.DeleteUserAsync(
            target.Email,
            target.Email,
            "test-operator",
            "Remove test account and its owned data.",
            CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal(1, result.DeletedBoardCount);
        Assert.Equal(1, result.PreservedTemplateCount);

        await using var verificationScope = environment.Services.CreateAsyncScope();
        var verificationDb = verificationScope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
        Assert.False(await verificationDb.AppUsers.AnyAsync(user => user.Id == target.Id));
        Assert.False(await verificationDb.Workspaces.AnyAsync(workspace => workspace.Id == targetWorkspaceId));
        Assert.True(await verificationDb.TaskItems.AnyAsync(taskItem => taskItem.Id == survivorTaskId));
        var preservedTemplate = await verificationDb.TaskTemplates.SingleAsync(template => template.Id == templateId);
        Assert.Null(preservedTemplate.OwnerUserId);
        Assert.Equal("user.delete", (await verificationDb.OperatorAuditEvents.SingleAsync()).Action);
    }

    private sealed class TestEnvironment : IAsyncDisposable
    {
        private readonly string _databasePath;

        private TestEnvironment(string databasePath, ServiceProvider services, IServiceScope serviceScope)
        {
            _databasePath = databasePath;
            Services = services;
            ServiceScope = serviceScope;
            Service = serviceScope.ServiceProvider.GetRequiredService<IAdministrationService>();
        }

        public ServiceProvider Services { get; }

        public IServiceScope ServiceScope { get; }

        public IAdministrationService Service { get; }

        public Task<string> RunCliAsync(params string[] args) => RunProcessAsync(args, null, true);

        public Task<string> RunActionAsync(string input, bool success) => RunProcessAsync(["action"], input, success);

        private async Task<string> RunProcessAsync(string[] args, string? input, bool success)
        {
            var start = new ProcessStartInfo("dotnet")
            {
                WorkingDirectory = AppContext.BaseDirectory,
                UseShellExecute = false,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };
            start.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "DumpTether.Admin.dll"));
            foreach (var arg in args)
            {
                start.ArgumentList.Add(arg);
            }
            start.Environment["ASPNETCORE_ENVIRONMENT"] = "Testing";
            start.Environment["Database__Provider"] = "Sqlite";
            start.Environment["Database__Sqlite__Path"] = _databasePath;
            start.Environment["Email__Provider"] = "None";
            start.Environment["PasswordRecovery__Enabled"] = "true";
            using var child = Process.Start(start)!;
            await child.StandardInput.WriteAsync(input);
            child.StandardInput.Close();
            var stdout = child.StandardOutput.ReadToEndAsync();
            var stderr = child.StandardError.ReadToEndAsync();
            await child.WaitForExitAsync();
            Assert.True((child.ExitCode == 0) == success, await stderr + await stdout);
            return await stdout;
        }

        public static async Task<TestEnvironment> CreateAsync()
        {
            var databasePath = Path.Combine(
                Path.GetTempPath(),
                $"dumptether-admin-tests-{Guid.NewGuid():N}.db");
            var configuration = new ConfigurationBuilder()
                .AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Database:Provider"] = "Sqlite",
                    ["Database:Sqlite:Path"] = databasePath
                })
                .Build();
            var services = new ServiceCollection()
                .AddDumpTetherApplication()
                .AddDumpTetherData(configuration)
                .BuildServiceProvider(validateScopes: true);

            await using (var migrationScope = services.CreateAsyncScope())
            {
                var db = migrationScope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
                await db.Database.EnsureCreatedAsync();
            }

            return new TestEnvironment(databasePath, services, services.CreateScope());
        }

        public async Task<AppUser> SeedUserAsync(
            string email,
            string displayName,
            bool addSession = false,
            bool addExpiredSession = false)
        {
            await using var scope = Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
            var now = DateTimeOffset.UtcNow;
            var user = AppUser.Create(email, displayName, "test-password-hash", now);
            var workspace = Workspace.Create($"{displayName} board", now);
            var project = Project.Create(workspace.Id, "General", now);

            await db.AppUsers.AddAsync(user);
            await db.Workspaces.AddAsync(workspace);
            await db.WorkspaceMemberships.AddAsync(
                WorkspaceMembership.Create(
                    workspace.Id,
                    user.Id,
                    WorkspaceMembershipRole.Owner,
                    now));
            await db.Projects.AddAsync(project);

            if (addSession)
            {
                await db.UserSessions.AddAsync(
                    UserSession.Create(
                        user.Id,
                        $"session-hash-{Guid.NewGuid():N}",
                        now,
                        now.AddDays(30), signInCountry: "dk"));
            }

            if (addExpiredSession)
            {
                await db.UserSessions.AddAsync(
                    UserSession.Create(
                        user.Id,
                        $"expired-session-hash-{Guid.NewGuid():N}",
                        now.AddDays(-2),
                        now.AddDays(-1)));
            }

            await db.SaveChangesAsync();
            return user;
        }

        public async ValueTask DisposeAsync()
        {
            ServiceScope.Dispose();
            await Services.DisposeAsync();
            SqliteConnection.ClearAllPools();

            if (File.Exists(_databasePath))
            {
                File.Delete(_databasePath);
            }
        }
    }
}
