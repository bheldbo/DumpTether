using System.Net;
using System.Net.Http.Json;
using DumpTether.App.Tasks;
using DumpTether.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace DumpTether.Api.Tests;

public sealed class NoteSyncGuardTests
{
    [Fact]
    public async Task Sync_PreservesNewerEditsAndReturnsOnlyDeletedIds()
    {
        using var factory = new DumpTetherApiFactory();
        using var client = factory.CreateClient();
        var (url, entry) = await SeedAsync(client);
        var endpoint = $"{url}/timeline/{entry.Id}/sync";
        var update = new SyncNoteRequest(entry.UpdatedAt, "New content", true, false);
        var result = await client.PatchAsJsonAsync(endpoint, update);
        result.EnsureSuccessStatusCode();
        var edited = (await result.Content.ReadFromJsonAsync<TaskItemDetailResponse>())!;
        var current = Assert.Single(edited.TimelineEntries, e => e.Id == entry.Id);
        Assert.True(current.IsChecked);
        Assert.Equal("New content", current.Details);
        Assert.Empty(edited.DeletedNoteIds!);

        var delete = new SyncNoteRequest(entry.UpdatedAt, null, null, true);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PatchAsJsonAsync(endpoint, delete)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PatchAsJsonAsync(endpoint, update)).StatusCode);

        var deleted = await client.PatchAsJsonAsync(endpoint, delete with { ExpectedUpdatedAt = current.UpdatedAt });
        deleted.EnsureSuccessStatusCode();
        Assert.DoesNotContain("New content", await deleted.Content.ReadAsStringAsync());
        var detail = (await client.GetFromJsonAsync<TaskItemDetailResponse>(url))!;
        Assert.Equal(entry.Id, Assert.Single(detail.DeletedNoteIds!));
        Assert.DoesNotContain(detail.TimelineEntries, e => e.Id == entry.Id);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PatchAsJsonAsync(endpoint, update)).StatusCode);
    }

    [Fact]
    public async Task Sync_RespectsArchiveBoundary()
    {
        using var factory = new DumpTetherApiFactory();
        using var client = factory.CreateClient();
        var (url, entry) = await SeedAsync(client);
        (await client.PostAsync($"{url}/archive", null)).EnsureSuccessStatusCode();
        var response = await client.PatchAsJsonAsync($"{url}/timeline/{entry.Id}/sync",
            new SyncNoteRequest(entry.UpdatedAt, null, null, true));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task ConcurrentDelete_CannotOverwriteAnInterveningEdit()
    {
        using var factory = new DumpTetherApiFactory();
        using var client = factory.CreateClient();
        var (url, entry) = await SeedAsync(client);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<DumpTetherDbContext>();
        var taskId = Guid.Parse(url.Split('/').Last());
        var task = await db.TaskItems.Include("_timelineEntries").SingleAsync(t => t.Id == taskId);
        task.DeleteNote(entry.Id, entry.UpdatedAt.AddMinutes(1));

        (await client.PatchAsJsonAsync($"{url}/timeline/{entry.Id}", new { note = "Other edit" }))
            .EnsureSuccessStatusCode();
        await Assert.ThrowsAsync<NoteConflictException>(() => db.SaveChangesAsync());
        var detail = (await client.GetFromJsonAsync<TaskItemDetailResponse>(url))!;
        Assert.Contains(detail.TimelineEntries, e => e.Id == entry.Id && e.Details == "Other edit");
    }

    private static async Task<(string Url, TaskTimelineEntryResponse Entry)> SeedAsync(HttpClient client)
    {
        var created = await client.PostAsJsonAsync("/api/tasks", new CreateTaskItemRequest("Sync"));
        created.EnsureSuccessStatusCode();
        var task = (await created.Content.ReadFromJsonAsync<TaskItemDetailResponse>())!;
        var url = $"/api/tasks/{task.Id}";
        var result = await client.PostAsJsonAsync($"{url}/timeline", new AddTaskTimelineEntryRequest("Initial", IsChecked: false));
        result.EnsureSuccessStatusCode();
        var detail = (await result.Content.ReadFromJsonAsync<TaskItemDetailResponse>())!;
        return (url, Assert.Single(detail.TimelineEntries, e => e.Kind == "NoteAdded"));
    }
}
