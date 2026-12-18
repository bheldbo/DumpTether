using System.Net;
using System.Net.Http.Json;
using DumpTether.App.Sync;
using DumpTether.App.Tasks;
using DumpTether.App.Workspaces;
using Xunit;

namespace DumpTether.Api.Tests;

public sealed partial class SyncApiTests
{
    [Fact]
    public async Task PermanentDeletion_WaitsForFirstSyncAndRechecksLink()
    {
        var cloud = new FakeCloudSyncClient { PauseNextTaskCreate = true };
        using var factory = new DumpTetherApiFactory(
            requireAuthentication: true, environmentName: "Desktop", cloudSyncClient: cloud);
        using var client = factory.CreateClient();
        var workspaceId = (await LoginDesktopAsync(client)).Workspaces.Single().Id;
        var parent = await CreateTaskItemAsync(client, "Parent");
        var created = await client.PostAsJsonAsync($"/api/tasks/{parent.Id}/subtasks",
            new CreateTaskItemRequest("Child"));
        created.EnsureSuccessStatusCode();
        var child = (await created.Content.ReadFromJsonAsync<TaskItemDetailResponse>())!;
        var sync = client.PostAsJsonAsync($"/api/sync/workspaces/{workspaceId}/run",
            new SyncWorkspaceWithCloudRequest("https://cloud.example", "cloud-token"));
        await cloud.WaitForPausedTaskCreateAsync();
        var deletion = client.DeleteAsync($"/api/tasks/{parent.Id}/subtasks/{child.Id}");
        try
        {
            Assert.NotSame(deletion, await Task.WhenAny(deletion, Task.Delay(100)));
        }
        finally
        {
            cloud.ResumeTaskCreate();
        }

        (await sync).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await deletion).StatusCode);
        (await client.GetAsync($"/api/tasks/{child.Id}")).EnsureSuccessStatusCode();
        Assert.Contains(cloud.TasksByWorkspace.Values.SelectMany(tasks => tasks), task => task.Id == child.Id);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task PermanentDeletion_RequiresAnUnlinkedBoard_EvenWithoutCloudSession(bool linked)
    {
        using var factory = new DumpTetherApiFactory(
            requireAuthentication: true, environmentName: "Desktop");
        using var client = factory.CreateClient();
        await LoginDesktopAsync(client);
        var createBoard = await client.PostAsJsonAsync("/api/workspaces", new { name = "Deletion checks" });
        createBoard.EnsureSuccessStatusCode();
        var board = (await createBoard.Content.ReadFromJsonAsync<WorkspaceResponse>())!;
        client.DefaultRequestHeaders.Add("X-DumpTether-Workspace-Id", board.Id.ToString());
        var root = await client.PostAsJsonAsync("/api/sync/workspace-roots",
            new EnsureWorkspaceSyncRootRequest(board.Id, "desktop"));
        root.EnsureSuccessStatusCode();

        var parent = await CreateAsync("/api/tasks", "Parent");
        var child = await CreateAsync($"/api/tasks/{parent.Id}/subtasks", "Child");
        var archived = await CreateAsync("/api/tasks", "Archived");
        (await client.PostAsync($"/api/tasks/{archived.Id}/archive", null)).EnsureSuccessStatusCode();
        if (linked)
        {
            var link = await client.PostAsJsonAsync("/api/sync/workspace-roots/link",
                new LinkWorkspaceSyncRootRequest(board.Id, Guid.NewGuid(), Guid.NewGuid(), "desktop"));
            link.EnsureSuccessStatusCode();
        }

        var before = await client.GetFromJsonAsync<TaskItemDetailResponse>($"/api/tasks/{parent.Id}");
        for (var attempt = 0; attempt < (linked ? 2 : 1); attempt++)
        {
            var deleteChild = await client.DeleteAsync($"/api/tasks/{parent.Id}/subtasks/{child.Id}");
            var deleteArchive = await client.PostAsJsonAsync("/api/tasks/permanent-delete",
                new { taskItemIds = new[] { archived.Id } });
            var deleteBoard = await client.DeleteAsync($"/api/workspaces/{board.Id}");
            foreach (var response in new[] { deleteChild, deleteArchive, deleteBoard })
            {
                if (linked)
                {
                    Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
                    Assert.Contains("linked desktop boards", await response.Content.ReadAsStringAsync());
                }
                else
                {
                    response.EnsureSuccessStatusCode();
                }
            }
        }

        if (linked)
        {
            var after = await client.GetFromJsonAsync<TaskItemDetailResponse>($"/api/tasks/{parent.Id}");
            Assert.Equal(before!.TimelineEntries.Select(e => e.Id), after!.TimelineEntries.Select(e => e.Id));
            Assert.Equal(1, after.SubtaskCount);
            (await client.GetAsync($"/api/tasks/{child.Id}")).EnsureSuccessStatusCode();
            (await client.GetAsync($"/api/tasks/{archived.Id}")).EnsureSuccessStatusCode();
        }

        async Task<TaskItemDetailResponse> CreateAsync(string url, string title)
        {
            var response = await client.PostAsJsonAsync(url, new CreateTaskItemRequest(title));
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<TaskItemDetailResponse>())!;
        }
    }
}
