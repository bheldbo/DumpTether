using System.Net.Http.Json;
using DumpTether.App.Sync;
using DumpTether.App.Tasks;
using DumpTether.Domain;
using Xunit;

namespace DumpTether.Api.Tests;

public sealed partial class SyncApiTests
{
    [Fact]
    public async Task HttpClient_RealDesktopAndHostedApisRoundTripLinkedNotes()
    {
        using var hosted = new DumpTetherApiFactory(requireAuthentication: true);
        using var web = hosted.CreateClient();
        var registration = await web.PostAsJsonAsync("/api/auth/register", new
        {
            email = "cloud@example.test",
            password = "correct horse battery staple",
            displayName = "Cloud"
        });
        registration.EnsureSuccessStatusCode();
        var bridge = new DumpTether.Api.HttpCloudSyncClient(web);
        using var desktop = new DumpTetherApiFactory(requireAuthentication: true,
            environmentName: "Desktop", cloudSyncClient: bridge);
        using var client = desktop.CreateClient();
        await LoginDesktopAsync(client);
        await ConnectCloudAccountAsync(client);
        var roots = await client.GetFromJsonAsync<List<SyncRootResponse>>("/api/sync/workspace-roots");
        var root = Assert.Single(roots!);
        client.DefaultRequestHeaders.Add("X-DumpTether-Workspace-Id", root.LocalWorkspaceId.ToString());
        var task = await CreateTaskItemAsync(client, "Cross-device");
        async Task Sync()
        {
            var response = await client.PostAsJsonAsync($"/api/sync/workspaces/{root.LocalWorkspaceId}/run",
                new SyncWorkspaceWithCloudRequest());
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
            var result = (await response.Content.ReadFromJsonAsync<SyncWorkspaceWithCloudResponse>())!;
            Assert.True(result.Conflicts == 0 && result.Failed == 0,
                string.Join(", ", result.Messages) + string.Join(", ", result.TaskStates.Select(s => s.LastError)));
        }
        await Sync();
        var id = Guid.NewGuid();
        var path = $"/api/tasks/{task.Id}/timeline";
        (await client.PostAsJsonAsync(path, new AddTaskTimelineEntryRequest("First", ClientGeneratedId: id,
            IsChecked: false))).EnsureSuccessStatusCode();
        await Sync();
        (await client.PatchAsJsonAsync($"{path}/{id}", new UpdateTaskTimelineEntryRequest("Second", IsChecked: true)))
            .EnsureSuccessStatusCode();
        await Sync();
        var session = await bridge.LoginAsync("https://cloud.example",
            new CloudSyncLoginRequest("cloud@example.test", "correct horse battery staple", "Second device"), default);
        var connection = new CloudSyncConnection("https://cloud.example", session.SessionToken);
        var remote = Assert.Single(await bridge.ListTasksAsync(connection, root.RemoteWorkspaceId!.Value, default));
        var entry = Assert.Single(remote.TimelineEntries!);
        Assert.True(entry.IsChecked);
        Assert.Equal("Second", entry.Details);
        await bridge.WriteNoteAsync(connection, remote.WorkspaceId, task.Id,
            new CloudSyncTimelineEntryRequest(id, null), entry.UpdatedAt, true, default);
        await Sync();
        var detail = await client.GetFromJsonAsync<TaskItemDetailResponse>($"/api/tasks/{task.Id}");
        Assert.Contains(id, detail!.DeletedNoteIds!);
    }

    [Fact]
    public async Task LinkedNotes_IndependentAddsEditsChecksAndDeletesConvergeAcrossRetries()
    {
        var cloud = new FakeCloudSyncClient();
        var board = cloud.AddWorkspace("Notebook");
        using var factory = new DumpTetherApiFactory(
            requireAuthentication: true, environmentName: "Desktop", cloudSyncClient: cloud);
        using var client = factory.CreateClient();
        var local = (await LoginDesktopAsync(client)).Workspaces.Single().Id;
        var task = await CreateTaskItemAsync(client, "Linked notes");
        var url = $"/api/tasks/{task.Id}/timeline";
        var first = Guid.NewGuid();
        var second = Guid.NewGuid();
        async Task Sync()
        {
            var response = await client.PostAsJsonAsync($"/api/sync/workspaces/{local}/run",
                new SyncWorkspaceWithCloudRequest("https://cloud.example", "token", board.Id));
            response.EnsureSuccessStatusCode();
            var result = (await response.Content.ReadFromJsonAsync<SyncWorkspaceWithCloudResponse>())!;
            Assert.True(result.Conflicts == 0 && result.Failed == 0,
                string.Join(", ", result.Messages) + string.Join(", ", result.TaskStates.Select(s => s.LastError)));
        }
        CloudSyncTaskResponse Remote() => Assert.Single(cloud.TasksByWorkspace[board.Id]);
        async Task<TaskTimelineEntryResponse[]> Notes() =>
            (await client.GetFromJsonAsync<TaskItemDetailResponse>($"/api/tasks/{task.Id}"))!
                .TimelineEntries.Where(e => e.Kind == "NoteAdded").ToArray();

        await Sync();
        (await client.PostAsJsonAsync(url, new AddTaskTimelineEntryRequest(
            "Local", ClientGeneratedId: first, IsChecked: false))).EnsureSuccessStatusCode();
        var now = DateTimeOffset.UtcNow;
        cloud.ReplaceTask(board.Id, Remote() with
        {
            TimelineEntries = [new(second, "Remote", now, IsChecked: true, UpdatedAt: now)],
            LastTouchedAt = now
        });
        await Sync();
        await Sync();
        Assert.Equal(2, (await Notes()).Length);
        Assert.Equal(2, Remote().TimelineEntries!.Count);

        (await client.PatchAsJsonAsync($"{url}/{first}",
            new UpdateTaskTimelineEntryRequest("Local edit", IsChecked: true))).EnsureSuccessStatusCode();
        cloud.ReplaceTask(board.Id, Remote() with
        {
            TimelineEntries = Remote().TimelineEntries!.Select(e => e.Id == second
                ? e with { Details = "Remote edit", IsChecked = false, UpdatedAt = DateTimeOffset.UtcNow } : e).ToList(),
            LastTouchedAt = DateTimeOffset.UtcNow
        });
        await Sync();
        var pulled = Assert.Single(await Notes(), e => e.Id == second);
        Assert.Equal("Remote edit", pulled.Details);
        Assert.False(pulled.IsChecked);
        var pushed = Assert.Single(Remote().TimelineEntries!, e => e.Id == first);
        Assert.Equal("Local edit", pushed.Details);
        Assert.True(pushed.IsChecked);

        (await client.DeleteAsync($"{url}/{first}")).EnsureSuccessStatusCode();
        cloud.ReplaceTask(board.Id, Remote() with
        {
            TimelineEntries = [pushed],
            DeletedNoteIds = [second],
            LastTouchedAt = DateTimeOffset.UtcNow
        });
        await Sync();
        await Sync();
        Assert.Empty(await Notes());
        Assert.Empty(Remote().TimelineEntries!);
        Assert.Equal(2, Remote().DeletedNoteIds!.Count);
    }
}
