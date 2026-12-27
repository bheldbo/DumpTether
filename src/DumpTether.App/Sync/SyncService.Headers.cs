using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text.Json;
using DumpTether.App.Tasks;
using DumpTether.Domain;

namespace DumpTether.App.Sync;

internal sealed partial class SyncService
{
    // Keep local and remote projections separate because template field IDs can differ.
    // The existing version column holds three fixed-width digests, never task text.
    private static string Digest(object value) =>
        Convert.ToBase64String(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value)));

    private static TaskHeaderSnapshot Header(TaskItem item) => new(item.Title, item.Description,
        item.Status, item.Category, item.Color, item.FollowUpAt?.ToUniversalTime());

    private static TaskHeaderSnapshot Header(CloudSyncTaskResponse item) => new(item.Title, item.Description,
        item.Status, item.Category, item.Color, item.FollowUpAt?.ToUniversalTime());

    private static string LocalHeader(TaskItem item) => Digest(new
    {
        header = Header(item), item.TaskTemplateId, item.ParentTaskItemId,
        fields = item.FieldValues.OrderBy(v => v.FieldDefinitionId).Select(v => new { v.FieldDefinitionId, v.ValueJson })
    });

    private static string CloudHeader(CloudSyncTaskResponse item) => Digest(new
    {
        header = Header(item), item.TaskTemplateId, item.ParentTaskItemId,
        fields = (item.FieldValues ?? []).OrderBy(v => v.FieldDefinitionId).Select(v => new { v.FieldDefinitionId, v.ValueJson })
    });

    private static string LocalNotes(TaskItem item) => Digest(item.TimelineEntries
        .Where(e => e.Kind == TaskTimelineEntryKind.NoteAdded && e.DeletedAt == null)
        .OrderBy(e => e.Id).Select(e => new
        {
            e.Id, e.Details, e.IsChecked,
            fields = e.FieldValues.OrderBy(v => v.FieldDefinitionId).Select(v => new { v.FieldDefinitionId, v.ValueJson })
        }));

    private static string[]? Baseline(SyncMapping mapping) =>
        mapping.LastRemoteVersion?.Split(':') is ["h1", _, _, _] parts ? parts : null;

    private void Confirm(SyncMapping mapping, TaskItem item, CloudSyncTaskResponse remote)
    {
        var version = $"h1:{LocalHeader(item)}:{CloudHeader(remote)}:{LocalNotes(item)}";
        mapping.LinkRemote(remote.Id, version, _clock.UtcNow);
    }

    private static HeaderConflict Compare(TaskItem item, CloudSyncTaskResponse remote) =>
        new(item.Id, Digest(new { item.Id, item.WorkspaceId, header = LocalHeader(item), item.LastTouchedAt }),
            Digest(new { remote.Id, remote.WorkspaceId, header = CloudHeader(remote), remote.LastTouchedAt }),
            Header(item), Header(remote));

    private static bool CanChooseHeader(TaskItem item, CloudSyncTaskResponse remote) =>
        HeaderDiffers(item, remote) && item.FieldValues.Count == 0 && (remote.FieldValues?.Count ?? 0) == 0;

    private async Task<SyncWorkspaceWithCloudResponse> ReviewHeaderAsync(
        CloudSyncConnection connection, SyncRoot root, SyncWorkspaceWithCloudRequest request, CancellationToken token)
    {
        var id = request.PreviewTaskItemId ?? request.HeaderResolution!.TaskItemId;
        if (request.PreviewTaskItemId.HasValue && request.HeaderResolution != null ||
            request.HeaderResolution is { Choice: not ("Local" or "Remote") } ||
            request.HeaderResolution != null && (!request.PushLocalChanges || !request.PullRemoteChanges))
            throw new ValidationException("Invalid conflict request.");

        var board = (await _cloudSyncClient.ListWorkspacesAsync(connection, token))
            .SingleOrDefault(w => w.Id == root.RemoteWorkspaceId);
        if (board == null || !IsOwnedBoard(board))
            throw new UnauthorizedAccessException("Cloud board access is required.");

        var mapping = await _syncRepository.GetMappingAsync(root.Id, SyncEntityType.TaskItem, id, true, token);
        if (mapping?.RemoteId is not Guid remoteId || mapping.Status != SyncMappingStatus.Conflict)
            throw new ValidationException("Refresh the task before reviewing a conflict.");

        var local = await _taskItemRepository.GetByIdAsync(id, root.LocalWorkspaceId, null, true, token);
        var copies = await _cloudSyncClient.ListTasksAsync(connection, board.Id, token);
        var cloud = copies.SingleOrDefault(r => r.Id == remoteId && r.WorkspaceId == board.Id);
        if (local == null || cloud == null || local.ArchivedAt.HasValue || cloud.ArchivedAt.HasValue)
            throw new ValidationException("The selected conflict is no longer available.");

        if (local.ParentTaskItemId is Guid parentId)
        {
            var parent = await _taskItemRepository.GetByIdAsync(parentId, root.LocalWorkspaceId, null, false, token);
            var parentMapping = await _syncRepository.GetMappingAsync(root.Id, SyncEntityType.TaskItem, parentId, false, token);
            if (parent == null || parent.ArchivedAt.HasValue || parentMapping?.RemoteId != cloud.ParentTaskItemId ||
                !copies.Any(c => c.Id == cloud.ParentTaskItemId && c.ArchivedAt == null))
                throw new ValidationException("The parent task must be available on both devices.");
        }
        else if (cloud.ParentTaskItemId.HasValue)
            throw new ValidationException("The task hierarchy has changed.");

        var preview = CanChooseHeader(local, cloud) ? Compare(local, cloud) : null;
        if (request.HeaderResolution is not { } choice)
            return new(MapRoot(root), [], 0, 0, 0, 0, 1, 0, [], preview);

        if (preview == null || preview.LocalVersion != choice.LocalVersion || preview.RemoteVersion != choice.RemoteVersion)
            return new(MapRoot(root), [MapTaskSyncState(mapping)], 0, 0, 0, 0, 1, 0, [], preview);

        var notes = await _syncRepository.ListMappingsForRootAsync(root.Id, SyncEntityType.TaskTimelineEntry, true, token);
        var stats = new SyncWorkspaceStats(notes.ToDictionary(n => n.LocalId), request);
        var messages = new List<string>();
        await PullMappedRemoteTaskAsync(connection, root, local, mapping, cloud, stats, messages, token);
        await _syncRepository.SaveChangesAsync(token);
        return new(MapRoot(root), [MapTaskSyncState(mapping)], 0, 0, stats.UpdatedLocal,
            stats.UpdatedRemote, stats.Conflicts, stats.Failed, messages);
    }

    private async Task MergeMappedAsync(
        CloudSyncConnection connection, SyncRoot root, TaskItem snapshot, CloudSyncTaskResponse remote,
        RemoteTaskTemplateProjection projection, SyncMapping mapping, SyncWorkspaceStats stats,
        List<string> messages, CancellationToken token)
    {
        var local = await GetTrackedLocalTaskForSyncAsync(snapshot, token);
        if (LocalHeader(local) != LocalHeader(snapshot) || local.ArchivedAt != null)
            throw new TaskHeaderConflictException();

        var baseline = Baseline(mapping);
        var left = LocalHeader(local);
        var right = CloudHeader(remote);
        var choice = stats.Request.HeaderResolution?.Choice;
        var push = choice == "Local" || choice == null && baseline != null && left != baseline[1] && right == baseline[2];
        var pull = choice == "Remote" || choice == null && baseline != null && left == baseline[1] && right != baseline[2];

        if (!await MergeNotesAsync(connection, root, local, remote, projection, mapping, stats, messages, token))
            return;

        IReadOnlyDictionary<Guid, string>? Fields() =>
            CloudSyncTemplatePayloadMapper.BuildRemoteFieldValuePayload(local, projection.LocalToRemoteFieldIds);
        bool Differs() => TaskPayloadDiffers(local, remote, projection.RemoteTemplateId, Fields()) ||
            local.FieldValues.Count != (remote.FieldValues?.Count ?? 0);

        if (Differs())
        {
            if ((!push && !pull) || local.FieldValues.Count != (Fields()?.Count ?? 0) ||
                remote.TaskTemplateId != projection.RemoteTemplateId)
                throw new TaskHeaderConflictException();

            if (push && !stats.Request.PushLocalChanges || pull && !stats.Request.PullRemoteChanges)
            {
                mapping.MarkPending(_clock.UtcNow);
                return;
            }

            if (push)
            {
                var response = await _cloudSyncClient.UpdateTaskAsync(connection, remote.WorkspaceId, remote.Id,
                    new CloudSyncUpdateTaskRequest(local.Title, projection.RemoteTemplateId,
                        local.Status, local.Category, local.Color, local.FollowUpAt, Fields(),
                        local.Description ?? string.Empty,
                        stats.AfterNoteWrite.GetValueOrDefault(remote.Id, remote.LastTouchedAt)), token);
                if (response.Id != remote.Id || response.WorkspaceId != remote.WorkspaceId ||
                    response.ArchivedAt.HasValue || response.ParentTaskItemId != remote.ParentTaskItemId)
                    throw new TaskHeaderConflictException();
                remote = response;
                stats.UpdatedRemote++;
            }
            else
            {
                ApplyRemoteHeaderToLocal(local, remote, _clock.UtcNow);
                ApplyRemoteFieldValuesToMappedLocal(local, projection, remote, _clock.UtcNow);
                stats.UpdatedLocal++;
            }

            if (Differs()) throw new TaskHeaderConflictException();
        }
        Confirm(mapping, local, remote);
    }
}
