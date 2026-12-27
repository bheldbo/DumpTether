using DumpTether.App.Tasks;
using System.Security.Cryptography;
using System.Text.Json;
using DumpTether.Domain;

namespace DumpTether.App.Sync;

internal sealed partial class SyncService
{
    private const string DeletedNote = "deleted";

    // Store only a digest in the existing timeline mapping. Clocks on the two devices
    // need not agree, and a deletion is explicit on both sides.
    private static string Fingerprint(string? text, bool? check, IEnumerable<string> values) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(
            new { text, check, fields = values.Order(StringComparer.Ordinal) })));

    private static string RemoteFingerprint(CloudSyncTimelineEntryResponse entry) =>
        Fingerprint(entry.Details, entry.IsChecked,
            (entry.FieldValues ?? []).Select(field => $"{field.FieldDefinitionId}:{field.ValueJson}"));

    private async Task RecordInitialNotesAsync(
        SyncRoot root, CloudSyncTaskResponse remote, SyncWorkspaceStats stats, CancellationToken token)
    {
        foreach (var note in remote.TimelineEntries ?? [])
        {
            await SaveNoteCheckpointAsync(root, note.Id, RemoteFingerprint(note), stats, token);
        }
    }

    private async Task SaveNoteCheckpointAsync(
        SyncRoot root, Guid id, string version, SyncWorkspaceStats stats, CancellationToken token)
    {
        if (!stats.Notes.TryGetValue(id, out var checkpoint))
        {
            checkpoint = SyncMapping.CreateLocal(root.Id, SyncEntityType.TaskTimelineEntry, id, _clock.UtcNow);
            await _syncRepository.AddMappingAsync(checkpoint, token);
            stats.Notes.Add(id, checkpoint);
        }

        if (checkpoint.LastRemoteVersion != version)
        {
            checkpoint.LinkRemote(id, version, _clock.UtcNow);
        }
    }

    private async Task<bool> MergeNotesAsync(
        CloudSyncConnection connection, SyncRoot root, TaskItem local, CloudSyncTaskResponse remote,
        RemoteTaskTemplateProjection projection, SyncMapping mapping, SyncWorkspaceStats stats,
        List<string> messages, CancellationToken token)
    {
        var localEntries = local.TimelineEntries.Where(e => e.Kind == TaskTimelineEntryKind.NoteAdded)
            .ToDictionary(e => e.Id);
        var cloudEntries = (remote.TimelineEntries ?? []).ToDictionary(e => e.Id);
        var deleted = (remote.DeletedNoteIds ?? []).ToHashSet();
        var conflict = false;
        var pending = false;
        var pulled = false;
        var pushed = false;
        TaskItem? tracked = null;
        foreach (var id in localEntries.Keys.Union(cloudEntries.Keys).Union(deleted))
        {
            localEntries.TryGetValue(id, out var here);
            cloudEntries.TryGetValue(id, out var there);
            var baseline = stats.Notes.GetValueOrDefault(id)?.LastRemoteVersion;
            var fields = here is null ? null :
                CloudSyncTemplatePayloadMapper.BuildRemoteFieldValuePayload(here, projection.LocalToRemoteFieldIds);
            var left = here is null ? null : here.DeletedAt.HasValue ? DeletedNote :
                Fingerprint(here.Details, here.IsChecked, (fields ?? new Dictionary<Guid, string>())
                    .Select(pair => $"{pair.Key}:{pair.Value}"));
            var right = there is null ? (deleted.Contains(id) ? DeletedNote : null) : RemoteFingerprint(there);
            if (left == right)
            {
                if (left is not null)
                {
                    await SaveNoteCheckpointAsync(root, id, left, stats, token);
                }
                continue;
            }

            // A deletion before the first transfer has no counterpart to remove.
            if (baseline is null && (left is null && right == DeletedNote || right is null && left == DeletedNote))
            {
                continue;
            }

            // Missing entries on an older server are ambiguous, and editing structured
            // values needs its own merge protocol. Never infer a delete from absence.
            if (baseline == DeletedNote || (baseline is not null && (left is null || right is null)) ||
                (left != baseline && right != baseline) ||
                (here is not null && there is not null &&
                    (here.FieldValues.Count > 0 || there.FieldValues?.Count > 0)))
            {
                conflict = true;
                continue;
            }

            if (left != baseline)
            {
                if (!stats.Request.PushLocalChanges)
                {
                    pending = true;
                    continue;
                }
                if (here is null || remote.DeletedNoteIds is null ||
                    (there is not null && there.UpdatedAt is null) ||
                    (here.DeletedAt is null && here.FieldValues.Count != (fields?.Count ?? 0)))
                {
                    conflict = true;
                    continue;
                }

                var result = await _cloudSyncClient.WriteNoteAsync(connection, remote.WorkspaceId, remote.Id,
                    new CloudSyncTimelineEntryRequest(id, here.Details, fields, here.IsChecked),
                    there?.UpdatedAt, here.DeletedAt.HasValue, token);
                var saved = result.TimelineEntries?.SingleOrDefault(e => e.Id == id);
                if (saved is null ? left != DeletedNote || result.DeletedNoteIds?.Contains(id) != true
                    : RemoteFingerprint(saved) != left)
                {
                    conflict = true;
                    continue;
                }
                if (CloudHeader(result) != CloudHeader(remote))
                {
                    throw new TaskHeaderConflictException();
                }
                stats.AfterNoteWrite[remote.Id] = result.LastTouchedAt;
                pushed = true;
                await SaveNoteCheckpointAsync(root, id, left!, stats, token);
            }
            else
            {
                if (!stats.Request.PullRemoteChanges)
                {
                    pending = true;
                    continue;
                }
                if (right is null)
                {
                    conflict = true;
                    continue;
                }

                tracked ??= await GetTrackedLocalTaskForSyncAsync(local, token);
                var current = tracked.TimelineEntries.SingleOrDefault(e => e.Id == id);
                if (current?.UpdatedAt != here?.UpdatedAt)
                {
                    conflict = true;
                    continue;
                }

                if (right == DeletedNote)
                {
                    tracked.DeleteNote(id, _clock.UtcNow);
                }
                else if (here is null)
                {
                    var inverse = projection.LocalToRemoteFieldIds.ToDictionary(pair => pair.Value, pair => pair.Key);
                    if (there!.FieldValues?.Any(field => !inverse.ContainsKey(field.FieldDefinitionId)) == true)
                    {
                        conflict = true;
                        continue;
                    }
                    ApplyRemoteTimelineEntriesToLocal(tracked,
                        new RemoteToLocalTaskTemplateProjection(tracked.TaskTemplateId, inverse, projection.LocalTemplate),
                        remote with { TimelineEntries = [there] });
                }
                else
                {
                    if (there!.Details is null || (there.IsChecked is null && here.IsChecked.HasValue))
                    {
                        conflict = true;
                        continue;
                    }
                    if (here.Details != there.Details)
                    {
                        tracked.EditNote(id, there.Details, _clock.UtcNow);
                    }
                    if (there.IsChecked is bool check && check != here.IsChecked)
                    {
                        tracked.SetNoteChecked(id, check, _clock.UtcNow);
                    }
                }
                pulled = true;
                await SaveNoteCheckpointAsync(root, id, right, stats, token);
            }
        }

        if (pushed) stats.UpdatedRemote++;
        if (pulled) stats.UpdatedLocal++;
        if (conflict)
        {
            mapping.MarkConflict(_clock.UtcNow);
            stats.Conflicts++;
            messages.Add($"Notes differ on \"{local.Title}\". Both copies were kept.");
        }
        else if (pending)
        {
            mapping.MarkPending(_clock.UtcNow);
        }
        return !conflict && !pending;
    }
}
