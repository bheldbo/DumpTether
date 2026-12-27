# Desktop sync review

> Historical review. Preview 0.1.5 addresses the task header and direction findings under #129. See [the sync design](../adr/0006-local-offline-runtime-and-sync.md) for current behavior.

Reviewed the desktop sync code at `91750e4` against ADRs 0003 and 0006. These findings come from source inspection. The scenarios below are regression cases to add before the next desktop preview. No customer data is needed.

## Findings

### High — A task header edit can be lost or reported as synced too early

In `src/DumpTether.App/Sync/SyncService.cs` lines 1220–1297 and 1325–1364, both devices' timestamps are compared with the desktop's last sync time. A desktop clock ahead of the server can hide a later server edit. The two-way path can advance the checkpoint even when the payload differs. A separate race exists between reading the cloud copy and writing a full header. The PATCH in `src/DumpTether.Api/HttpCloudSyncClient.cs` lines 375–392 has no expected version.

1. Link a task. In a test, set the desktop clock five minutes ahead. Change the title on the server one minute later. Run two-way sync twice and compare the title and sync status on each device.
2. With matching clocks, edit the desktop title. Pause sync after it reads the hosted copy, edit the hosted description, then resume. The stale desktop description can overwrite the web edit.
3. Simulate a lost response after creation and change the hosted title before retrying. Repeat the retry. Lines 1189–1203 link the mapping before marking conflict. The next run can clear that conflict without bringing the copies into agreement.

Retain an agreed header baseline, require a version match at the hosted write and at local persistence, and only advance a checkpoint for a verified match. Preserve both edits if resolution is ambiguous. Also test board metadata with skewed clocks at lines 962–1005.

### High — Clearing a field locally can leave its old value on the web

Set status, category and colour on a synced desktop task. Clear each field separately, sync and reopen on the web. The desktop sends null in `HttpCloudSyncClient.cs` lines 380–389. In `src/DumpTether.App/Tasks/TaskItemService.cs` lines 573–598, null leaves those fields untouched. The sync path links the returned task without comparing its values. The test double in `tests/DumpTether.Api.Tests/SyncApiTests.cs` lines 1660–1680 assigns null directly, masking the difference.

Use explicit clear semantics, exercise the HTTP adapter against the real hosted handler and verify that a second sync makes no changes. Include description and follow-up as controls.

### Medium — Push-only sync can apply a cloud header locally

Link a task, change only its cloud title and run with `PushLocalChanges=true` and `PullRemoteChanges=false`. The branch at `SyncService.cs` lines 598–625 calls the mapped push path. Lines 1278–1297 apply a changed cloud header without checking pull permission. Leave the local copy untouched and keep the change pending until pulling is enabled. Cover both directions with independent header and note edits.

## Existing issues and remaining tests

| Issue | Current evidence | Next verification |
| --- | --- | --- |
| #70 | `SyncMappingStatus.cs` and `TaskSyncIndicator.tsx` expose the last outcome. There is no pending state for an offline edit. | Edit a linked task offline, restart and verify the indicator stays pending through a failed retry until agreement. |
| #126 | `SyncService.Notes.cs` compares per-entry digests and explicit deleted IDs. `NoteSyncGuardTests.cs` covers stale updates, delete races and archive guards. | Replay add, edit, checkbox and delete through the actual HTTP adapter on Windows and Linux. Include a lost response, an older server and two writers. Preserve legacy structured values. |
| #109 | `DesktopWorkspaceAccess.cs` filters cloud imports by account, expiry, ownership and revocation. Desktop imports are owner-only. | Exercise account switching, expiry offline and access loss with a detail open. Recheck after restart and re-grant. Local storage remains on disk. |
| #77 | `DesktopCloudLiveUpdateRelayHostedService.cs` already connects to hosted SignalR and handles reconnect. | Verify two running clients, dropped events during sleep, token rejection, reconnect and fallback reconciliation. |
| #69 | `SyncService.cs` lines 592–596 excludes archived trees. Linked desktop deletion remains restricted. | Keep these safeguards until cross-device deletion and archive conflicts have a durable resolution policy. |

## Release recommendation

Address both high-severity header cases before shipping another desktop preview. A successful note sync or installer smoke test alone cannot establish that task headers have converged.
