using System.Net;
using System.Net.Http.Json;
using DumpTether.App.Sync;
using DumpTether.App.Tasks;
using DumpTether.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace DumpTether.Api.Tests;

public sealed class TaskHeaderSyncGuardTests
{
    [Fact]
    public async Task DesktopCloudLogin_RequiresGuardedHeaderWritesOnExistingRoute()
    {
        using var factory = new DumpTetherApiFactory(requireAuthentication: true);
        using var client = factory.CreateClient();
        const string email = "desktop-header@example.com";
        const string password = "correct horse battery";
        (await client.PostAsJsonAsync("/api/auth/register", new { email, password, displayName = "Desktop" }))
            .EnsureSuccessStatusCode();
        var adapter = new HttpCloudSyncClient(client);
        var address = client.BaseAddress!.AbsoluteUri;
        var login = await adapter.LoginAsync(address, new(email, password), default);
        var connection = new CloudSyncConnection(address, login.SessionToken);
        var board = await adapter.CreateWorkspaceAsync(connection, new("Desktop", null), default);
        var task = await adapter.CreateTaskAsync(connection, board.Id,
            new(Guid.NewGuid(), "Original", null, null, null, null, null), default);
        using var oldRequest = new HttpRequestMessage(HttpMethod.Patch, $"/api/tasks/{task.Id}")
        {
            Content = JsonContent.Create(new { title = "Unguarded" })
        };
        oldRequest.Headers.Authorization = new("Bearer", login.SessionToken);
        oldRequest.Headers.Add("X-DumpTether-Workspace-Id", board.Id.ToString());
        using var response = await client.SendAsync(oldRequest);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("Update DumpTether Desktop", await response.Content.ReadAsStringAsync());
        var saved = await adapter.UpdateTaskAsync(connection, board.Id, task.Id,
            new("Guarded", task.TaskTemplateId, null, null, null, null,
                ExpectedLastTouchedAt: task.LastTouchedAt), default);
        Assert.Equal("Guarded", saved.Title);
    }

    [Fact]
    public async Task HttpAdapter_ClearsEveryOptionalFieldAndRejectsStaleReplay()
    {
        using var factory = new DumpTetherApiFactory();
        using var client = factory.CreateClient();
        var (adapter, connection, original) = await SeedAsync(client);
        var request = new CloudSyncUpdateTaskRequest(
            "After", original.TaskTemplateId, null, null, null, null,
            ExpectedLastTouchedAt: original.LastTouchedAt);
        var cleared = await adapter.UpdateTaskAsync(connection, original.WorkspaceId, original.Id, request, default);
        Assert.Equal("After", cleared.Title);
        Assert.Null(cleared.Status);
        Assert.Null(cleared.Color);
        Assert.Null(cleared.Category);
        Assert.Null(cleared.Description);
        Assert.Null(cleared.FollowUpAt);

        await Assert.ThrowsAsync<TaskHeaderConflictException>(() =>
            adapter.UpdateTaskAsync(connection, original.WorkspaceId, original.Id, request, default));
        var replay = await adapter.UpdateTaskAsync(connection, original.WorkspaceId, original.Id,
            request with { ExpectedLastTouchedAt = cleared.LastTouchedAt }, default);
        Assert.Equal(cleared.LastTouchedAt, replay.LastTouchedAt);
    }

    [Fact]
    public async Task ConcurrentWebEditSurvivesStalePatchAndRetriedCreation()
    {
        using var factory = new DumpTetherApiFactory();
        using var client = factory.CreateClient();
        var (adapter, connection, original) = await SeedAsync(client);
        var path = $"/api/tasks/{original.Id}";
        var ordinary = await client.PatchAsJsonAsync(path, new { description = "New web edit", status = "Changed" });
        ordinary.EnsureSuccessStatusCode();
        var unguarded = await client.PatchAsJsonAsync($"{path}/sync", new { title = "Unguarded" });
        Assert.Equal(HttpStatusCode.BadRequest, unguarded.StatusCode);

        await Assert.ThrowsAsync<TaskHeaderConflictException>(() =>
            adapter.UpdateTaskAsync(connection, original.WorkspaceId, original.Id,
                new CloudSyncUpdateTaskRequest("Offline", null, null, null, null, null,
                    ExpectedLastTouchedAt: original.LastTouchedAt), default));
        var retry = await adapter.CreateTaskAsync(connection, original.WorkspaceId,
            new CloudSyncCreateTaskRequest(original.Id, "Initial", null, "Old", null, null, null), default);
        Assert.Equal("Changed", retry.Status);
        Assert.Equal("New web edit", retry.Description);
        Assert.Equal(original.Title, retry.Title);
        Assert.Equal(original.Category, retry.Category);
        Assert.Equal(original.Color, retry.Color);
    }

    [Fact]
    public async Task StaleTrackedTaskCannotOverwriteCommittedChange()
    {
        using var factory = new DumpTetherApiFactory();
        using var client = factory.CreateClient();
        var (_, _, original) = await SeedAsync(client);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
        var stale = await db.TaskItems.Include("_timelineEntries").SingleAsync(t => t.Id == original.Id);
        stale.Rename("Stale", stale.LastTouchedAt.AddSeconds(1));
        var path = $"/api/tasks/{original.Id}";
        (await client.PatchAsJsonAsync(path, new { title = "Committed" })).EnsureSuccessStatusCode();
        await Assert.ThrowsAsync<TaskHeaderConflictException>(() => db.SaveChangesAsync());
        var current = await client.GetFromJsonAsync<TaskItemDetailResponse>(path);
        Assert.Equal("Committed", current!.Title);
    }

    private static async Task<(HttpCloudSyncClient, CloudSyncConnection, CloudSyncTaskResponse)> SeedAsync(HttpClient client)
    {
        var seed = await client.PostAsJsonAsync("/api/tasks", new CreateTaskItemRequest("Workspace seed"));
        seed.EnsureSuccessStatusCode();
        var workspace = (await seed.Content.ReadFromJsonAsync<TaskItemDetailResponse>())!.WorkspaceId;
        var adapter = new HttpCloudSyncClient(client);
        var connection = new CloudSyncConnection(client.BaseAddress!.AbsoluteUri, "test");
        var original = await adapter.CreateTaskAsync(connection, workspace,
            new CloudSyncCreateTaskRequest(Guid.NewGuid(), "Initial", null, "Old", "Work", "#123456",
                DateTimeOffset.UtcNow.AddDays(1), Description: "Description"), default);
        Assert.Equal("Old", original.Status);
        Assert.Equal("Work", original.Category);
        Assert.Equal("#123456", original.Color);
        Assert.NotNull(original.FollowUpAt);
        return (adapter, connection, original);
    }
}
